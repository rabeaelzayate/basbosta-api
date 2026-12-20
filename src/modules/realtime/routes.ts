import { Hono } from "hono";
import { requireFirebaseUser, sha256 } from "../../middleware/firebase-auth";
import {
  getPairContext,
  unavailableConversation,
} from "../../lib/pair-context";
import type { AppVariables, Env } from "../../types/env";

export const realtimeRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();

realtimeRoutes.post("/ticket", requireFirebaseUser, async (c) => {
  const pair = await getPairContext(c.env.DB, c.get("uid"));
  if (!pair) return unavailableConversation(c);
  const session = await c.env.DB.prepare(
    `SELECT sessions.device_id AS deviceId FROM sessions
     JOIN devices ON devices.id = sessions.device_id
     WHERE sessions.id = ? AND sessions.user_id = ? AND sessions.revoked_at IS NULL
       AND sessions.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
       AND devices.revoked_at IS NULL LIMIT 1`,
  )
    .bind(c.get("sessionId"), pair.userId)
    .first<{ deviceId: string }>();
  if (!session)
    return c.json(
      {
        success: false,
        code: "SESSION_INVALID",
        message: "Application session is invalid or expired",
      },
      401,
    );
  const ticket = createTicket();
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  await c.env.DB.prepare(
    `INSERT INTO websocket_tickets (token_hash, user_id, conversation_id, device_id, session_id, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      await sha256(ticket),
      pair.userId,
      pair.conversationId,
      session.deviceId,
      c.get("sessionId"),
      expiresAt,
    )
    .run();
  return c.json(
    { success: true, data: { ticket, expiresAt, oneTime: true } },
    201,
  );
});

realtimeRoutes.get("/", async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket")
    return c.json(
      {
        success: false,
        code: "WEBSOCKET_REQUIRED",
        message: "A WebSocket upgrade is required",
      },
      426,
    );
  const ticket = c.req.query("ticket");
  if (!ticket || ticket.length > 128)
    return c.json(
      {
        success: false,
        code: "WEBSOCKET_TICKET_REQUIRED",
        message: "A WebSocket ticket is required",
      },
      401,
    );
  const claimed = await c.env.DB.prepare(
    `UPDATE websocket_tickets SET claimed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE token_hash = ? AND claimed_at IS NULL
       AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
       AND EXISTS (SELECT 1 FROM sessions s JOIN devices d ON d.id = s.device_id
                   JOIN users u ON u.id = s.user_id
                   WHERE s.id = websocket_tickets.session_id AND s.user_id = websocket_tickets.user_id
                     AND s.revoked_at IS NULL AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
                     AND d.revoked_at IS NULL AND u.is_active = 1)
     RETURNING user_id AS userId, conversation_id AS conversationId,
               device_id AS deviceId, session_id AS sessionId`,
  )
    .bind(await sha256(ticket))
    .first<{
      userId: string;
      conversationId: string;
      deviceId: string;
      sessionId: string;
    }>();
  if (!claimed)
    return c.json(
      {
        success: false,
        code: "WEBSOCKET_TICKET_INVALID",
        message: "WebSocket ticket is invalid, expired, or already used",
      },
      401,
    );

  const id = c.env.CHAT_ROOM.idFromName(claimed.conversationId);
  const stub = c.env.CHAT_ROOM.get(id);
  const headers = new Headers(c.req.raw.headers);
  headers.set("X-Basbosta-User", claimed.userId);
  headers.set("X-Basbosta-Device", claimed.deviceId);
  headers.set("X-Basbosta-Session-Id", claimed.sessionId);
  headers.set("X-Basbosta-Conversation", claimed.conversationId);
  const response = await stub.fetch(
    new Request("https://chat-room/connect", { headers }),
  );
  if (response.status !== 101)
    return c.json(
      {
        success: false,
        code: "WEBSOCKET_UNAVAILABLE",
        message: "Realtime connection could not be opened",
      },
      503,
    );
  return response;
});

function createTicket(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
