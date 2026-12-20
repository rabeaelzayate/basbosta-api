import { createRemoteJWKSet, jwtVerify } from "jose";
import { createMiddleware } from "hono/factory";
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
    const user = await c.env.DB.prepare(
      "SELECT id FROM users WHERE firebase_uid = ? AND is_active = 1 LIMIT 1",
    )
      .bind(payload.sub)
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
    c.set("uid", payload.sub);
    await next();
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
});
