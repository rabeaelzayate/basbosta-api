import { z } from "zod";
import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import type { AppVariables, Env } from "../../types/env";

export const notificationRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
notificationRoutes.use("*", requireFirebaseUser);

notificationRoutes.get("/", async (c) => {
  const limit = z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(50)
    .safeParse(c.req.query("limit"));
  if (!limit.success)
    return c.json(
      { success: false, code: "VALIDATION_ERROR", message: "Limit is invalid" },
      400,
    );
  const cursor = c.req.query("cursor") ?? null;
  if (
    cursor &&
    !z.string().datetime({ offset: true }).safeParse(cursor).success
  )
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Cursor is invalid",
      },
      400,
    );
  const rows = await c.env.DB.prepare(
    `SELECT id, notification_type AS type, title, body, data_json AS data,
            read_at AS readAt, created_at AS createdAt
     FROM notifications WHERE user_id = (SELECT id FROM users WHERE firebase_uid = ? AND is_active = 1)
       AND (? IS NULL OR created_at < ?)
     ORDER BY created_at DESC LIMIT ?`,
  )
    .bind(c.get("uid"), cursor, cursor, limit.data + 1)
    .all<{
      id: string;
      type: string;
      title: string;
      body: string;
      data: string;
      readAt: string | null;
      createdAt: string;
    }>();
  const hasMore = rows.results.length > limit.data;
  const data = (hasMore ? rows.results.slice(0, limit.data) : rows.results).map(
    (item) => ({
      ...item,
      data: JSON.parse(item.data),
    }),
  );
  return c.json({
    success: true,
    data,
    pagination: {
      hasMore,
      nextCursor: hasMore ? (data.at(-1)?.createdAt ?? null) : null,
    },
  });
});

notificationRoutes.patch("/:id/read", async (c) => {
  const result = await c.env.DB.prepare(
    `UPDATE notifications SET read_at = COALESCE(read_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     WHERE id = ? AND user_id = (SELECT id FROM users WHERE firebase_uid = ? AND is_active = 1)`,
  )
    .bind(c.req.param("id"), c.get("uid"))
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "NOTIFICATION_NOT_FOUND",
        message: "Notification not found",
      },
      404,
    );
  return c.json({ success: true, data: { read: true } });
});

notificationRoutes.post("/read-all", async (c) => {
  const result = await c.env.DB.prepare(
    `UPDATE notifications SET read_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE user_id = (SELECT id FROM users WHERE firebase_uid = ? AND is_active = 1) AND read_at IS NULL`,
  )
    .bind(c.get("uid"))
    .run();
  return c.json({ success: true, data: { read: result.meta.changes } });
});
