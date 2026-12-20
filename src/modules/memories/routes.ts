import { z } from "zod";
import { Hono, type Context } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";

const memorySchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(4000).nullable().optional(),
    memoryDate: z.string().date(),
    locationLabel: z.string().trim().max(160).nullable().optional(),
    encrypted: z.boolean().default(false),
  })
  .strict();
const albumSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();
const reactionSchema = z.object({ emoji: z.string().min(1).max(32) }).strict();

export const memoryRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
memoryRoutes.use("*", requireFirebaseUser);

memoryRoutes.get("/timeline", async (c) => listMemories(c));
memoryRoutes.get("/", async (c) => listMemories(c));

async function listMemories(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
) {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const cursor = c.req.query("cursor");
  if (cursor && !z.string().uuid().safeParse(cursor).success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Memory cursor is invalid",
      },
      400,
    );
  const cursorRecord = cursor
    ? await c.env.DB.prepare(
        `SELECT memory_date AS memoryDate, created_at AS createdAt, id
         FROM memories WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
      )
        .bind(cursor, pair.conversationId)
        .first<{ memoryDate: string; createdAt: string; id: string }>()
    : null;
  if (cursor && !cursorRecord)
    return c.json(
      {
        success: false,
        code: "CURSOR_NOT_FOUND",
        message: "Memory cursor is unavailable",
      },
      400,
    );
  const rows = await c.env.DB.prepare(
    `SELECT memories.id, memories.title, memories.description,
            memories.memory_date AS memoryDate, memories.location_label AS locationLabel,
            memories.is_encrypted AS encrypted,
            EXISTS(SELECT 1 FROM memory_favorites f WHERE f.memory_id = memories.id AND f.user_id = ?) AS isFavorite,
            memories.created_at AS createdAt, memories.updated_at AS updatedAt
     FROM memories WHERE memories.conversation_id = ? AND memories.deleted_at IS NULL
       AND (? IS NULL OR memories.memory_date < ?
         OR (memories.memory_date = ? AND memories.created_at < ?)
         OR (memories.memory_date = ? AND memories.created_at = ? AND memories.id < ?))
     ORDER BY memories.memory_date DESC, memories.created_at DESC LIMIT 51`,
  )
    .bind(
      pair.userId,
      pair.conversationId,
      cursorRecord?.id ?? null,
      cursorRecord?.memoryDate ?? null,
      cursorRecord?.memoryDate ?? null,
      cursorRecord?.createdAt ?? null,
      cursorRecord?.memoryDate ?? null,
      cursorRecord?.createdAt ?? null,
      cursorRecord?.id ?? null,
    )
    .all<Record<string, unknown>>();
  const hasMore = rows.results.length > 50;
  const data = hasMore ? rows.results.slice(0, 50) : rows.results;
  return c.json({
    success: true,
    data,
    pagination: {
      hasMore,
      nextCursor: hasMore ? (data.at(-1)?.id ?? null) : null,
    },
  });
}

memoryRoutes.post("/", async (c) => {
  const parsed = memorySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Memory is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO memories (id, conversation_id, created_by, title, description, memory_date, location_label, is_encrypted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      pair.conversationId,
      pair.userId,
      parsed.data.title,
      parsed.data.description ?? null,
      parsed.data.memoryDate,
      parsed.data.locationLabel ?? null,
      Number(parsed.data.encrypted),
    )
    .run();
  return c.json({ success: true, data: { id } }, 201);
});

memoryRoutes.get("/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const memory = await c.env.DB.prepare(
    `SELECT id, title, description, memory_date AS memoryDate,
            location_label AS locationLabel, is_encrypted AS encrypted,
            created_at AS createdAt, updated_at AS updatedAt
     FROM memories WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .first();
  if (!memory)
    return c.json(
      { success: false, code: "MEMORY_NOT_FOUND", message: "Memory not found" },
      404,
    );
  return c.json({ success: true, data: memory });
});

memoryRoutes.patch("/:id", async (c) => {
  const parsed = memorySchema
    .partial()
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Memory update is invalid",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const columns = {
    title: "title",
    description: "description",
    memoryDate: "memory_date",
    locationLabel: "location_label",
    encrypted: "is_encrypted",
  } as const;
  const entries = Object.entries(parsed.data) as Array<
    [keyof typeof columns, string | number | null | boolean]
  >;
  const setters = entries.map(([key]) => `${columns[key]} = ?`);
  const result = await c.env.DB.prepare(
    `UPDATE memories SET ${setters.join(", ")}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(
      ...entries.map(([key, value]) =>
        key === "encrypted" ? Number(value) : value,
      ),
      c.req.param("id"),
      pair.conversationId,
    )
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      { success: false, code: "MEMORY_NOT_FOUND", message: "Memory not found" },
      404,
    );
  return c.json({ success: true, data: { updated: true } });
});

memoryRoutes.delete("/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `UPDATE memories SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      { success: false, code: "MEMORY_NOT_FOUND", message: "Memory not found" },
      404,
    );
  return c.json({ success: true, data: { deleted: true } });
});

