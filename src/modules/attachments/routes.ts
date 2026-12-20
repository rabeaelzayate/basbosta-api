import { z } from "zod";
import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";

const categories = [
  "avatars",
  "messages/images",
  "messages/videos",
  "messages/audio",
  "messages/documents",
  "stickers",
  "memories",
  "backups",
] as const;
const mimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/webm",
  "application/pdf",
  "application/octet-stream",
] as const;
const initiateSchema = z
  .object({
    category: z.enum(categories),
    contentType: z.enum(mimeTypes),
    sizeBytes: z.number().int().positive(),
    encrypted: z.boolean().default(false),
  })
  .strict();

export const attachmentRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
attachmentRoutes.use("*", requireFirebaseUser);

attachmentRoutes.post("/initiate", async (c) => {
  if (
    !c.env.MEDIA ||
    (c.env.APP_ENV === "production" && c.env.MEDIA_ENABLED !== "true")
  )
    return c.json(
      {
        success: false,
        code: "MEDIA_DISABLED",
        message:
          "Media storage is disabled until a free-only R2 configuration is available",
      },
      503,
    );
  const parsed = initiateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Upload reservation is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const config = uploadLimit(c.env, parsed.data.category);
  if (parsed.data.sizeBytes > config.maxBytes)
    return c.json(
      {
        success: false,
        code: "FILE_TOO_LARGE",
        message: "File exceeds the configured per-file size limit",
      },
      413,
    );
  if (
    parsed.data.encrypted &&
    parsed.data.contentType !== "application/octet-stream"
  )
    return c.json(
      {
        success: false,
        code: "ENCRYPTED_MEDIA_TYPE_INVALID",
        message: "Encrypted media must use application/octet-stream",
      },
      400,
    );
  const id = crypto.randomUUID();
  const objectKey = `${parsed.data.category}/${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const capacity = Math.max(
    0,
    Number(c.env.MAX_STORAGE_BYTES ?? 8_000_000_000),
  );
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO attachments (id, owner_id, object_key, content_type, size_bytes, status, expires_at, category, is_encrypted)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    ).bind(
      id,
      pair.userId,
      objectKey,
      parsed.data.contentType,
      parsed.data.sizeBytes,
      expiresAt,
      parsed.data.category,
      Number(parsed.data.encrypted),
    ),
    c.env.DB.prepare(
      `INSERT INTO upload_reservations (id, user_id, attachment_id, reserved_bytes, status, expires_at)
       SELECT ?, ?, ?, ?, 'pending', ?
       WHERE (SELECT COALESCE(SUM(size_bytes),0) FROM attachments WHERE owner_id = ? AND status = 'complete')
           + (SELECT COALESCE(SUM(reserved_bytes),0) FROM upload_reservations
              WHERE user_id = ? AND status = 'pending' AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now'))
           + ? <= ?`,
    ).bind(
      crypto.randomUUID(),
      pair.userId,
      id,
      parsed.data.sizeBytes,
      expiresAt,
      pair.userId,
      pair.userId,
      parsed.data.sizeBytes,
      capacity,
    ),
  ]);
  if (results[1].meta.changes !== 1) {
    await c.env.DB.prepare(
      "DELETE FROM attachments WHERE id = ? AND status = 'pending'",
    )
      .bind(id)
      .run();
    return c.json(
      {
        success: false,
        code: "STORAGE_QUOTA_EXCEEDED",
        message: "This upload exceeds the available application storage quota",
      },
      413,
    );
  }
  return c.json(
    {
      success: true,
      data: {
        id,
        objectKey,
        expiresAt,
        uploadPath: `/api/v1/attachments/${id}/upload`,
      },
    },
    201,
  );
});

attachmentRoutes.post("/:id/upload", async (c) => {
  const record = await ownedAttachment(c.env, c.get("uid"), c.req.param("id"));
  if (!record || record.status !== "pending")
    return c.json(
      {
        success: false,
        code: "UPLOAD_NOT_FOUND",
        message: "Active upload reservation not found",
      },
      404,
    );
  if (!c.env.MEDIA)
    return c.json(
      {
        success: false,
        code: "MEDIA_DISABLED",
        message: "Media storage is not configured",
      },
      503,
    );
  if (!record.expiresAt || Date.parse(record.expiresAt) <= Date.now())
    return c.json(
      {
        success: false,
        code: "UPLOAD_EXPIRED",
        message: "Upload reservation has expired",
      },
      410,
    );
  const declaredLength = Number(c.req.header("Content-Length"));
  if (!Number.isFinite(declaredLength) || declaredLength !== record.sizeBytes)
    return c.json(
      {
        success: false,
        code: "CONTENT_LENGTH_MISMATCH",
        message: "Upload size must match the reservation",
      },
      400,
    );
  const body = c.req.raw.body;
  if (!body)
    return c.json(
      {
        success: false,
        code: "UPLOAD_BODY_REQUIRED",
        message: "Upload body is required",
      },
      400,
    );
  const object = await c.env.MEDIA.put(record.objectKey, body, {
    httpMetadata: { contentType: record.contentType },
    customMetadata: {
      attachmentId: record.id,
      encrypted: String(Boolean(record.isEncrypted)),
    },
  });
  if (object.size !== record.sizeBytes) {
    await c.env.MEDIA.delete(record.objectKey);
    return c.json(
      {
        success: false,
        code: "CONTENT_LENGTH_MISMATCH",
        message: "Uploaded object size does not match the reservation",
      },
      400,
    );
  }
  return c.json({ success: true, data: { uploaded: true, etag: object.etag } });
});

attachmentRoutes.post("/:id/complete", async (c) => {
  const record = await ownedAttachment(c.env, c.get("uid"), c.req.param("id"));
  if (!record || record.status !== "pending")
    return c.json(
      {
        success: false,
        code: "UPLOAD_NOT_FOUND",
        message: "Active upload reservation not found",
      },
      404,
    );
  if (!c.env.MEDIA)
    return c.json(
      {
        success: false,
        code: "MEDIA_DISABLED",
        message: "Media storage is not configured",
      },
      503,
    );
  const object = await c.env.MEDIA.head(record.objectKey);
  if (!object || object.size !== record.sizeBytes) {
    if (object) await c.env.MEDIA.delete(record.objectKey);
    await c.env.DB.batch([
      c.env.DB.prepare(
        "UPDATE attachments SET status = 'expired' WHERE id = ?",
      ).bind(record.id),
      c.env.DB.prepare(
        "UPDATE upload_reservations SET status = 'released' WHERE attachment_id = ? AND status = 'pending'",
      ).bind(record.id),
    ]);
    return c.json(
      {
        success: false,
        code: "UPLOAD_VERIFICATION_FAILED",
        message: "Uploaded object could not be verified",
      },
      400,
    );
  }
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE attachments SET status = 'complete', expires_at = NULL WHERE id = ? AND status = 'pending'",
    ).bind(record.id),
    c.env.DB.prepare(
      "UPDATE upload_reservations SET status = 'completed' WHERE attachment_id = ? AND status = 'pending'",
    ).bind(record.id),
  ]);
  return c.json({
    success: true,
    data: {
      id: record.id,
      sizeBytes: object.size,
      contentType: record.contentType,
    },
  });
});

attachmentRoutes.get("/usage", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const row = await c.env.DB.prepare(
    `SELECT COALESCE((SELECT SUM(size_bytes) FROM attachments WHERE owner_id = ? AND status = 'complete'),0) AS storedBytes,
            COALESCE((SELECT SUM(reserved_bytes) FROM upload_reservations
                      WHERE user_id = ? AND status = 'pending' AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')),0) AS reservedBytes,
            (SELECT COUNT(*) FROM attachments WHERE owner_id = ? AND status = 'complete') AS completedFiles`,
  )
    .bind(pair.userId, pair.userId, pair.userId)
    .first<{
      storedBytes: number;
      reservedBytes: number;
      completedFiles: number;
    }>();
  const limitBytes = Number(c.env.MAX_STORAGE_BYTES ?? 8_000_000_000);
  return c.json({
    success: true,
    data: {
      ...row,
      limitBytes,
      availableBytes: Math.max(
        0,
        limitBytes - (row?.storedBytes ?? 0) - (row?.reservedBytes ?? 0),
      ),
    },
  });
});

attachmentRoutes.get("/:id/download", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const record = await c.env.DB.prepare(
    `SELECT attachments.id, attachments.object_key AS objectKey, attachments.content_type AS contentType,
            attachments.size_bytes AS sizeBytes, attachments.is_encrypted AS isEncrypted
     FROM attachments WHERE attachments.id = ? AND attachments.status = 'complete'
       AND (attachments.owner_id = ?
         OR EXISTS (SELECT 1 FROM message_attachments ma JOIN messages m ON m.id = ma.message_id
                    WHERE ma.attachment_id = attachments.id AND m.conversation_id = ? AND m.deleted_at IS NULL)
         OR EXISTS (SELECT 1 FROM memory_attachments ma JOIN memories m ON m.id = ma.memory_id
                    WHERE ma.attachment_id = attachments.id AND m.conversation_id = ? AND m.deleted_at IS NULL))`,
  )
    .bind(
      c.req.param("id"),
      pair.userId,
      pair.conversationId,
      pair.conversationId,
    )
    .first<{
      id: string;
      objectKey: string;
      contentType: string;
      sizeBytes: number;
      isEncrypted: number;
    }>();
  if (!record)
    return c.json(
      {
        success: false,
        code: "ATTACHMENT_NOT_FOUND",
        message: "Attachment not found",
      },
      404,
    );
  if (!c.env.MEDIA)
    return c.json(
      {
        success: false,
        code: "MEDIA_DISABLED",
        message: "Media storage is not configured",
      },
      503,
    );
  const object = await c.env.MEDIA.get(record.objectKey);
  if (!object)
    return c.json(
      {
        success: false,
        code: "MEDIA_UNAVAILABLE",
        message: "Stored media is unavailable",
      },
      503,
    );
  return c.body(object.body, 200, {
    "Content-Type": record.contentType,
    "Content-Length": String(object.size),
    "Content-Disposition": `attachment; filename="${record.id}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
});

attachmentRoutes.delete("/:id", async (c) => {
  const record = await ownedAttachment(c.env, c.get("uid"), c.req.param("id"));
  if (!record)
    return c.json(
      {
        success: false,
        code: "ATTACHMENT_NOT_FOUND",
        message: "Attachment not found",
      },
      404,
    );
  if (!c.env.MEDIA)
    return c.json(
      {
        success: false,
        code: "MEDIA_DISABLED",
        message: "Media storage is not configured",
      },
      503,
    );
  const references = await c.env.DB.prepare(
    `SELECT EXISTS(SELECT 1 FROM message_attachments WHERE attachment_id = ?) OR
            EXISTS(SELECT 1 FROM memory_attachments WHERE attachment_id = ?) AS inUse`,
  )
    .bind(record.id, record.id)
    .first<{ inUse: number }>();
  if (references?.inUse)
    return c.json(
      {
        success: false,
        code: "ATTACHMENT_IN_USE",
        message:
          "Remove the attachment from its message or memory before deleting it",
      },
      409,
    );
  await c.env.MEDIA.delete(record.objectKey);
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE attachments SET status = 'deleted' WHERE id = ? AND owner_id = ?",
    ).bind(record.id, record.ownerId),
    c.env.DB.prepare(
      "UPDATE upload_reservations SET status = 'released' WHERE attachment_id = ? AND status IN ('pending','completed')",
    ).bind(record.id),
  ]);
  return c.json({ success: true, data: { deleted: true } });
});

