import { z } from "zod";
import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";

const createSchema = z
  .object({
    clientId: z.string().uuid(),
    encryptedPayload: z.string().min(1).max(20_000),
    scheduledAt: z.string().datetime({ offset: true }),
  })
  .strict();
const updateSchema = z
  .object({ scheduledAt: z.string().datetime({ offset: true }) })
  .strict();

export const scheduledMessageRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
scheduledMessageRoutes.use("*", requireFirebaseUser);

scheduledMessageRoutes.get("/", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const rows = await c.env.DB.prepare(
    `SELECT id, client_id AS clientId, scheduled_at AS scheduledAt,
            status, attempts, created_at AS createdAt, updated_at AS updatedAt
     FROM scheduled_messages WHERE conversation_id = ? AND sender_id = ?
     ORDER BY scheduled_at DESC LIMIT 100`,
  )
    .bind(pair.conversationId, pair.userId)
    .all();
  return c.json({ success: true, data: rows.results });
});

scheduledMessageRoutes.post("/", async (c) => {
  const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Scheduled message is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const timestamp = Date.parse(parsed.data.scheduledAt);
  if (
    timestamp < Date.now() + 60_000 ||
    timestamp > Date.now() + 90 * 24 * 60 * 60 * 1000
  )
    return c.json(
      {
        success: false,
        code: "SCHEDULE_TIME_INVALID",
        message:
          "Schedule time must be between one minute and 90 days from now",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const existing = await c.env.DB.prepare(
    "SELECT id, scheduled_at AS scheduledAt, status FROM scheduled_messages WHERE sender_id = ? AND client_id = ? LIMIT 1",
  )
    .bind(pair.userId, parsed.data.clientId)
    .first();
  if (existing)
    return c.json({ success: true, data: existing, deduplicated: true });
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO scheduled_messages
       (id, conversation_id, sender_id, client_id, encrypted_payload, scheduled_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      pair.conversationId,
      pair.userId,
      parsed.data.clientId,
      parsed.data.encryptedPayload,
      parsed.data.scheduledAt,
    )
    .run();
  return c.json(
    { success: true, data: { id, scheduledAt: parsed.data.scheduledAt } },
    201,
  );
});

scheduledMessageRoutes.patch("/:id", async (c) => {
  const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Schedule update is invalid",
      },
      400,
    );
  const timestamp = Date.parse(parsed.data.scheduledAt);
  if (
    timestamp < Date.now() + 60_000 ||
    timestamp > Date.now() + 90 * 24 * 60 * 60 * 1000
  )
    return c.json(
      {
        success: false,
        code: "SCHEDULE_TIME_INVALID",
        message:
          "Schedule time must be between one minute and 90 days from now",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `UPDATE scheduled_messages SET scheduled_at = ?, status = 'pending', claimed_at = NULL,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND sender_id = ? AND conversation_id = ? AND status = 'pending'`,
  )
    .bind(
      parsed.data.scheduledAt,
      c.req.param("id"),
      pair.userId,
      pair.conversationId,
    )
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "SCHEDULE_NOT_FOUND",
        message: "Pending scheduled message not found",
      },
      404,
    );
  return c.json({ success: true, data: { updated: true } });
});

scheduledMessageRoutes.delete("/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const result = await c.env.DB.prepare(
    `UPDATE scheduled_messages SET status = 'cancelled',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND sender_id = ? AND conversation_id = ? AND status IN ('pending','failed')`,
  )
    .bind(c.req.param("id"), pair.userId, pair.conversationId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "SCHEDULE_NOT_FOUND",
        message: "Cancellable scheduled message not found",
      },
      404,
    );
  return c.json({ success: true, data: { cancelled: true } });
});
