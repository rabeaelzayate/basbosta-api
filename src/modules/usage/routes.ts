import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";

export const usageRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
usageRoutes.use("*", requireFirebaseUser);

usageRoutes.get("/", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const storage = await storageUsage(c.env, pair.userId);
  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS messages FROM messages WHERE conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(pair.conversationId)
    .first<{ messages: number }>();
  return c.json({
    success: true,
    data: {
      storage,
      messages: row?.messages ?? 0,
      providerRequestMetrics: {
        available: false,
        message: "Worker request totals are available in Cloudflare analytics",
      },
    },
  });
});

usageRoutes.get("/storage", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  return c.json({
    success: true,
    data: await storageUsage(c.env, pair.userId),
  });
});

usageRoutes.get("/requests", (c) =>
  c.json({
    success: true,
    data: {
      trackedByApplication: false,
      providerAnalyticsAvailable: true,
      detail:
        "Use Cloudflare Workers analytics for provider request counts. No per-request D1 writes are made.",
    },
  }),
);

usageRoutes.get("/notifications", async (c) => {
  const user = await c.env.DB.prepare(
    "SELECT id FROM users WHERE firebase_uid = ? AND is_active = 1 LIMIT 1",
  )
    .bind(c.get("uid"))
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
  const counts = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL) AS unread,
            (SELECT COUNT(*) FROM notification_outbox WHERE user_id = ? AND status = 'pending') AS pendingDelivery`,
  )
    .bind(user.id, user.id)
    .first();
  return c.json({ success: true, data: counts });
});

usageRoutes.get("/limits", (c) =>
  c.json({
    success: true,
    data: {
      storageBytes: Number(c.env.MAX_STORAGE_BYTES ?? 8_000_000_000),
      imageBytes: Number(c.env.MAX_IMAGE_BYTES ?? 10_000_000),
      videoBytes: Number(c.env.MAX_VIDEO_BYTES ?? 50_000_000),
      audioBytes: Number(c.env.MAX_AUDIO_BYTES ?? 10_000_000),
      documentBytes: Number(c.env.MAX_DOCUMENT_BYTES ?? 20_000_000),
      mediaUploadsEnabled:
        c.env.APP_ENV !== "production" || c.env.MEDIA_ENABLED === "true",
      turnEnabled: false,
    },
  }),
);

async function storageUsage(env: Env, userId: string) {
  const row = await env.DB.prepare(
    `SELECT COALESCE((SELECT SUM(size_bytes) FROM attachments WHERE owner_id = ? AND status = 'complete'),0) AS storedBytes,
            COALESCE((SELECT SUM(reserved_bytes) FROM upload_reservations
                      WHERE user_id = ? AND status = 'pending' AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')),0) AS reservedBytes,
            (SELECT COUNT(*) FROM attachments WHERE owner_id = ? AND status = 'complete') AS completedFiles`,
  )
    .bind(userId, userId, userId)
    .first<{
      storedBytes: number;
      reservedBytes: number;
      completedFiles: number;
    }>();
  const limitBytes = Number(env.MAX_STORAGE_BYTES ?? 8_000_000_000);
  return {
    ...row,
    limitBytes,
    availableBytes: Math.max(
      0,
      limitBytes - (row?.storedBytes ?? 0) - (row?.reservedBytes ?? 0),
    ),
  };
}
