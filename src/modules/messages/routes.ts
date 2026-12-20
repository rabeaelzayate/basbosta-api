import { z } from "zod";
import { Hono, type Context } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import type { AppVariables, Env } from "../../types/env";

const createMessageSchema = z
  .object({
    clientId: z.string().uuid(),
    type: z.enum(["text", "encrypted_payload"]),
    body: z.string().min(1).max(20_000),
    replyToId: z.string().uuid().optional(),
  })
  .strict();

const updateMessageSchema = z
  .object({ body: z.string().min(1).max(20_000) })
  .strict();
const reactionSchema = z.object({ emoji: z.string().min(1).max(32) }).strict();
const listSchema = z.object({
  cursor: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

type ConversationContext = { userId: string; conversationId: string };

async function getConversationContext(
  env: Env,
  uid: string,
): Promise<ConversationContext | null> {
  return env.DB.prepare(
    `SELECT users.id AS userId, conversation_members.conversation_id AS conversationId
     FROM users
     JOIN conversation_members ON conversation_members.user_id = users.id
     WHERE users.firebase_uid = ? AND users.is_active = 1 LIMIT 1`,
  )
    .bind(uid)
    .first<ConversationContext>();
}

export const messageRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
messageRoutes.use("*", requireFirebaseUser);

messageRoutes.get("/", async (c) => {
  const parsed = listSchema.safeParse(c.req.query());
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Pagination parameters are invalid",
      },
      400,
    );
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );

  const { cursor, limit } = parsed.data;
  const query = cursor
    ? c.env.DB.prepare(
        `SELECT m.id, m.sender_id AS senderId, m.client_id AS clientId, m.message_type AS type,
                CASE WHEN m.deleted_at IS NULL AND hidden.message_id IS NULL THEN m.body ELSE NULL END AS body,
                m.reply_to_id AS replyToId, m.sequence, m.created_at AS createdAt, m.edited_at AS editedAt,
                m.deleted_at AS deletedAt
         FROM messages m
         LEFT JOIN message_user_deletions hidden ON hidden.message_id = m.id AND hidden.user_id = ?
         WHERE m.conversation_id = ? AND m.sequence < ?
         ORDER BY m.sequence DESC LIMIT ?`,
      ).bind(context.userId, context.conversationId, cursor, limit + 1)
    : c.env.DB.prepare(
        `SELECT m.id, m.sender_id AS senderId, m.client_id AS clientId, m.message_type AS type,
                CASE WHEN m.deleted_at IS NULL AND hidden.message_id IS NULL THEN m.body ELSE NULL END AS body,
                m.reply_to_id AS replyToId, m.sequence, m.created_at AS createdAt, m.edited_at AS editedAt,
                m.deleted_at AS deletedAt
         FROM messages m
         LEFT JOIN message_user_deletions hidden ON hidden.message_id = m.id AND hidden.user_id = ?
         WHERE m.conversation_id = ?
         ORDER BY m.sequence DESC LIMIT ?`,
      ).bind(context.userId, context.conversationId, limit + 1);

  const rows = (await query.all()).results;
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor =
    hasMore && data.length ? data[data.length - 1].sequence : null;
  return c.json({ success: true, data, pagination: { nextCursor, hasMore } });
});

