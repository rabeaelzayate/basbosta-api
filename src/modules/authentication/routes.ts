import { z } from "zod";
import { Hono } from "hono";
import type { AppVariables, Env } from "../../types/env";
import {
  requireFirebaseIdentity,
  requireFirebaseUser,
  sha256,
} from "../../middleware/firebase-auth";

const newSessionSchema = z
  .object({
    deviceId: z.string().uuid().optional(),
    deviceName: z.string().trim().min(1).max(80),
    platform: z.enum(["android", "ios", "web"]),
    fcmToken: z.string().trim().min(1).max(4096).optional(),
  })
  .strict();

export const authenticationRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();

authenticationRoutes.use("/me", requireFirebaseUser);
authenticationRoutes.get("/me", async (c) => {
  const user = await c.env.DB.prepare(
    `SELECT id, username, display_name, nickname, biography, birthday, language, timezone
     FROM users WHERE firebase_uid = ? AND is_active = 1 LIMIT 1`,
  )
    .bind(c.get("uid"))
    .first();
  if (!user)
    return c.json(
      {
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Application account is unavailable",
      },
      403,
    );
  return c.json({ success: true, data: user });
});

authenticationRoutes.post("/session", requireFirebaseIdentity, async (c) => {
  const parsed = newSessionSchema.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success) {
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Device information is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  }

  const user = await c.env.DB.prepare(
    "SELECT id FROM users WHERE firebase_uid = ? AND is_active = 1 LIMIT 1",
  )
    .bind(c.get("uid"))
    .first<{ id: string }>();
  if (!user) {
    return c.json(
      {
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Application account is unavailable",
      },
      403,
    );
  }

  const deviceId = parsed.data.deviceId ?? crypto.randomUUID();
  const device = await c.env.DB.prepare(
    `INSERT INTO devices (id, user_id, device_name, platform, fcm_token)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET device_name = excluded.device_name,
       platform = excluded.platform, fcm_token = COALESCE(excluded.fcm_token, devices.fcm_token),
       revoked_at = NULL, last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE devices.user_id = excluded.user_id
     RETURNING id`,
  )
    .bind(
      deviceId,
      user.id,
      parsed.data.deviceName,
      parsed.data.platform,
      parsed.data.fcmToken ?? null,
    )
    .first<{ id: string }>();
  if (!device) {
    return c.json(
      {
        success: false,
        code: "DEVICE_CONFLICT",
        message: "Device identifier is already assigned to another account",
      },
      409,
    );
  }

  const rawToken = createSessionToken();
  const tokenHash = await sha256(rawToken);
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(
    Date.now() + 30 * 24 * 60 * 60 * 1000,
  ).toISOString();
  await c.env.DB.prepare(
    `INSERT INTO sessions (id, user_id, device_id, token_hash, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(sessionId, user.id, device.id, tokenHash, expiresAt)
    .run();

  return c.json(
    {
      success: true,
      message: "Application session created",
      data: { sessionId, sessionToken: rawToken, deviceId, expiresAt },
    },
    201,
  );
});

authenticationRoutes.use("/logout", requireFirebaseUser);
authenticationRoutes.post("/logout", async (c) => {
  await c.env.DB.prepare(
    `UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND revoked_at IS NULL`,
  )
    .bind(c.get("sessionId"))
    .run();
  return c.json({ success: true, data: { loggedOut: true } });
});

authenticationRoutes.use("/logout-all", requireFirebaseUser);
authenticationRoutes.post("/logout-all", async (c) => {
  await c.env.DB.prepare(
    `UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE user_id = (SELECT id FROM users WHERE firebase_uid = ?) AND revoked_at IS NULL`,
  )
    .bind(c.get("uid"))
    .run();
  return c.json({ success: true, data: { loggedOut: true } });
});

authenticationRoutes.use("/sessions", requireFirebaseUser);
authenticationRoutes.get("/sessions", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT sessions.id, sessions.device_id AS deviceId,
            devices.device_name AS deviceName, devices.platform,
            sessions.created_at AS createdAt, sessions.expires_at AS expiresAt
     FROM sessions JOIN users ON users.id = sessions.user_id
     JOIN devices ON devices.id = sessions.device_id
     WHERE users.firebase_uid = ? AND sessions.revoked_at IS NULL
       AND sessions.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
       AND devices.revoked_at IS NULL ORDER BY sessions.created_at DESC`,
  )
    .bind(c.get("uid"))
    .all();
  return c.json({ success: true, data: rows.results });
});

authenticationRoutes.delete("/sessions/:id", requireFirebaseUser, async (c) => {
  const result = await c.env.DB.prepare(
    `UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND user_id = (SELECT id FROM users WHERE firebase_uid = ?)
       AND revoked_at IS NULL`,
  )
    .bind(c.req.param("id"), c.get("uid"))
    .run();
  if (result.meta.changes !== 1) {
    return c.json(
      {
        success: false,
        code: "SESSION_NOT_FOUND",
        message: "Active session not found",
      },
      404,
    );
  }
  return c.json({ success: true, data: { revoked: true } });
});

authenticationRoutes.get("/devices", requireFirebaseUser, async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT devices.id, devices.device_name AS deviceName, devices.platform,
            devices.created_at AS createdAt, devices.last_seen_at AS lastSeenAt
     FROM devices JOIN users ON users.id = devices.user_id
     WHERE users.firebase_uid = ? AND devices.revoked_at IS NULL
     ORDER BY devices.created_at DESC`,
  )
    .bind(c.get("uid"))
    .all();
  return c.json({ success: true, data: rows.results });
});

authenticationRoutes.delete("/devices/:id", requireFirebaseUser, async (c) => {
  const deviceId = c.req.param("id");
  const result = await c.env.DB.prepare(
    `UPDATE devices SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND user_id = (SELECT id FROM users WHERE firebase_uid = ?)
       AND revoked_at IS NULL`,
  )
    .bind(deviceId, c.get("uid"))
    .run();
  if (result.meta.changes !== 1) {
    return c.json(
      {
        success: false,
        code: "DEVICE_NOT_FOUND",
        message: "Active device not found",
      },
      404,
    );
  }
  await c.env.DB.prepare(
    `UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE device_id = ? AND revoked_at IS NULL`,
  )
    .bind(deviceId)
    .run();
  return c.json({ success: true, data: { revoked: true } });
});

function createSessionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
