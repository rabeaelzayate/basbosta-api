import { DurableObject } from "cloudflare:workers";
import { z } from "zod";
import type { Env } from "../types/env";

type SocketIdentity = {
  userId: string;
  deviceId: string;
  sessionId: string;
  conversationId: string;
  lastTypingAt?: number;
};

const socketEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("heartbeat") }).strict(),
  z.object({ type: z.literal("typing") }).strict(),
  z.object({ type: z.literal("stop_typing") }).strict(),
  z
    .object({
      type: z.literal("call.signal"),
      callId: z.string().uuid(),
      signal: z.record(z.string(), z.unknown()),
    })
    .strict(),
]);

const publishSchema = z
  .object({
    type: z.enum([
      "message.created",
      "message.updated",
      "message.deleted",
      "message.read",
      "message.delivered",
      "message.reaction.added",
      "message.reaction.removed",
    ]),
    data: z.record(z.string(), z.unknown()),
  })
  .strict();

export class ChatRoom extends DurableObject {
  private readonly bindings: Env;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.bindings = env;
  }

  async fetch(request: Request): Promise<Response> {
    if (
      request.method === "POST" &&
      new URL(request.url).pathname === "/internal/publish"
    ) {
      const event = publishSchema.safeParse(
        await request.json().catch(() => null),
      );
      if (!event.success) return new Response("Invalid event", { status: 400 });
      await this.broadcast({ ...event.data, at: new Date().toISOString() });
      return new Response(null, { status: 204 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("Expected WebSocket", { status: 426 });
    const identity = identityFromHeaders(request.headers);
    if (!identity)
      return new Response("Authenticated connection required", { status: 401 });

    const wasOnline = this.socketsForUser(identity.userId).length > 0;
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [identity.userId, identity.deviceId]);
    server.serializeAttachment(identity);
    if (!wasOnline)
      this.broadcastToOthers(identity.userId, {
        type: "user.online",
        userId: identity.userId,
      });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(
    socket: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    const identity = identityFromAttachment(socket.deserializeAttachment());
    if (!identity || typeof message !== "string" || message.length > 16_384) {
      socket.close(1008, "Invalid event");
      return;
    }
    let input: unknown;
    try {
      input = JSON.parse(message);
    } catch {
      socket.close(1008, "Invalid JSON");
      return;
    }
    const event = socketEventSchema.safeParse(input);
    if (!event.success) {
      socket.close(1008, "Unsupported event");
      return;
    }
    if (!(await this.isActive(identity))) {
      socket.close(1008, "Session revoked");
      return;
    }
    if (event.data.type === "heartbeat") {
      socket.send(
        JSON.stringify({ type: "heartbeat.ack", at: new Date().toISOString() }),
      );
      return;
    }
    if (event.data.type === "typing") {
      const now = Date.now();
      if (identity.lastTypingAt && now - identity.lastTypingAt < 1_500) return;
      identity.lastTypingAt = now;
      socket.serializeAttachment(identity);
      await this.broadcastToOthers(identity.userId, {
        type: "user.typing",
        userId: identity.userId,
      });
      return;
    }
    if (event.data.type === "stop_typing") {
      await this.broadcastToOthers(identity.userId, {
        type: "user.stop_typing",
        userId: identity.userId,
      });
      return;
    }
    if (JSON.stringify(event.data.signal).length > 8_192) {
      socket.close(1008, "Call signal too large");
      return;
    }
    const call = await this.bindings.DB.prepare(
      `SELECT id FROM calls WHERE id = ? AND conversation_id = ?
         AND (caller_id = ? OR callee_id = ?)
         AND status IN ('ringing','accepted','connected') LIMIT 1`,
    )
      .bind(
        event.data.callId,
        identity.conversationId,
        identity.userId,
        identity.userId,
      )
      .first();
    if (!call) {
      socket.send(JSON.stringify({ type: "error", code: "CALL_NOT_FOUND" }));
      return;
    }
    await this.broadcastToOthers(identity.userId, {
      type: "call.signal",
      callId: event.data.callId,
      signal: event.data.signal,
      fromUserId: identity.userId,
    });
  }

  async webSocketClose(
    socket: WebSocket,
    code: number,
    reason: string,
  ): Promise<void> {
    const identity = identityFromAttachment(socket.deserializeAttachment());
    socket.close(code, reason);
    if (
      identity &&
      this.socketsForUser(identity.userId).filter((item) => item !== socket)
        .length === 0
    )
      await this.broadcastToOthers(identity.userId, {
        type: "user.offline",
        userId: identity.userId,
      });
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    const identity = identityFromAttachment(socket.deserializeAttachment());
    socket.close(1011, "Connection error");
    if (
      identity &&
      this.socketsForUser(identity.userId).filter((item) => item !== socket)
        .length === 0
    )
      await this.broadcastToOthers(identity.userId, {
        type: "user.offline",
        userId: identity.userId,
      });
  }

  private socketsForUser(userId: string): WebSocket[] {
    return this.ctx
      .getWebSockets()
      .filter(
        (socket) =>
          identityFromAttachment(socket.deserializeAttachment())?.userId ===
          userId,
      );
  }

  private async isActive(identity: SocketIdentity): Promise<boolean> {
    const active = await this.bindings.DB.prepare(
      `SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id
       JOIN devices d ON d.id = s.device_id
       WHERE s.id = ? AND s.user_id = ? AND s.device_id = ? AND s.revoked_at IS NULL
         AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
         AND u.is_active = 1 AND d.revoked_at IS NULL LIMIT 1`,
    )
      .bind(identity.sessionId, identity.userId, identity.deviceId)
      .first();
    return Boolean(active);
  }

  private async broadcastToOthers(
    userId: string,
    event: Record<string, unknown>,
  ): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) {
      const identity = identityFromAttachment(socket.deserializeAttachment());
      if (!identity) {
        socket.close(1008, "Invalid session");
      } else if (!(await this.isActive(identity))) {
        socket.close(1008, "Session revoked");
      } else if (identity.userId !== userId) {
        try {
          socket.send(JSON.stringify(event));
        } catch {
          socket.close(1011, "Delivery failed");
        }
      }
    }
  }

  private async broadcast(event: Record<string, unknown>): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) {
      const identity = identityFromAttachment(socket.deserializeAttachment());
      if (!identity) {
        socket.close(1008, "Invalid session");
      } else if (!(await this.isActive(identity))) {
        socket.close(1008, "Session revoked");
      } else {
        try {
          socket.send(JSON.stringify(event));
        } catch {
          socket.close(1011, "Delivery failed");
        }
      }
    }
  }
}

function identityFromAttachment(value: unknown): SocketIdentity | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.userId !== "string" ||
    typeof candidate.deviceId !== "string" ||
    typeof candidate.sessionId !== "string" ||
    typeof candidate.conversationId !== "string"
  )
    return null;
  return {
    userId: candidate.userId,
    deviceId: candidate.deviceId,
    sessionId: candidate.sessionId,
    conversationId: candidate.conversationId,
    ...(typeof candidate.lastTypingAt === "number"
      ? { lastTypingAt: candidate.lastTypingAt }
      : {}),
  };
}

function identityFromHeaders(headers: Headers): SocketIdentity | null {
  const userId = headers.get("X-Basbosta-User");
  const deviceId = headers.get("X-Basbosta-Device");
  const sessionId = headers.get("X-Basbosta-Session-Id");
  const conversationId = headers.get("X-Basbosta-Conversation");
  return userId && deviceId && sessionId && conversationId
    ? { userId, deviceId, sessionId, conversationId }
    : null;
}
