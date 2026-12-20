import { z } from "zod";
import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";
import { enqueuePrivateNotification } from "../../lib/notifications";

const presets = [
  "وحشتيني",
  "وحشتني",
  "بحبك",
  "صباح الخير يا بسبوسة",
  "تصبحي على خير",
  "بفكر فيكي",
  "❤️❤️❤️",
] as const;
const noteSchema = z
  .object({
    preset: z.enum(presets).optional(),
    body: z.string().trim().min(1).max(1000).optional(),
    scheduledAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.preset || value.body));
const reactionSchema = z.object({ emoji: z.string().min(1).max(32) }).strict();

export const loveNoteRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
loveNoteRoutes.use("*", requireFirebaseUser);

loveNoteRoutes.get("/", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const cursor = c.req.query("cursor");
  if (
    cursor &&
    !z.string().datetime({ offset: true }).safeParse(cursor).success
  )
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Cursor is invalid",
      },
      400,
    );
  const rows = await c.env.DB.prepare(
    `SELECT id, sender_id AS senderId, recipient_id AS recipientId, body,
            scheduled_at AS scheduledAt, delivered_at AS deliveredAt,
            favorite_at AS favoriteAt, created_at AS createdAt
     FROM love_notes WHERE conversation_id = ? AND deleted_at IS NULL
       AND (? IS NULL OR created_at < ?) ORDER BY created_at DESC LIMIT 50`,
  )
    .bind(pair.conversationId, cursor ?? null, cursor ?? null)
    .all();
  return c.json({
    success: true,
    data: rows.results,
    pagination: {
      nextCursor:
        rows.results.length === 50
          ? (rows.results.at(-1)?.createdAt ?? null)
          : null,
      hasMore: rows.results.length === 50,
    },
  });
});

loveNoteRoutes.post("/", async (c) => {
  const parsed = noteSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Love note is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const body = parsed.data.body?.trim() || parsed.data.preset;
  const scheduledAt = parsed.data.scheduledAt ?? null;
  if (scheduledAt && Date.parse(scheduledAt) < Date.now() + 60_000)
    return c.json(
      {
        success: false,
        code: "SCHEDULE_TIME_INVALID",
        message: "Schedule time must be at least one minute in the future",
      },
      400,
    );
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO love_notes (id, conversation_id, sender_id, recipient_id, body, scheduled_at, delivered_at)
     VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? IS NULL THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END)`,
  )
    .bind(
      id,
      pair.conversationId,
      pair.userId,
      pair.partnerId,
      body,
      scheduledAt,
      scheduledAt,
    )
    .run();
  if (!scheduledAt)
    await enqueuePrivateNotification(
      c.env,
      pair.partnerId,
      `love-note:${id}`,
      "love_note",
      {
        loveNoteId: id,
      },
    );
  return c.json({ success: true, data: { id, scheduledAt } }, 201);
});

loveNoteRoutes.get("/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const note = await c.env.DB.prepare(
    `SELECT id, sender_id AS senderId, recipient_id AS recipientId, body,
            scheduled_at AS scheduledAt, delivered_at AS deliveredAt,
            favorite_at AS favoriteAt, created_at AS createdAt
     FROM love_notes WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .first();
  if (!note)
    return c.json(
      {
        success: false,
        code: "LOVE_NOTE_NOT_FOUND",
        message: "Love note not found",
      },
      404,
    );
  return c.json({ success: true, data: note });
});

loveNoteRoutes.post("/:id/reaction", async (c) => {
  const parsed = reactionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Reaction is invalid",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `INSERT OR REPLACE INTO love_note_reactions (love_note_id, user_id, emoji)
     SELECT id, ?, ? FROM love_notes
     WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL AND recipient_id = ?`,
  )
    .bind(
      pair.userId,
      parsed.data.emoji,
      c.req.param("id"),
      pair.conversationId,
      pair.userId,
    )
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "LOVE_NOTE_NOT_FOUND",
        message: "Received love note not found",
      },
      404,
    );
  return c.json({ success: true, data: { reacted: true } });
});

loveNoteRoutes.post("/:id/favorite", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `UPDATE love_notes SET favorite_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND recipient_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId, pair.userId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "LOVE_NOTE_NOT_FOUND",
        message: "Received love note not found",
      },
      404,
    );
  return c.json({ success: true, data: { favorite: true } });
});

loveNoteRoutes.delete("/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `UPDATE love_notes SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND sender_id = ? AND delivered_at IS NULL AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId, pair.userId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "LOVE_NOTE_NOT_FOUND",
        message: "Scheduled love note not found",
      },
      404,
    );
  return c.json({ success: true, data: { deleted: true } });
});
