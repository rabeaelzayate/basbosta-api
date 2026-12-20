import { z } from "zod";
import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(parsed.valueOf()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  });
const timezone = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  });

const relationshipPatch = z
  .object({
    relationshipStartDate: date.nullable().optional(),
    engagementDate: date.nullable().optional(),
    weddingDate: date.nullable().optional(),
    timezone: timezone.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const milestoneSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).nullable().optional(),
    eventDate: date,
    recurring: z.boolean().default(false),
  })
  .strict();

export const relationshipRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
relationshipRoutes.use("*", requireFirebaseUser);

relationshipRoutes.get("/", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const relationship = await c.env.DB.prepare(
    `SELECT relationship_start_date AS relationshipStartDate,
            engagement_date AS engagementDate, wedding_date AS weddingDate,
            timezone, updated_at AS updatedAt
     FROM relationships WHERE conversation_id = ? LIMIT 1`,
  )
    .bind(pair.conversationId)
    .first<{
      relationshipStartDate: string | null;
      engagementDate: string | null;
      weddingDate: string | null;
      timezone: string;
      updatedAt: string;
    }>();
  const daysTogether = relationship?.relationshipStartDate
    ? Math.max(
        0,
        Math.floor(
          (Date.now() -
            Date.parse(`${relationship.relationshipStartDate}T00:00:00Z`)) /
            86_400_000,
        ),
      )
    : null;
  return c.json({
    success: true,
    data: { ...relationship, daysTogether },
  });
});

relationshipRoutes.patch("/", async (c) => {
  const parsed = relationshipPatch.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Relationship dates are invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const values = parsed.data;
  await c.env.DB.prepare(
    `INSERT INTO relationships
       (id, conversation_id, relationship_start_date, engagement_date, wedding_date, timezone, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(conversation_id) DO UPDATE SET
       relationship_start_date = CASE WHEN ? = 1 THEN excluded.relationship_start_date ELSE relationships.relationship_start_date END,
       engagement_date = CASE WHEN ? = 1 THEN excluded.engagement_date ELSE relationships.engagement_date END,
       wedding_date = CASE WHEN ? = 1 THEN excluded.wedding_date ELSE relationships.wedding_date END,
       timezone = CASE WHEN ? = 1 THEN excluded.timezone ELSE relationships.timezone END,
       updated_by = excluded.updated_by,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
  )
    .bind(
      crypto.randomUUID(),
      pair.conversationId,
      values.relationshipStartDate ?? null,
      values.engagementDate ?? null,
      values.weddingDate ?? null,
      values.timezone ?? "Africa/Cairo",
      pair.userId,
      Number(Object.hasOwn(values, "relationshipStartDate")),
      Number(Object.hasOwn(values, "engagementDate")),
      Number(Object.hasOwn(values, "weddingDate")),
      Number(Object.hasOwn(values, "timezone")),
    )
    .run();
  return c.json({ success: true, data: { updated: true } });
});

relationshipRoutes.get("/statistics", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS milestoneCount,
            SUM(CASE WHEN event_date >= date('now') THEN 1 ELSE 0 END) AS upcomingMilestones
     FROM relationship_milestones WHERE conversation_id = ?`,
  )
    .bind(pair.conversationId)
    .first();
  return c.json({ success: true, data: row });
});

relationshipRoutes.get("/countdowns", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const rows = await c.env.DB.prepare(
    `SELECT id, title, event_date AS eventDate,
            CAST(julianday(event_date) - julianday(date('now')) AS INTEGER) AS daysRemaining
     FROM relationship_milestones WHERE conversation_id = ? AND event_date >= date('now')
     ORDER BY event_date LIMIT 100`,
  )
    .bind(pair.conversationId)
    .all();
  return c.json({ success: true, data: rows.results });
});

relationshipRoutes.get("/milestones", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const rows = await c.env.DB.prepare(
    `SELECT id, title, description, event_date AS eventDate,
            is_recurring AS recurring, created_at AS createdAt
     FROM relationship_milestones WHERE conversation_id = ? ORDER BY event_date DESC LIMIT 200`,
  )
    .bind(pair.conversationId)
    .all();
  return c.json({ success: true, data: rows.results });
});

relationshipRoutes.post("/milestones", async (c) => {
  const parsed = milestoneSchema.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Milestone is invalid",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO relationship_milestones
       (id, conversation_id, created_by, title, description, event_date, is_recurring)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      pair.conversationId,
      pair.userId,
      parsed.data.title,
      parsed.data.description ?? null,
      parsed.data.eventDate,
      Number(parsed.data.recurring),
    )
    .run();
  return c.json({ success: true, data: { id } }, 201);
});

relationshipRoutes.patch("/milestones/:id", async (c) => {
  const parsed = milestoneSchema
    .partial()
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Milestone update is invalid",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const columns = {
    title: "title",
    description: "description",
    eventDate: "event_date",
    recurring: "is_recurring",
  } as const;
  const entries = Object.entries(parsed.data) as Array<
    [keyof typeof columns, unknown]
  >;
  const setters = entries.map(([key]) => `${columns[key]} = ?`);
  const result = await c.env.DB.prepare(
    `UPDATE relationship_milestones SET ${setters.join(", ")},
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ?`,
  )
    .bind(
      ...entries.map(([key, value]) =>
        key === "recurring" ? Number(value) : value,
      ),
      c.req.param("id"),
      pair.conversationId,
    )
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "MILESTONE_NOT_FOUND",
        message: "Milestone not found",
      },
      404,
    );
  return c.json({ success: true, data: { updated: true } });
});

relationshipRoutes.delete("/milestones/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    "DELETE FROM relationship_milestones WHERE id = ? AND conversation_id = ?",
  )
    .bind(c.req.param("id"), pair.conversationId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "MILESTONE_NOT_FOUND",
        message: "Milestone not found",
      },
      404,
    );
  return c.json({ success: true, data: { deleted: true } });
});
