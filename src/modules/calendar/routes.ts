import { z } from "zod";
import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";

const eventSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(3000).nullable().optional(),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }).nullable().optional(),
    timezone: z
      .string()
      .min(1)
      .max(64)
      .default("Africa/Cairo")
      .refine((value) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }),
    recurrenceRule: z.string().max(256).nullable().optional(),
    reminderMinutes: z.number().int().min(0).max(10080).nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      !value.endsAt || Date.parse(value.endsAt) >= Date.parse(value.startsAt),
    "End must be after start",
  );

export const calendarRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
calendarRoutes.use("*", requireFirebaseUser);

calendarRoutes.get("/upcoming", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const limit = Math.min(
    Math.max(Number(c.req.query("limit") ?? 30) || 30, 1),
    100,
  );
  const rows = await c.env.DB.prepare(
    `SELECT id, title, description, starts_at AS startsAt, ends_at AS endsAt,
            timezone, recurrence_rule AS recurrenceRule, reminder_minutes AS reminderMinutes
     FROM calendar_events WHERE conversation_id = ? AND starts_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now')
       AND deleted_at IS NULL ORDER BY starts_at LIMIT ?`,
  )
    .bind(pair.conversationId, limit)
    .all();
  return c.json({ success: true, data: rows.results });
});

calendarRoutes.get("/events", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const from = c.req.query("from");
  const to = c.req.query("to");
  if (
    (from && !z.string().datetime({ offset: true }).safeParse(from).success) ||
    (to && !z.string().datetime({ offset: true }).safeParse(to).success)
  ) {
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Date range is invalid",
      },
      400,
    );
  }
  const rows = await c.env.DB.prepare(
    `SELECT id, title, description, starts_at AS startsAt, ends_at AS endsAt,
            timezone, recurrence_rule AS recurrenceRule, reminder_minutes AS reminderMinutes,
            created_at AS createdAt, updated_at AS updatedAt
     FROM calendar_events WHERE conversation_id = ? AND deleted_at IS NULL
       AND (? IS NULL OR starts_at >= ?) AND (? IS NULL OR starts_at <= ?)
     ORDER BY starts_at LIMIT 200`,
  )
    .bind(
      pair.conversationId,
      from ?? null,
      from ?? null,
      to ?? null,
      to ?? null,
    )
    .all();
  return c.json({ success: true, data: rows.results });
});

calendarRoutes.post("/events", async (c) => {
  const parsed = eventSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Calendar event is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO calendar_events
       (id, conversation_id, created_by, title, description, starts_at, ends_at, timezone, recurrence_rule, reminder_minutes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      pair.conversationId,
      pair.userId,
      parsed.data.title,
      parsed.data.description ?? null,
      parsed.data.startsAt,
      parsed.data.endsAt ?? null,
      parsed.data.timezone,
      parsed.data.recurrenceRule ?? null,
      parsed.data.reminderMinutes ?? null,
    )
    .run();
  return c.json({ success: true, data: { id } }, 201);
});

calendarRoutes.get("/events/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const event = await c.env.DB.prepare(
    `SELECT id, title, description, starts_at AS startsAt, ends_at AS endsAt,
            timezone, recurrence_rule AS recurrenceRule, reminder_minutes AS reminderMinutes
     FROM calendar_events WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .first();
  if (!event)
    return c.json(
      {
        success: false,
        code: "EVENT_NOT_FOUND",
        message: "Calendar event not found",
      },
      404,
    );
  return c.json({ success: true, data: event });
});

calendarRoutes.patch("/events/:id", async (c) => {
  const parsed = eventSchema
    .partial()
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Calendar update is invalid",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const columns = {
    title: "title",
    description: "description",
    startsAt: "starts_at",
    endsAt: "ends_at",
    timezone: "timezone",
    recurrenceRule: "recurrence_rule",
    reminderMinutes: "reminder_minutes",
  } as const;
  const entries = Object.entries(parsed.data) as Array<
    [keyof typeof columns, string | number | null]
  >;
  const setters = entries.map(([key]) => `${columns[key]} = ?`);
  const result = await c.env.DB.prepare(
    `UPDATE calendar_events SET ${setters.join(", ")}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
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
      {
        success: false,
        code: "EVENT_NOT_FOUND",
        message: "Calendar event not found",
      },
      404,
    );
  return c.json({ success: true, data: { updated: true } });
});

calendarRoutes.delete("/events/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `UPDATE calendar_events SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "EVENT_NOT_FOUND",
        message: "Calendar event not found",
      },
      404,
    );
  return c.json({ success: true, data: { deleted: true } });
});
