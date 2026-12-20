import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import type { AppVariables, Env } from "../../types/env";

export const conversationRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
conversationRoutes.use("*", requireFirebaseUser);

conversationRoutes.get("/", async (c) => {
  const conversation = await c.env.DB.prepare(
    `SELECT conversation.id, conversation.updated_at AS updatedAt,
            conversation.wallpaper_key AS wallpaperKey,
            conversation.notifications_muted_until AS notificationsMutedUntil,
            COALESCE(state.last_read_sequence, 0) AS lastReadSequence,
            (SELECT COUNT(*) FROM messages m
             WHERE m.conversation_id = conversation.id
               AND m.sender_id <> me.id
               AND m.sequence > COALESCE(state.last_read_sequence, 0)
               AND m.deleted_at IS NULL) AS unreadCount
     FROM users me
     JOIN conversation_members member ON member.user_id = me.id
     JOIN conversations conversation ON conversation.id = member.conversation_id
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
