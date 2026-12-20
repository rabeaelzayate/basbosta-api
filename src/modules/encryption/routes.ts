import { z } from "zod";
import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import { getPairContext } from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";

const keyString = z.string().min(16).max(8192);
const deviceKeySchema = z
  .object({
    identityPublicKey: keyString,
    signedPrekeyId: z.string().min(1).max(100),
    signedPrekey: keyString,
    signedPrekeySignature: keyString,
    oneTimePrekeys: z
      .array(
        z
          .object({ id: z.string().min(1).max(100), publicKey: keyString })
          .strict(),
      )
      .max(100)
      .default([]),
  })
  .strict();
const prekeySchema = z
  .object({
    prekeys: z
      .array(
        z
          .object({ id: z.string().min(1).max(100), publicKey: keyString })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();

export const encryptionRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
encryptionRoutes.use("*", requireFirebaseUser);

encryptionRoutes.post("/devices", async (c) => {
  const parsed = deviceKeySchema.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Public key bundle is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const owner = await c.env.DB.prepare(
    `SELECT devices.id, devices.user_id AS userId FROM devices
     JOIN sessions ON sessions.device_id = devices.id
     WHERE sessions.id = ? AND devices.revoked_at IS NULL`,
  )
    .bind(c.get("sessionId"))
    .first<{ id: string; userId: string }>();
  if (!owner)
    return c.json(
      {
        success: false,
        code: "DEVICE_UNAVAILABLE",
        message: "Active device is unavailable",
      },
      403,
    );
  const existing = await c.env.DB.prepare(
    "SELECT id FROM encryption_devices WHERE device_id = ? LIMIT 1",
  )
    .bind(owner.id)
    .first<{ id: string }>();
  const encryptionDeviceId = existing?.id ?? crypto.randomUUID();
  const bundle = parsed.data;
  const statements = [
    c.env.DB.prepare(
      `INSERT INTO encryption_devices
         (id, user_id, device_id, identity_public_key, signed_prekey_id, signed_prekey, signed_prekey_signature, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(device_id) DO UPDATE SET identity_public_key = excluded.identity_public_key,
         signed_prekey_id = excluded.signed_prekey_id, signed_prekey = excluded.signed_prekey,
         signed_prekey_signature = excluded.signed_prekey_signature, revoked_at = NULL,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    ).bind(
      encryptionDeviceId,
      owner.userId,
      owner.id,
      bundle.identityPublicKey,
      bundle.signedPrekeyId,
      bundle.signedPrekey,
      bundle.signedPrekeySignature,
    ),
    ...bundle.oneTimePrekeys.map((prekey) =>
      c.env.DB.prepare(
        `INSERT INTO one_time_prekeys (id, encryption_device_id, public_key)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
      ).bind(prekey.id, encryptionDeviceId, prekey.publicKey),
    ),
  ];
  await c.env.DB.batch(statements);
  return c.json(
    {
      success: true,
      data: {
        encryptionDeviceId,
        acceptedPrekeys: bundle.oneTimePrekeys.length,
      },
    },
    201,
  );
});

encryptionRoutes.get("/devices", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const rows = await c.env.DB.prepare(
    `SELECT encryption_devices.id, encryption_devices.user_id AS userId,
            devices.device_name AS deviceName, encryption_devices.identity_public_key AS identityPublicKey,
            encryption_devices.created_at AS createdAt
     FROM encryption_devices JOIN devices ON devices.id = encryption_devices.device_id
     WHERE encryption_devices.user_id IN (?, ?) AND encryption_devices.revoked_at IS NULL
       AND devices.revoked_at IS NULL ORDER BY encryption_devices.created_at`,
  )
    .bind(pair.userId, pair.partnerId)
    .all();
  return c.json({ success: true, data: rows.results });
});

encryptionRoutes.get("/keys/:userId", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const targetUserId = c.req.param("userId");
  if (![pair.userId, pair.partnerId].includes(targetUserId))
    return c.json(
      {
        success: false,
        code: "FORBIDDEN",
        message: "Encryption keys are available only for conversation members",
      },
      403,
    );
  const devices = await c.env.DB.prepare(
    `SELECT encryption_devices.id, encryption_devices.user_id AS userId,
            devices.device_name AS deviceName, encryption_devices.identity_public_key AS identityPublicKey,
            encryption_devices.signed_prekey_id AS signedPrekeyId,
            encryption_devices.signed_prekey AS signedPrekey,
            encryption_devices.signed_prekey_signature AS signedPrekeySignature
     FROM encryption_devices JOIN devices ON devices.id = encryption_devices.device_id
     WHERE encryption_devices.user_id = ? AND encryption_devices.revoked_at IS NULL
       AND devices.revoked_at IS NULL ORDER BY encryption_devices.created_at`,
  )
    .bind(targetUserId)
    .all<{
      id: string;
      userId: string;
      deviceName: string;
      identityPublicKey: string;
      signedPrekeyId: string;
      signedPrekey: string;
      signedPrekeySignature: string;
    }>();
  const bundles = [];
  const ownDevice = await c.env.DB.prepare(
    `SELECT encryption_devices.id FROM encryption_devices
     JOIN sessions ON sessions.device_id = encryption_devices.device_id
     WHERE sessions.id = ? AND encryption_devices.revoked_at IS NULL LIMIT 1`,
  )
    .bind(c.get("sessionId"))
    .first<{ id: string }>();
  for (const device of devices.results) {
    const prekey = ownDevice
      ? await c.env.DB.prepare(
          `UPDATE one_time_prekeys SET claimed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), claimed_by = ?
           WHERE id = (SELECT id FROM one_time_prekeys WHERE encryption_device_id = ? AND claimed_at IS NULL
                       ORDER BY created_at LIMIT 1)
           RETURNING id, public_key AS publicKey`,
        )
          .bind(ownDevice.id, device.id)
          .first<{ id: string; publicKey: string }>()
      : null;
    bundles.push({
      deviceId: device.id,
      userId: device.userId,
      deviceName: device.deviceName,
      identityPublicKey: device.identityPublicKey,
      signedPrekeyId: device.signedPrekeyId,
      signedPrekey: device.signedPrekey,
      signedPrekeySignature: device.signedPrekeySignature,
      oneTimePrekey: prekey,
    });
  }
  return c.json({ success: true, data: bundles });
});