async function ownedAttachment(env: Env, firebaseUid: string, id: string) {
  return env.DB.prepare(
    `SELECT attachments.id, attachments.owner_id AS ownerId, attachments.object_key AS objectKey,
            attachments.content_type AS contentType, attachments.size_bytes AS sizeBytes,
            attachments.status, attachments.is_encrypted AS isEncrypted,
            attachments.expires_at AS expiresAt
     FROM attachments JOIN users ON users.id = attachments.owner_id
     WHERE attachments.id = ? AND users.firebase_uid = ? AND users.is_active = 1 LIMIT 1`,
  )
    .bind(id, firebaseUid)
    .first<{
      id: string;
      ownerId: string;
      objectKey: string;
      contentType: string;
      sizeBytes: number;
      status: string;
      isEncrypted: number;
      expiresAt: string | null;
    }>();
}

function uploadLimit(
  env: Env,
  category: (typeof categories)[number],
): { maxBytes: number } {
  const maximum =
    category === "avatars"
      ? env.MAX_AVATAR_BYTES
      : category.endsWith("images") || category === "stickers"
        ? env.MAX_IMAGE_BYTES
        : category.endsWith("videos")
          ? env.MAX_VIDEO_BYTES
          : category.endsWith("audio")
            ? env.MAX_AUDIO_BYTES
            : env.MAX_DOCUMENT_BYTES;
  return {
    maxBytes: Number(
      maximum ?? (category === "avatars" ? 2_000_000 : 20_000_000),
    ),
  };
}
