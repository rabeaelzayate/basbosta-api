import { z } from "zod";
import { Hono, type Context } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import type { AppVariables, Env } from "../../types/env";
import { enqueuePrivateNotification } from "../../lib/notifications";

const createMessageSchema = z
  .object({
    clientId: z.string().uuid(),
    type: z.enum([
      "text",
      "encrypted_payload",
      "image",
      "video",
      "audio",
      "voice_note",
      "document",
      "sticker",
      "gif",
      "emoji",
      "link",
      "system",
    ]),
    body: z.string().min(1).max(20_000).optional(),
    replyToId: z.string().uuid().optional(),
    attachmentIds: z.array(z.string().uuid()).max(10).default([]),
  })
  .strict()
  .refine(
    (value) =>
      (!["text", "encrypted_payload", "emoji", "link", "system"].includes(
        value.type,
      ) ||
        Boolean(value.body)) &&
      (![
        "image",
        "video",
        "audio",
        "voice_note",
        "document",
        "sticker",
        "gif",
      ].includes(value.type) ||
        value.attachmentIds.length > 0),
    "Text messages require a body and media messages require attachments",
  );

const updateMessageSchema = z
  .object({ body: z.string().min(1).max(20_000) })
  .strict();
const reactionSchema = z.object({ emoji: z.string().min(1).max(32) }).strict();
const replySchema = z
  .object({
    clientId: z.string().uuid(),
    type: z.enum(["text", "encrypted_payload"]),
    body: z.string().min(1).max(20_000),
  })
  .strict();
