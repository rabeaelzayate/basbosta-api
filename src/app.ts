import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import type { AppVariables, Env } from "./types/env";
import { authenticationRoutes } from "./modules/authentication/routes";
import { userRoutes } from "./modules/users/routes";
import { conversationRoutes } from "./modules/conversations/routes";
import { messageRoutes } from "./modules/messages/routes";
import { relationshipRoutes } from "./modules/relationship/routes";
import { dreamRoutes } from "./modules/dreams/routes";
import { calendarRoutes } from "./modules/calendar/routes";
import { loveNoteRoutes } from "./modules/love-notes/routes";
import { memoryRoutes } from "./modules/memories/routes";
import { encryptionRoutes } from "./modules/encryption/routes";
import { callRoutes } from "./modules/calls/routes";
import { attachmentRoutes } from "./modules/attachments/routes";
import { realtimeRoutes } from "./modules/realtime/routes";
import { scheduledMessageRoutes } from "./modules/scheduled-messages/routes";
import { notificationRoutes } from "./modules/notifications/routes";
import { usageRoutes } from "./modules/usage/routes";

export const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const requestWindows = new Map<string, { startedAt: number; count: number }>();

app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set("requestId", requestId);
  c.header("X-Request-ID", requestId);
  await next();
});
app.use("*", secureHeaders());
app.use(
  "/api/*",
  cors({
    origin: [],
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: [
      "Authorization",
      "Content-Type",
      "Idempotency-Key",
      "X-Basbosta-Session",
    ],
  }),
);
app.use("/api/v1/*", async (c, next) => {
  const key = c.req.header("CF-Connecting-IP") ?? "local";
  const now = Date.now();
  const current = requestWindows.get(key);
  const window =
    !current || now - current.startedAt >= 60_000
      ? { startedAt: now, count: 0 }
      : current;
  window.count += 1;
  requestWindows.set(key, window);
  if (requestWindows.size > 10_000) {
    for (const [address, item] of requestWindows)
      if (now - item.startedAt >= 60_000) requestWindows.delete(address);
  }
  const limit = 120;
  c.header("X-RateLimit-Limit", String(limit));
  c.header("X-RateLimit-Remaining", String(Math.max(0, limit - window.count)));
  if (window.count > limit) {
    c.header("Retry-After", "60");
    return c.json(
      { success: false, code: "RATE_LIMITED", message: "Too many requests" },
      429,
    );
  }
  await next();
});

app.get("/health", (c) => c.json({ success: true, data: { status: "ok" } }));
app.get("/ready", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1").first();
    return c.json({ success: true, data: { status: "ready" } });
  } catch {
    return c.json(
      { success: false, code: "NOT_READY", message: "Database is unavailable" },
      503,
    );
  }
});
app.get("/api/v1", (c) =>
  c.json({ success: true, data: { name: "Basbosta API", version: "v1" } }),
);
app.route("/api/v1/auth", authenticationRoutes);
app.route("/api/v1", userRoutes);
app.route("/api/v1/conversation", conversationRoutes);
app.route("/api/v1/messages", messageRoutes);
app.route("/api/v1/relationship", relationshipRoutes);
app.route("/api/v1/dreams", dreamRoutes);
app.route("/api/v1/calendar", calendarRoutes);
app.route("/api/v1/love-notes", loveNoteRoutes);
app.route("/api/v1/memories", memoryRoutes);
app.route("/api/v1/encryption", encryptionRoutes);
app.route("/api/v1/calls", callRoutes);
app.route("/api/v1/attachments", attachmentRoutes);
app.route("/api/v1/realtime", realtimeRoutes);
app.route("/api/v1/scheduled-messages", scheduledMessageRoutes);
app.route("/api/v1/notifications", notificationRoutes);
app.route("/api/v1/usage", usageRoutes);

app.notFound((c) =>
  c.json(
    {
      success: false,
      code: "NOT_FOUND",
      message: "Route not found",
      requestId: c.get("requestId"),
    },
    404,
  ),
);
app.onError((error, c) => {
  console.error(
    JSON.stringify({
      event: "request_error",
      requestId: c.get("requestId"),
      name: error.name,
    }),
  );
  return c.json(
    {
      success: false,
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred",
      requestId: c.get("requestId"),
    },
    500,
  );
});
