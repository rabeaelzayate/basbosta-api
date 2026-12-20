import { importPKCS8, SignJWT } from "jose";
import type { Env } from "../types/env";

const oauthAudience = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/firebase.messaging";
let cachedAccessToken: { value: string; expiresAt: number } | undefined;

export async function getFirebaseMessagingToken(
  env: Env,
): Promise<string | null> {
  const email = env.FIREBASE_CLIENT_EMAIL;
  const privateKey = env.FIREBASE_PRIVATE_KEY?.replaceAll("\\n", "\n");
  if (!email || !privateKey) return null;
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000)
    return cachedAccessToken.value;

  const key = await importPKCS8(privateKey, "RS256");
  const assertion = await new SignJWT({ scope })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(email)
    .setSubject(email)
    .setAudience(oauthAudience)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
  const response = await fetch(oauthAudience, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) throw new Error("FCM_OAUTH_FAILED");
  const payload = (await response.json()) as {
    access_token?: unknown;
    expires_in?: unknown;
  };
  if (
    typeof payload.access_token !== "string" ||
    typeof payload.expires_in !== "number"
  )
    throw new Error("FCM_OAUTH_RESPONSE_INVALID");
  cachedAccessToken = {
    value: payload.access_token,
    expiresAt: Date.now() + payload.expires_in * 1000,
  };
  return cachedAccessToken.value;
}

export async function sendFirebaseNotification(
  env: Env,
  accessToken: string,
  deviceToken: string,
  title: string,
  body: string,
  data: Record<string, string>,
): Promise<"sent" | "invalid_token" | "retry"> {
  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID ?? "")}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          notification: { title, body },
          data,
          android: { priority: "high" },
        },
      }),
    },
  );
  if (response.ok) return "sent";
  const error = (await response.json().catch(() => null)) as {
    error?: { details?: Array<{ errorCode?: string }> };
  } | null;
  const codes = error?.error?.details?.map((detail) => detail.errorCode) ?? [];
  if (codes.some((code) => code === "UNREGISTERED")) return "invalid_token";
  return "retry";
}