const listSchema = z.object({
  cursor: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

type ConversationContext = {
  userId: string;
  conversationId: string;
  partnerId: string;
};

async function getConversationContext(
  env: Env,
  uid: string,
): Promise<ConversationContext | null> {
  return env.DB.prepare(
    `SELECT users.id AS userId, conversation_members.conversation_id AS conversationId,
            partner.id AS partnerId
     FROM users
     JOIN conversation_members ON conversation_members.user_id = users.id
     JOIN conversation_members partner_member
       ON partner_member.conversation_id = conversation_members.conversation_id
       AND partner_member.user_id <> users.id
     JOIN users partner ON partner.id = partner_member.user_id AND partner.is_active = 1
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

  const rows = (await query.all<{ id: string; sequence: number }>()).results;
  const hasMore = rows.length > limit;
  const data = await includeAttachmentIds(
    c.env.DB,
    hasMore ? rows.slice(0, limit) : rows,
  );
  const nextCursor =
    hasMore && data.length ? data[data.length - 1].sequence : null;
  return c.json({ success: true, data, pagination: { nextCursor, hasMore } });
});

messageRoutes.get("/sync", async (c) => {
  const parsed = z
    .object({
      afterSequence: z.coerce.number().int().min(0).default(0),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    })
    .safeParse(c.req.query());
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Sync cursor is invalid",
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
  const rows = await c.env.DB.prepare(
    `SELECT m.id, m.sender_id AS senderId, m.client_id AS clientId, m.message_type AS type,
            CASE WHEN m.deleted_at IS NULL AND hidden.message_id IS NULL THEN m.body ELSE NULL END AS body,
            m.reply_to_id AS replyToId, m.sequence, m.created_at AS createdAt,
            m.edited_at AS editedAt, m.deleted_at AS deletedAt
     FROM messages m LEFT JOIN message_user_deletions hidden
       ON hidden.message_id = m.id AND hidden.user_id = ?
     WHERE m.conversation_id = ? AND m.sequence > ?
     ORDER BY m.sequence ASC LIMIT ?`,
  )
    .bind(
      context.userId,
      context.conversationId,
      parsed.data.afterSequence,
      parsed.data.limit + 1,
    )
    .all<{ id: string; sequence: number }>();
  const hasMore = rows.results.length > parsed.data.limit;
  const page = hasMore
    ? rows.results.slice(0, parsed.data.limit)
    : rows.results;
  const data = await includeAttachmentIds(c.env.DB, page);
  return c.json({
    success: true,
    data,
    pagination: {
      hasMore,
      nextCursor: hasMore ? (data.at(-1)?.sequence ?? null) : null,
    },
  });
});

messageRoutes.get("/unread-count", async (c) => {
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
  const unread = await c.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM messages m
     LEFT JOIN message_user_states state ON state.user_id = ?
     WHERE m.conversation_id = ? AND m.sender_id <> ? AND m.deleted_at IS NULL
       AND m.sequence > COALESCE(state.last_read_sequence, 0)
       AND NOT EXISTS (SELECT 1 FROM message_user_deletions hidden WHERE hidden.message_id = m.id AND hidden.user_id = ?)`,
  )
    .bind(
      context.userId,
      context.conversationId,
      context.userId,
      context.userId,
    )
    .first<{ count: number }>();
  return c.json({ success: true, data: { unreadCount: unread?.count ?? 0 } });
});

messageRoutes.post("/read-all", async (c) => {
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
  const max = await c.env.DB.prepare(
    "SELECT COALESCE(MAX(sequence), 0) AS sequence FROM messages WHERE conversation_id = ? AND sender_id <> ? AND deleted_at IS NULL",
  )
    .bind(context.conversationId, context.userId)
    .first<{ sequence: number }>();
  const sequence = max?.sequence ?? 0;
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO message_receipts (message_id, user_id, delivered_at, read_at)
       SELECT id, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
       FROM messages WHERE conversation_id = ? AND sender_id <> ? AND deleted_at IS NULL AND sequence <= ?
       ON CONFLICT(message_id, user_id) DO UPDATE SET
         delivered_at = COALESCE(delivered_at, excluded.delivered_at), read_at = excluded.read_at`,
    ).bind(context.userId, context.conversationId, context.userId, sequence),
    c.env.DB.prepare(
      `INSERT INTO message_user_states (user_id, last_read_sequence) VALUES (?, ?)
       ON CONFLICT(user_id) DO UPDATE SET last_read_sequence = MAX(last_read_sequence, excluded.last_read_sequence),
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    ).bind(context.userId, sequence),
  ]);
  return c.json({ success: true, data: { readThroughSequence: sequence } });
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

  if (parsed.data.attachmentIds.length > 0) {
    const uniqueIds = new Set(parsed.data.attachmentIds);
    if (uniqueIds.size !== parsed.data.attachmentIds.length)
      return c.json(
        {
          success: false,
          code: "VALIDATION_ERROR",
          message: "Attachment IDs must be unique",
        },
        400,
      );
    const placeholders = parsed.data.attachmentIds.map(() => "?").join(",");
    const valid = await c.env.DB.prepare(
      `SELECT COUNT(*) AS count FROM attachments
       WHERE owner_id = ? AND status = 'complete' AND id IN (${placeholders})`,
    )
      .bind(context.userId, ...parsed.data.attachmentIds)
      .first<{ count: number }>();
    if (valid?.count !== parsed.data.attachmentIds.length)
      return c.json(
        {
          success: false,
          code: "ATTACHMENT_UNAVAILABLE",
          message: "One or more attachments are unavailable",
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
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO messages (id, conversation_id, sender_id, client_id, message_type, body, reply_to_id, sequence)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        messageId,
        context.conversationId,
        context.userId,
        parsed.data.clientId,
        parsed.data.type,
        parsed.data.body ?? null,
        parsed.data.replyToId ?? null,
        allocation.sequence,
      ),
      ...parsed.data.attachmentIds.map((attachmentId) =>
        c.env.DB.prepare(
          "INSERT INTO message_attachments (message_id, attachment_id) VALUES (?, ?)",
        ).bind(messageId, attachmentId),
      ),
    ]);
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
  await publishEvent(c, context.conversationId, "message.created", {
    id: messageId,
    senderId: context.userId,
    clientId: parsed.data.clientId,
    sequence: allocation.sequence,
    attachmentIds: parsed.data.attachmentIds,
  });
  await enqueuePrivateNotification(
    c.env,
    context.partnerId,
    `message:${messageId}`,
    "message",
    {
      messageId,
    },
  );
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
  const data = await includeAttachmentIds(c.env.DB, [
    message as Record<string, unknown> & { id: string },
  ]);
  return c.json({ success: true, data: data[0] });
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
  await publishEvent(c, context.conversationId, "message.updated", {
    id: messageId,
  });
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
  await publishEvent(c, context.conversationId, "message.deleted", {
    id: c.req.param("id"),
    deletedForEveryone: true,
  });
  return c.json({
    success: true,
    message: "Message deleted for everyone",
    data: { deleted: true },
  });
});

