import { Hono } from "hono";
import type { AppVariables, Env } from "../../types/env";
import { requireFirebaseUser } from "../../middleware/firebase-auth";

export const authenticationRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();

authenticationRoutes.use("/me", requireFirebaseUser);
authenticationRoutes.get("/me", async (c) => {
  const user = await c.env.DB.prepare(
    `SELECT id, username, display_name, nickname, biography, birthday, language, timezone
     FROM users WHERE firebase_uid = ? AND is_active = 1 LIMIT 1`,
  )
    .bind(c.get("uid"))
    .first();
  if (!user)
    return c.json(
      {
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Application account is unavailable",
      },
      403,
    );
  return c.json({ success: true, data: user });
});
