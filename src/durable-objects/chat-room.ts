import { DurableObject } from "cloudflare:workers";
import type { Env } from "../types/env";

export class ChatRoom extends DurableObject {
  private sockets = new Set<WebSocket>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response("Expected WebSocket", { status: 426 });
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    this.sockets.add(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(
    socket: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    // Authentication and message validation are intentionally required before enabling client traffic.
    if (typeof message !== "string" || message.length > 16_384) {
      socket.close(1008, "Invalid event");
      return;
    }
    socket.send(JSON.stringify({ type: "error", code: "AUTH_REQUIRED" }));
  }

  webSocketClose(socket: WebSocket, code: number, reason: string): void {
    this.sockets.delete(socket);
    socket.close(code, reason);
  }
}