messageRoutes.post("/:id/delete-for-me", async (c) => {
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
    `INSERT OR IGNORE INTO message_user_deletions (message_id, user_id)
     SELECT id, ? FROM messages WHERE id = ? AND conversation_id = ?`,
  )
    .bind(context.userId, c.req.param("id"), context.conversationId)
    .run();
  const exists = await c.env.DB.prepare(
    "SELECT id FROM messages WHERE id = ? AND conversation_id = ?",
  )
    .bind(c.req.param("id"), context.conversationId)
    .first();
  if (!exists)
    return c.json(
      {
        success: false,
        code: "MESSAGE_NOT_FOUND",
        message: "Message not found",
      },
      404,
    );
  return c.json({
    success: true,
    data: { hidden: true, created: result.meta.changes === 1 },
  });
});

messageRoutes.post("/:id/reply", async (c) => {
  const parsed = replySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Reply is invalid",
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
  const parentId = c.req.param("id");
  const parent = await c.env.DB.prepare(
    "SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL",
  )
    .bind(parentId, context.conversationId)
    .first();
  if (!parent)
    return c.json(
      {
        success: false,
        code: "REPLY_NOT_FOUND",
        message: "Reply target is unavailable",
      },
      404,
    );
  const duplicate = await c.env.DB.prepare(
    "SELECT id, sequence FROM messages WHERE sender_id = ? AND client_id = ? LIMIT 1",
  )
    .bind(context.userId, parsed.data.clientId)
    .first();
  if (duplicate)
    return c.json({ success: true, data: duplicate, deduplicated: true });
  const allocation = await c.env.DB.prepare(
    `UPDATE conversations SET next_sequence = next_sequence + 1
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
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO messages (id, conversation_id, sender_id, client_id, message_type, body, reply_to_id, sequence)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      context.conversationId,
      context.userId,
      parsed.data.clientId,
      parsed.data.type,
      parsed.data.body,
      parentId,
      allocation.sequence,
    )
    .run();
  return c.json(
    {
      success: true,
      data: { id, sequence: allocation.sequence, status: "sent" },
    },
    201,
  );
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
  await publishEvent(
    c,
    context.conversationId,
    markRead ? "message.read" : "message.delivered",
    {
      messageId: message.id,
      userId: context.userId,
      sequence: message.sequence,
    },
  );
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
  await publishEvent(c, context.conversationId, "message.reaction.added", {
    messageId,
    userId: context.userId,
    emoji: parsed.data.emoji,
  });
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
  await publishEvent(c, context.conversationId, "message.reaction.removed", {
    messageId: c.req.param("id"),
    userId: context.userId,
    emoji: parsed.data.emoji,
  });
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
  await publishEvent(c, context.conversationId, "message.updated", {
    id: messageId,
    pinned: true,
  });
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
  await publishEvent(c, context.conversationId, "message.updated", {
    id: c.req.param("id"),
    pinned: false,
  });
  return c.json({ success: true, data: { unpinned: true } });
});

async function publishEvent(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  conversationId: string,
  type: string,
  data: Record<string, unknown>,
) {
  try {
    const id = c.env.CHAT_ROOM.idFromName(conversationId);
    const room = c.env.CHAT_ROOM.get(id);
    await room.fetch(
      new Request("https://chat-room/internal/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, data }),
      }),
    );
  } catch {
    console.warn(
      JSON.stringify({
        event: "realtime_publish_failed",
        requestId: c.get("requestId"),
        type,
      }),
    );
  }
}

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
     WHERE p.conversation_id = ? AND m.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM message_user_deletions hidden
                       WHERE hidden.message_id = m.id AND hidden.user_id = ?)
     ORDER BY p.pinned_at DESC LIMIT 100`,
  )
    .bind(context.conversationId, context.userId)
    .all();
  const data = await includeAttachmentIds(
    c.env.DB,
    rows.results as Array<Record<string, unknown> & { id: string }>,
  );
  return c.json({ success: true, data });
});

async function includeAttachmentIds<T extends { id: string }>(
  db: Env["DB"],
  messages: T[],
): Promise<Array<T & { attachmentIds: string[] }>> {
  if (messages.length === 0) return [];
  const placeholders = messages.map(() => "?").join(",");
  const result = await db
    .prepare(
      `SELECT message_id AS messageId, attachment_id AS attachmentId
       FROM message_attachments WHERE message_id IN (${placeholders})`,
    )
    .bind(...messages.map((message) => message.id))
    .all<{ messageId: string; attachmentId: string }>();
  const attachments = new Map<string, string[]>();
  for (const item of result.results) {
    const ids = attachments.get(item.messageId) ?? [];
    ids.push(item.attachmentId);
    attachments.set(item.messageId, ids);
  }
  return messages.map((message) => ({
    ...message,
    attachmentIds: attachments.get(message.id) ?? [],
  }));
}
