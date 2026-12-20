import { createRemoteJWKSet, jwtVerify } from "jose";
import { createMiddleware } from "hono/factory";
import type { Context } from "hono";
import type { Env, AppVariables } from "../types/env";

const firebaseJwks = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  ),
);

export const requireFirebaseUser = createMiddleware<{
  Bindings: Env;
  Variables: AppVariables;
}>(async (c, next) => {
  const identityError = await verifyFirebaseIdentity(c);
  if (identityError) return identityError;

  const token = c.req.header("X-Basbosta-Session");
  if (!token) {
    return c.json(
      {
        success: false,
        code: "SESSION_REQUIRED",
        message: "An application session is required",
      },
      401,
    );
  }
  const tokenHash = await sha256(token);
  const session = await c.env.DB.prepare(
    `SELECT sessions.id FROM sessions
     JOIN users ON users.id = sessions.user_id
     JOIN devices ON devices.id = sessions.device_id
     WHERE sessions.token_hash = ? AND sessions.revoked_at IS NULL
       AND sessions.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
       AND users.firebase_uid = ? AND users.is_active = 1 AND devices.revoked_at IS NULL
     LIMIT 1`,
  )
    .bind(tokenHash, c.get("uid"))
    .first<{ id: string }>();
  if (!session) {
    return c.json(
      {
        success: false,
        code: "SESSION_INVALID",
        message: "Application session is invalid or expired",
      },
      401,
    );
  }
  c.set("sessionId", session.id);
  await c.env.DB.prepare(
    `UPDATE devices SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = (SELECT device_id FROM sessions WHERE id = ?)
       AND (last_seen_at IS NULL OR last_seen_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 minutes'))`,
  )
    .bind(session.id)
    .run();
  await next();
});

export const requireFirebaseIdentity = createMiddleware<{
  Bindings: Env;
  Variables: AppVariables;
}>(async (c, next) => {
  const identityError = await verifyFirebaseIdentity(c);
  if (identityError) return identityError;
  await next();
});

async function verifyFirebaseIdentity(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
): Promise<Response | undefined> {
  const projectId = c.env.FIREBASE_PROJECT_ID;
  const authorizedUids = [
    c.env.AUTHORIZED_RABEA_UID,
    c.env.AUTHORIZED_BASBOSA_UID,
  ];
  if (
    !projectId ||
    authorizedUids.some((uid) => !uid) ||
    authorizedUids[0] === authorizedUids[1]
  ) {
    return c.json(
      {
        success: false,
        code: "AUTH_NOT_CONFIGURED",
        message: "Authentication is not configured",
      },
      503,
    );
  }

  const authorization = c.req.header("Authorization");
  const match = authorization?.match(/^Bearer ([^\s]+)$/i);
  if (!match) {
    return c.json(
      {
        success: false,
        code: "UNAUTHENTICATED",
        message: "A Firebase ID token is required",
      },
      401,
    );
  }

  let uid: string;
  try {
    const { payload } = await jwtVerify(match[1], firebaseJwks, {
      algorithms: ["RS256"],
      audience: projectId,
      issuer: `https://securetoken.google.com/${projectId}`,
      requiredClaims: ["sub", "iat", "exp", "auth_time"],
    });
    if (
      typeof payload.sub !== "string" ||
      payload.sub.length === 0 ||
      !authorizedUids.includes(payload.sub)
    ) {
      return c.json(
        {
          success: false,
          code: "FORBIDDEN",
          message: "This account is not authorized",
        },
        403,
      );
    }
    uid = payload.sub;
  } catch {
    return c.json(
      {
        success: false,
        code: "UNAUTHENTICATED",
        message: "Firebase ID token is invalid or expired",
      },
      401,
    );
  }

  const user = await c.env.DB.prepare(
    "SELECT id FROM users WHERE firebase_uid = ? AND is_active = 1 LIMIT 1",
  )
    .bind(uid)
    .first<{ id: string }>();
  if (!user)
    return c.json(
      {
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Application account is unavailable",
      },
      403,
    );
  c.set("uid", uid);
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export { sha256 };
