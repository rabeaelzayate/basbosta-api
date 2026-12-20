import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import type { AppVariables, Env } from "./types/env";
import { authenticationRoutes } from "./modules/authentication/routes";
import { userRoutes } from "./modules/users/routes";
import { conversationRoutes } from "./modules/conversations/routes";
import { messageRoutes } from "./modules/messages/routes";

export const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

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
    allowHeaders: ["Authorization", "Content-Type", "Idempotency-Key"],
  }),
);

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