memoryRoutes.post("/:id/favorite", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO memory_favorites (memory_id, user_id)
     SELECT id, ? FROM memories WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(pair.userId, c.req.param("id"), pair.conversationId)
    .run();
  const memory = await c.env.DB.prepare(
    "SELECT id FROM memories WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL",
  )
    .bind(c.req.param("id"), pair.conversationId)
    .first();
  if (!memory)
    return c.json(
      { success: false, code: "MEMORY_NOT_FOUND", message: "Memory not found" },
      404,
    );
  return c.json({
    success: true,
    data: { favorite: true, created: result.meta.changes === 1 },
  });
});

memoryRoutes.delete("/:id/favorite", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  await c.env.DB.prepare(
    `DELETE FROM memory_favorites WHERE memory_id = ? AND user_id = ?
     AND EXISTS (SELECT 1 FROM memories WHERE id = ? AND conversation_id = ?)`,
  )
    .bind(
      c.req.param("id"),
      pair.userId,
      c.req.param("id"),
      pair.conversationId,
    )
    .run();
  return c.json({ success: true, data: { favorite: false } });
});

memoryRoutes.post("/:id/reactions", async (c) => {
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
    `INSERT OR IGNORE INTO memory_reactions (memory_id, user_id, emoji)
     SELECT id, ?, ? FROM memories WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(
      pair.userId,
      parsed.data.emoji,
      c.req.param("id"),
      pair.conversationId,
    )
    .run();
  const memory = await c.env.DB.prepare(
    "SELECT id FROM memories WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL",
  )
    .bind(c.req.param("id"), pair.conversationId)
    .first();
  if (!memory)
    return c.json(
      { success: false, code: "MEMORY_NOT_FOUND", message: "Memory not found" },
      404,
    );
  return c.json(
    {
      success: true,
      data: { reacted: true, created: result.meta.changes === 1 },
    },
    201,
  );
});

memoryRoutes.get("/albums", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const rows = await c.env.DB.prepare(
    `SELECT id, title, description, cover_attachment_id AS coverAttachmentId,
            created_at AS createdAt, updated_at AS updatedAt,
            (SELECT COUNT(*) FROM album_memories am WHERE am.album_id = albums.id) AS memoryCount
     FROM albums WHERE conversation_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100`,
  )
    .bind(pair.conversationId)
    .all();
  return c.json({ success: true, data: rows.results });
});

memoryRoutes.post("/albums", async (c) => {
  const parsed = albumSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      { success: false, code: "VALIDATION_ERROR", message: "Album is invalid" },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO albums (id, conversation_id, created_by, title, description) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(
      id,
      pair.conversationId,
      pair.userId,
      parsed.data.title,
      parsed.data.description ?? null,
    )
    .run();
  return c.json({ success: true, data: { id } }, 201);
});

memoryRoutes.get("/albums/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const album = await c.env.DB.prepare(
    `SELECT id, title, description, cover_attachment_id AS coverAttachmentId,
            created_at AS createdAt, updated_at AS updatedAt
     FROM albums WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .first();
  if (!album)
    return c.json(
      { success: false, code: "ALBUM_NOT_FOUND", message: "Album not found" },
      404,
    );
  const memories = await c.env.DB.prepare(
    `SELECT memories.id, memories.title, memories.memory_date AS memoryDate
     FROM album_memories JOIN memories ON memories.id = album_memories.memory_id
     WHERE album_memories.album_id = ? AND memories.deleted_at IS NULL ORDER BY memories.memory_date DESC`,
  )
    .bind(c.req.param("id"))
    .all();
  return c.json({
    success: true,
    data: { ...album, memories: memories.results },
  });
});

memoryRoutes.patch("/albums/:id", async (c) => {
  const parsed = albumSchema
    .partial()
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Album update is invalid",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const entries = Object.entries(parsed.data) as Array<
    ["title" | "description", string | null]
  >;
  const columns = { title: "title", description: "description" } as const;
  const setters = entries.map(([key]) => `${columns[key]} = ?`);
  const result = await c.env.DB.prepare(
    `UPDATE albums SET ${setters.join(", ")}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(
      ...entries.map(([, value]) => value),
      c.req.param("id"),
      pair.conversationId,
    )
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      { success: false, code: "ALBUM_NOT_FOUND", message: "Album not found" },
      404,
    );
  return c.json({ success: true, data: { updated: true } });
});

memoryRoutes.delete("/albums/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `UPDATE albums SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      { success: false, code: "ALBUM_NOT_FOUND", message: "Album not found" },
      404,
    );
  return c.json({ success: true, data: { deleted: true } });
});
