import { z } from "zod";
import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";

const dreamSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(3000).nullable().optional(),
    category: z.string().trim().min(1).max(40).default("general"),
    priority: z.number().int().min(0).max(3).default(0),
    dueDate: z.string().date().nullable().optional(),
    status: z
      .enum(["pending", "in_progress", "completed", "cancelled"])
      .default("pending"),
  })
  .strict();

export const dreamRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
dreamRoutes.use("*", requireFirebaseUser);

dreamRoutes.get("/statistics", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const data = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending
     FROM dreams WHERE conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(pair.conversationId)
    .first();
  return c.json({ success: true, data });
});

dreamRoutes.get("/", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const status = c.req.query("status");
  if (
    status &&
    !["pending", "in_progress", "completed", "cancelled"].includes(status)
  )
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Status is invalid",
      },
      400,
    );
  const result = status
    ? await c.env.DB.prepare(
        `SELECT id, title, description, category, priority, due_date AS dueDate,
                status, completed_at AS completedAt, created_at AS createdAt, updated_at AS updatedAt
         FROM dreams WHERE conversation_id = ? AND status = ? AND deleted_at IS NULL
         ORDER BY due_date, created_at DESC LIMIT 100`,
      )
        .bind(pair.conversationId, status)
        .all()
    : await c.env.DB.prepare(
        `SELECT id, title, description, category, priority, due_date AS dueDate,
                status, completed_at AS completedAt, created_at AS createdAt, updated_at AS updatedAt
         FROM dreams WHERE conversation_id = ? AND deleted_at IS NULL
         ORDER BY due_date, created_at DESC LIMIT 100`,
      )
        .bind(pair.conversationId)
        .all();
  return c.json({ success: true, data: result.results });
});

dreamRoutes.post("/", async (c) => {
  const parsed = dreamSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Dream is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO dreams (id, conversation_id, created_by, title, description, category, priority, due_date, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      pair.conversationId,
      pair.userId,
      parsed.data.title,
      parsed.data.description ?? null,
      parsed.data.category,
      parsed.data.priority,
      parsed.data.dueDate ?? null,
      parsed.data.status,
    )
    .run();
  return c.json({ success: true, data: { id } }, 201);
});

dreamRoutes.get("/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const dream = await c.env.DB.prepare(
    `SELECT id, title, description, category, priority, due_date AS dueDate,
            status, completed_at AS completedAt, created_at AS createdAt, updated_at AS updatedAt
     FROM dreams WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .first();
  if (!dream)
    return c.json(
      { success: false, code: "DREAM_NOT_FOUND", message: "Dream not found" },
      404,
    );
  return c.json({ success: true, data: dream });
});

dreamRoutes.patch("/:id", async (c) => {
  const parsed = dreamSchema
    .partial()
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Dream update is invalid",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const columns = {
    title: "title",
    description: "description",
    category: "category",
    priority: "priority",
    dueDate: "due_date",
    status: "status",
  } as const;
  const entries = Object.entries(parsed.data) as Array<
    [keyof typeof columns, string | number | null]
  >;
  const setters = entries.map(([key]) => `${columns[key]} = ?`);
  const result = await c.env.DB.prepare(
    `UPDATE dreams SET ${setters.join(", ")},
       completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
                           WHEN ? IS NOT NULL THEN NULL ELSE completed_at END,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(
      ...entries.map(([, value]) => value),
      parsed.data.status ?? null,
      parsed.data.status ?? null,
      c.req.param("id"),
      pair.conversationId,
    )
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      { success: false, code: "DREAM_NOT_FOUND", message: "Dream not found" },
      404,
    );
  return c.json({ success: true, data: { updated: true } });
});

dreamRoutes.post("/:id/complete", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `UPDATE dreams SET status = 'completed',
       completed_at = COALESCE(completed_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      { success: false, code: "DREAM_NOT_FOUND", message: "Dream not found" },
      404,
    );
  return c.json({ success: true, data: { completed: true } });
});

dreamRoutes.delete("/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `UPDATE dreams SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      { success: false, code: "DREAM_NOT_FOUND", message: "Dream not found" },
      404,
    );
  return c.json({ success: true, data: { deleted: true } });
});
