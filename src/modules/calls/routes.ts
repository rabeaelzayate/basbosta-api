import { z } from "zod";
import { Hono, type Context } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";
import { enqueuePrivateNotification } from "../../lib/notifications";

const createCallSchema = z
  .object({ type: z.enum(["voice", "video"]) })
  .strict();

export const callRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
callRoutes.use("*", requireFirebaseUser);

callRoutes.get("/ice-config", (c) =>
  c.json({
    success: true,
    data: {
      iceServers: [{ urls: ["stun:stun.cloudflare.com:3478"] }],
      turnEnabled: false,
    },
  }),
);

callRoutes.post("/", async (c) => {
  const parsed = createCallSchema.safeParse(
    await c.req.json().catch(() => null),
  );
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Call type is invalid",
      },
      400,
    );
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const active = await c.env.DB.prepare(
    `SELECT id FROM calls WHERE conversation_id = ?
       AND status IN ('initiated','ringing','accepted','connected') LIMIT 1`,
  )
    .bind(pair.conversationId)
    .first<{ id: string }>();
  if (active)
    return c.json(
      {
        success: false,
        code: "CALL_BUSY",
        message: "A call is already active",
        data: { callId: active.id },
      },
      409,
    );
  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare(
      `INSERT INTO calls (id, conversation_id, caller_id, callee_id, call_type, status)
       VALUES (?, ?, ?, ?, ?, 'ringing')`,
    )
      .bind(
        id,
        pair.conversationId,
        pair.userId,
        pair.partnerId,
        parsed.data.type,
      )
      .run();
  } catch {
    return c.json(
      {
        success: false,
        code: "CALL_BUSY",
        message: "A call is already active",
      },
      409,
    );
  }
  await enqueuePrivateNotification(
    c.env,
    pair.partnerId,
    `call:${id}:incoming`,
    "incoming_call",
    {
      callId: id,
      callType: parsed.data.type,
    },
  );
  return c.json(
    { success: true, data: { id, type: parsed.data.type, status: "ringing" } },
    201,
  );
});

callRoutes.get("/", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const rows = await c.env.DB.prepare(
    `SELECT id, caller_id AS callerId, callee_id AS calleeId, call_type AS type,
            status, started_at AS startedAt, connected_at AS connectedAt, ended_at AS endedAt,
            end_reason AS endReason
     FROM calls WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 100`,
  )
    .bind(pair.conversationId)
    .all();
  return c.json({ success: true, data: rows.results });
});

callRoutes.get("/:id", async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const call = await c.env.DB.prepare(
    `SELECT id, caller_id AS callerId, callee_id AS calleeId, call_type AS type,
            status, started_at AS startedAt, connected_at AS connectedAt, ended_at AS endedAt,
            end_reason AS endReason
     FROM calls WHERE id = ? AND conversation_id = ?`,
  )
    .bind(c.req.param("id"), pair.conversationId)
    .first();
  if (!call)
    return c.json(
      { success: false, code: "CALL_NOT_FOUND", message: "Call not found" },
      404,
    );
  return c.json({ success: true, data: call });
});

callRoutes.post("/:id/accept", async (c) =>
  transitionCall(c, "callee", "ringing", "accepted", "accepted"),
);
callRoutes.post("/:id/connected", async (c) =>
  transitionCall(c, "either", "accepted", "connected", "connected"),
);
callRoutes.post("/:id/reject", async (c) =>
  transitionCall(c, "callee", "ringing", "rejected", "rejected"),
);
callRoutes.post("/:id/cancel", async (c) =>
  transitionCall(c, "caller", "ringing", "cancelled", "cancelled"),
);
callRoutes.post("/:id/end", async (c) =>
  transitionCall(c, "either", "accepted,connected", "ended", "ended"),
);

async function transitionCall(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  actor: "caller" | "callee" | "either",
  expected: string,
  next: string,
  reason: string,
) {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const actorColumn = actor === "caller" ? "caller_id" : "callee_id";
  const actorFilter = actor === "either" ? "" : `AND ${actorColumn} = ?`;
  const statuses = expected.split(",");
  const statusFilter = statuses.map(() => "?").join(",");
  const result = await c.env.DB.prepare(
    `UPDATE calls SET status = ?, end_reason = CASE WHEN ? IN ('accepted','connected') THEN NULL ELSE ? END,
       connected_at = CASE WHEN ? = 'connected' THEN COALESCE(connected_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')) ELSE connected_at END,
       ended_at = CASE WHEN ? IN ('rejected','cancelled','ended') THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE ended_at END
     WHERE id = ? AND conversation_id = ? ${actorFilter} AND status IN (${statusFilter})`,
  )
    .bind(
      next,
      next,
      reason,
      next,
      next,
      c.req.param("id"),
      pair.conversationId,
      ...(actor === "either" ? [] : [pair.userId]),
      ...statuses,
    )
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "CALL_STATE_CONFLICT",
        message: "Call is unavailable or no longer in this state",
      },
      409,
    );
  return c.json({ success: true, data: { status: next } });
}