messageRoutes.post("/", async (c) => {
  const parsed = createMessageSchema.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Message is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );

  const existing = await c.env.DB.prepare(
    "SELECT id, sequence FROM messages WHERE sender_id = ? AND client_id = ? LIMIT 1",
  )
    .bind(context.userId, parsed.data.clientId)
    .first<{ id: string; sequence: number }>();
  if (existing)
    return c.json({ success: true, data: existing, deduplicated: true });

  if (parsed.data.replyToId) {
    const reply = await c.env.DB.prepare(
      "SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL",
    )
      .bind(parsed.data.replyToId, context.conversationId)
      .first();
    if (!reply)
      return c.json(
        {
          success: false,
          code: "REPLY_NOT_FOUND",
          message: "Reply target is unavailable",
        },
        404,
      );
  }

  const allocation = await c.env.DB.prepare(
    `UPDATE conversations SET next_sequence = next_sequence + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? RETURNING next_sequence - 1 AS sequence`,
  )
    .bind(context.conversationId)
    .first<{ sequence: number }>();
  if (!allocation)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is unavailable",
      },
      404,
    );

  const messageId = crypto.randomUUID();
  try {
    await c.env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, sender_id, client_id, message_type, body, reply_to_id, sequence)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        messageId,
        context.conversationId,
        context.userId,
        parsed.data.clientId,
        parsed.data.type,
        parsed.data.body,
        parsed.data.replyToId ?? null,
        allocation.sequence,
      )
      .run();
  } catch {
    const duplicate = await c.env.DB.prepare(
      "SELECT id, sequence FROM messages WHERE sender_id = ? AND client_id = ? LIMIT 1",
    )
      .bind(context.userId, parsed.data.clientId)
      .first<{ id: string; sequence: number }>();
    if (duplicate)
      return c.json({ success: true, data: duplicate, deduplicated: true });
    return c.json(
      {
        success: false,
        code: "MESSAGE_WRITE_FAILED",
        message: "Message could not be saved",
      },
      409,
    );
  }
  return c.json(
    {
      success: true,
      message: "Message sent",
      data: { id: messageId, sequence: allocation.sequence, status: "sent" },
    },
    201,
  );
});

messageRoutes.get("/:id", async (c) => {
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const message = await c.env.DB.prepare(
    `SELECT m.id, m.sender_id AS senderId, m.client_id AS clientId, m.message_type AS type,
            CASE WHEN m.deleted_at IS NULL AND hidden.message_id IS NULL THEN m.body ELSE NULL END AS body,
            m.reply_to_id AS replyToId, m.sequence, m.created_at AS createdAt, m.edited_at AS editedAt,
            m.deleted_at AS deletedAt
     FROM messages m LEFT JOIN message_user_deletions hidden ON hidden.message_id = m.id AND hidden.user_id = ?
     WHERE m.id = ? AND m.conversation_id = ? LIMIT 1`,
  )
    .bind(context.userId, c.req.param("id"), context.conversationId)
    .first();
  if (!message)
    return c.json(
      {
        success: false,
        code: "MESSAGE_NOT_FOUND",
        message: "Message not found",
      },
      404,
    );
  return c.json({ success: true, data: message });
});

messageRoutes.patch("/:id", async (c) => {
  const parsed = updateMessageSchema.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Message update is invalid",
      },
      400,
    );
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const messageId = c.req.param("id");
  const message = await c.env.DB.prepare(
    "SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND sender_id = ? AND deleted_at IS NULL",
  )
    .bind(messageId, context.conversationId, context.userId)
    .first();
  if (!message)
    return c.json(
      {
        success: false,
        code: "MESSAGE_NOT_FOUND",
        message: "Editable message not found",
      },
      404,
    );

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO message_versions (id, message_id, editor_id, body)
       SELECT ?, id, sender_id, body FROM messages WHERE id = ? AND sender_id = ? AND deleted_at IS NULL`,
    ).bind(crypto.randomUUID(), messageId, context.userId),
    c.env.DB.prepare(
      `UPDATE messages SET body = ?, edited_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ? AND sender_id = ? AND deleted_at IS NULL`,
    ).bind(parsed.data.body, messageId, context.userId),
  ]);
  return c.json({
    success: true,
    message: "Message updated",
    data: { id: messageId },
  });
});

messageRoutes.delete("/:id", async (c) => {
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const result = await c.env.DB.prepare(
    `UPDATE messages SET body = NULL, deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND sender_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), context.conversationId, context.userId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "MESSAGE_NOT_FOUND",
        message: "Deletable message not found",
      },
      404,
    );
  return c.json({
    success: true,
    message: "Message deleted for everyone",
    data: { deleted: true },
  });
});

messageRoutes.post("/:id/read", async (c) => recordReceipt(c, true));
messageRoutes.post("/:id/delivered", async (c) => recordReceipt(c, false));

