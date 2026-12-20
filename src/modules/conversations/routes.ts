import { Hono } from "hono";
import { z } from "zod";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import type { AppVariables, Env } from "../../types/env";

const settingsSchema = z
  .object({
    wallpaperKey: z.string().trim().max(256).nullable().optional(),
    notificationsMutedUntil: z
      .string()
      .datetime({ offset: true })
      .nullable()
      .optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const conversationRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
conversationRoutes.use("*", requireFirebaseUser);

conversationRoutes.get("/", async (c) => {
  const conversation = await c.env.DB.prepare(
    `SELECT conversation.id, conversation.updated_at AS updatedAt,
            member_settings.wallpaper_key AS wallpaperKey,
            member_settings.notifications_muted_until AS notificationsMutedUntil,
            CASE WHEN member_settings.archived_at IS NULL THEN 0 ELSE 1 END AS archived,
            COALESCE(state.last_read_sequence, 0) AS lastReadSequence,
            (SELECT COUNT(*) FROM messages m
             WHERE m.conversation_id = conversation.id
               AND m.sender_id <> me.id
               AND m.sequence > COALESCE(state.last_read_sequence, 0)
               AND m.deleted_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM message_user_deletions hidden
                               WHERE hidden.message_id = m.id AND hidden.user_id = me.id)) AS unreadCount
     FROM users me
     JOIN conversation_members member ON member.user_id = me.id
     JOIN conversations conversation ON conversation.id = member.conversation_id
     LEFT JOIN conversation_user_settings member_settings
       ON member_settings.user_id = me.id AND member_settings.conversation_id = conversation.id
     LEFT JOIN message_user_states state ON state.user_id = me.id
     WHERE me.firebase_uid = ? AND me.is_active = 1
     LIMIT 1`,
  )
    .bind(c.get("uid"))
    .first();
  if (!conversation)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  return c.json({ success: true, data: conversation });
});

conversationRoutes.patch("/settings", async (c) => {
  const parsed = settingsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Conversation settings are invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const context = await c.env.DB.prepare(
    `SELECT users.id AS userId, conversation_members.conversation_id AS conversationId
     FROM users JOIN conversation_members ON conversation_members.user_id = users.id
     WHERE users.firebase_uid = ? AND users.is_active = 1 LIMIT 1`,
  )
    .bind(c.get("uid"))
    .first<{ userId: string; conversationId: string }>();
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const value = parsed.data;
  const result = await c.env.DB.prepare(
    `INSERT INTO conversation_user_settings
       (conversation_id, user_id, wallpaper_key, notifications_muted_until, archived_at)
     VALUES (?, ?, ?, ?, CASE WHEN ? = 1 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END)
     ON CONFLICT(conversation_id, user_id) DO UPDATE SET
       wallpaper_key = CASE WHEN ? = 1 THEN excluded.wallpaper_key ELSE conversation_user_settings.wallpaper_key END,
       notifications_muted_until = CASE WHEN ? = 1 THEN excluded.notifications_muted_until ELSE conversation_user_settings.notifications_muted_until END,
       archived_at = CASE WHEN ? = 1 THEN excluded.archived_at ELSE conversation_user_settings.archived_at END,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
  )
    .bind(
      context.conversationId,
      context.userId,
      value.wallpaperKey ?? null,
      value.notificationsMutedUntil ?? null,
      Number(value.archived ?? false),
      Number(Object.hasOwn(value, "wallpaperKey")),
      Number(Object.hasOwn(value, "notificationsMutedUntil")),
      Number(Object.hasOwn(value, "archived")),
    )
    .run();
  return c.json({ success: true, data: { updated: result.success } });
});

conversationRoutes.get("/statistics", async (c) => {
  const data = await c.env.DB.prepare(
    `SELECT COUNT(*) AS totalMessages,
            MIN(created_at) AS firstMessageAt,
            MAX(created_at) AS lastMessageAt,
            SUM(CASE WHEN message_type IN ('image','video','audio','voice_note','document') THEN 1 ELSE 0 END) AS mediaMessages
     FROM messages WHERE conversation_id = (
       SELECT member.conversation_id FROM users
       JOIN conversation_members member ON member.user_id = users.id
       WHERE users.firebase_uid = ? AND users.is_active = 1 LIMIT 1
     ) AND deleted_at IS NULL`,
  )
    .bind(c.get("uid"))
    .first();
  return c.json({ success: true, data });
});