encryptionRoutes.post("/prekeys", async (c) => {
  const parsed = prekeySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Prekeys are invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const device = await c.env.DB.prepare(
    `SELECT encryption_devices.id FROM encryption_devices
     JOIN sessions ON sessions.device_id = encryption_devices.device_id
     WHERE sessions.id = ? AND encryption_devices.revoked_at IS NULL`,
  )
    .bind(c.get("sessionId"))
    .first<{ id: string }>();
  if (!device)
    return c.json(
      {
        success: false,
        code: "ENCRYPTION_DEVICE_UNAVAILABLE",
        message: "Encryption device is not registered",
      },
      403,
    );
  await c.env.DB.batch(
    parsed.data.prekeys.map((prekey) =>
      c.env.DB.prepare(
        "INSERT INTO one_time_prekeys (id, encryption_device_id, public_key) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING",
      ).bind(prekey.id, device.id, prekey.publicKey),
    ),
  );
  return c.json(
    { success: true, data: { submitted: parsed.data.prekeys.length } },
    201,
  );
});

encryptionRoutes.delete("/devices/:id", async (c) => {
  const result = await c.env.DB.prepare(
    `UPDATE encryption_devices SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND user_id = (SELECT id FROM users WHERE firebase_uid = ?) AND revoked_at IS NULL`,
  )
    .bind(c.req.param("id"), c.get("uid"))
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "ENCRYPTION_DEVICE_NOT_FOUND",
        message: "Encryption device not found",
      },
      404,
    );
  return c.json({ success: true, data: { revoked: true } });
});