async function recordReceipt(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  markRead: boolean,
) {
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const message = await c.env.DB.prepare(
    "SELECT id, sequence FROM messages WHERE id = ? AND conversation_id = ? AND sender_id <> ? AND deleted_at IS NULL",
  )
    .bind(c.req.param("id"), context.conversationId, context.userId)
    .first<{ id: string; sequence: number }>();
  if (!message)
    return c.json(
      {
        success: false,
        code: "MESSAGE_NOT_FOUND",
        message: "Message not found",
      },
      404,
    );

  if (markRead) {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO message_receipts (message_id, user_id, delivered_at, read_at)
         VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
         ON CONFLICT(message_id, user_id) DO UPDATE SET delivered_at = COALESCE(delivered_at, excluded.delivered_at), read_at = excluded.read_at`,
      ).bind(message.id, context.userId),
      c.env.DB.prepare(
        `INSERT INTO message_user_states (user_id, last_read_sequence) VALUES (?, ?)
         ON CONFLICT(user_id) DO UPDATE SET last_read_sequence = MAX(last_read_sequence, excluded.last_read_sequence),
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      ).bind(context.userId, message.sequence),
    ]);
  } else {
    await c.env.DB.prepare(
      `INSERT INTO message_receipts (message_id, user_id, delivered_at)
       VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(message_id, user_id) DO UPDATE SET delivered_at = COALESCE(delivered_at, excluded.delivered_at)`,
    )
      .bind(message.id, context.userId)
      .run();
  }
  return c.json({
    success: true,
    data: { messageId: message.id, status: markRead ? "read" : "delivered" },
  });
}

messageRoutes.post("/:id/reactions", async (c) => {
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
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const messageId = c.req.param("id");
  const message = await c.env.DB.prepare(
    "SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL",
  )
    .bind(messageId, context.conversationId)
    .first();
  if (!message)
    return c.json(
      {
        success: false,
        code: "MESSAGE_NOT_FOUND",
        message: "Message not found",
      },
      404,
    );
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)",
  )
    .bind(messageId, context.userId, parsed.data.emoji)
    .run();
  return c.json(
    { success: true, data: { messageId, emoji: parsed.data.emoji } },
    201,
  );
});

messageRoutes.delete("/:id/reactions", async (c) => {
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
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  await c.env.DB.prepare(
    `DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?
     AND EXISTS (SELECT 1 FROM messages WHERE id = ? AND conversation_id = ?)`,
  )
    .bind(
      c.req.param("id"),
      context.userId,
      c.req.param("id"),
      context.conversationId,
    )
    .run();
  return c.json({ success: true, data: { removed: true } });
});

messageRoutes.post("/:id/pin", async (c) => {
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const messageId = c.req.param("id");
  const message = await c.env.DB.prepare(
    "SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL",
  )
    .bind(messageId, context.conversationId)
    .first();
  if (!message)
    return c.json(
      {
        success: false,
        code: "MESSAGE_NOT_FOUND",
        message: "Message not found",
      },
      404,
    );
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO pinned_messages (conversation_id, message_id, pinned_by) VALUES (?, ?, ?)",
  )
    .bind(context.conversationId, messageId, context.userId)
    .run();
  return c.json({ success: true, data: { messageId, pinned: true } });
});

messageRoutes.delete("/:id/pin", async (c) => {
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  await c.env.DB.prepare(
    "DELETE FROM pinned_messages WHERE conversation_id = ? AND message_id = ?",
  )
    .bind(context.conversationId, c.req.param("id"))
    .run();
  return c.json({ success: true, data: { unpinned: true } });
});

messageRoutes.get("/pinned", async (c) => {
  const context = await getConversationContext(c.env, c.get("uid"));
  if (!context)
    return c.json(
      {
        success: false,
        code: "CONVERSATION_UNAVAILABLE",
        message: "Private conversation is not provisioned",
      },
      404,
    );
  const rows = await c.env.DB.prepare(
    `SELECT m.id, m.sender_id AS senderId, m.message_type AS type, m.body, m.sequence,
            m.created_at AS createdAt, p.pinned_at AS pinnedAt
     FROM pinned_messages p JOIN messages m ON m.id = p.message_id
     WHERE p.conversation_id = ? AND m.deleted_at IS NULL ORDER BY p.pinned_at DESC LIMIT 100`,
  )
    .bind(context.conversationId)
    .all();
  return c.json({ success: true, data: rows.results });
});
