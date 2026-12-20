import { z } from "zod";
import { Hono } from "hono";
import { requireFirebaseUser } from "../../middleware/firebase-auth";
import type { AppVariables, Env } from "../../types/env";

const profilePatch = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    nickname: z.string().trim().max(80).nullable().optional(),
    biography: z.string().trim().max(500).nullable().optional(),
    birthday: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((value) => {
        const date = new Date(`${value}T00:00:00.000Z`);
        return (
          !Number.isNaN(date.valueOf()) &&
          date.toISOString().slice(0, 10) === value
        );
      }, "Birthday must be a real calendar date")
      .nullable()
      .optional(),
    language: z.enum(["ar", "en"]).optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, "Timezone must be a valid IANA timezone")
      .optional(),
  })
  .strict()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field must be provided",
  );

const settingsPatch = z
  .object({
    notificationPreferences: z
      .object({
        messages: z.boolean().optional(),
        calls: z.boolean().optional(),
        loveNotes: z.boolean().optional(),
        memories: z.boolean().optional(),
        reminders: z.boolean().optional(),
        quietHoursEnabled: z.boolean().optional(),
      })
      .strict()
      .optional(),
    privacyPreferences: z
      .object({
        showOnlineStatus: z.boolean().optional(),
        showLastSeen: z.boolean().optional(),
        shareBirthday: z.boolean().optional(),
      })
      .strict()
      .optional(),
    quietHours: z
      .object({
        start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const profileColumns = {
  displayName: "display_name",
  nickname: "nickname",
  biography: "biography",
  birthday: "birthday",
  language: "language",
  timezone: "timezone",
} as const;

export const userRoutes = new Hono<{
  Bindings: Env;
  Variables: AppVariables;
}>();
userRoutes.use("*", requireFirebaseUser);

userRoutes.get("/profile", async (c) => {
  const profile = await c.env.DB.prepare(
    `SELECT id, username, display_name AS displayName, nickname, avatar_attachment_id AS avatarAttachmentId,
            biography, birthday, language, timezone, created_at AS createdAt, updated_at AS updatedAt
     FROM users WHERE firebase_uid = ? AND is_active = 1 LIMIT 1`,
  )
    .bind(c.get("uid"))
    .first();
  if (!profile)
    return c.json(
      {
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Application account is unavailable",
      },
      403,
    );
  return c.json({ success: true, data: profile });
});

userRoutes.get("/partner/profile", async (c) => {
  const partner = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.display_name AS displayName, u.nickname,
            u.avatar_attachment_id AS avatarAttachmentId, u.biography, u.birthday, u.language, u.timezone
     FROM users me
     JOIN conversation_members mine ON mine.user_id = me.id
     JOIN conversation_members theirs ON theirs.conversation_id = mine.conversation_id AND theirs.user_id <> me.id
     JOIN users u ON u.id = theirs.user_id AND u.is_active = 1
     WHERE me.firebase_uid = ? AND me.is_active = 1
     LIMIT 1`,
  )
    .bind(c.get("uid"))
    .first();
  if (!partner)
    return c.json(
      {
        success: false,
        code: "PARTNER_UNAVAILABLE",
        message: "Partner profile is unavailable",
      },
      404,
    );
  return c.json({ success: true, data: partner });
});

userRoutes.patch("/profile", async (c) => {
  const parsed = profilePatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Profile update is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  }
  const values = Object.entries(parsed.data) as Array<
    [keyof typeof profileColumns, string | null]
  >;
  const setters = values.map(([field]) => `${profileColumns[field]} = ?`);
  const result = await c.env.DB.prepare(
    `UPDATE users SET ${setters.join(", ")}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE firebase_uid = ? AND is_active = 1`,
  )
    .bind(...values.map(([, value]) => value), c.get("uid"))
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Application account is unavailable",
      },
      403,
    );
  return c.json({
    success: true,
    message: "Profile updated",
    data: { updated: true },
  });
});

userRoutes.post("/profile/avatar", async (c) => {
  const parsed = z
    .object({ attachmentId: z.string().uuid() })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Avatar attachment is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const result = await c.env.DB.prepare(
    `UPDATE users SET avatar_attachment_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE firebase_uid = ? AND is_active = 1 AND EXISTS (
       SELECT 1 FROM attachments WHERE id = ? AND owner_id = users.id
         AND category = 'avatars' AND status = 'complete'
     )`,
  )
    .bind(parsed.data.attachmentId, c.get("uid"), parsed.data.attachmentId)
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "AVATAR_ATTACHMENT_UNAVAILABLE",
        message: "A completed avatar upload owned by this account is required",
      },
      404,
    );
  return c.json({
    success: true,
    data: { avatarAttachmentId: parsed.data.attachmentId },
  });
});

userRoutes.delete("/profile/avatar", async (c) => {
  const result = await c.env.DB.prepare(
    `UPDATE users SET avatar_attachment_id = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE firebase_uid = ? AND is_active = 1`,
  )
    .bind(c.get("uid"))
    .run();
  if (result.meta.changes !== 1)
    return c.json(
      {
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Application account is unavailable",
      },
      403,
    );
  return c.json({ success: true, data: { avatarRemoved: true } });
});

userRoutes.get("/settings", async (c) => {
  const user = await c.env.DB.prepare(
    `SELECT user_settings.notification_preferences AS notificationPreferences,
            user_settings.privacy_preferences AS privacyPreferences,
            user_settings.quiet_hours AS quietHours
     FROM users LEFT JOIN user_settings ON user_settings.user_id = users.id
     WHERE users.firebase_uid = ? AND users.is_active = 1 LIMIT 1`,
  )
    .bind(c.get("uid"))
    .first<{
      notificationPreferences: string | null;
      privacyPreferences: string | null;
      quietHours: string | null;
    }>();
  if (!user)
    return c.json(
      {
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Application account is unavailable",
      },
      403,
    );
  return c.json({
    success: true,
    data: {
      notificationPreferences: JSON.parse(user.notificationPreferences ?? "{}"),
      privacyPreferences: JSON.parse(user.privacyPreferences ?? "{}"),
      quietHours: user.quietHours ? JSON.parse(user.quietHours) : null,
    },
  });
});

userRoutes.patch("/settings", async (c) => {
  const parsed = settingsPatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(
      {
        success: false,
        code: "VALIDATION_ERROR",
        message: "Settings update is invalid",
        errors: parsed.error.flatten(),
      },
      400,
    );
  const user = await c.env.DB.prepare(
    "SELECT id FROM users WHERE firebase_uid = ? AND is_active = 1 LIMIT 1",
  )
    .bind(c.get("uid"))
    .first<{ id: string }>();
  if (!user)
    return c.json(
      {
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Application account is unavailable",
      },
      403,
    );
  const existing = await c.env.DB.prepare(
    "SELECT notification_preferences, privacy_preferences, quiet_hours FROM user_settings WHERE user_id = ?",
  )
    .bind(user.id)
    .first<{
      notification_preferences: string;
      privacy_preferences: string;
      quiet_hours: string | null;
    }>();
  const notificationPreferences = {
    ...JSON.parse(existing?.notification_preferences ?? "{}"),
    ...parsed.data.notificationPreferences,
  };
  const privacyPreferences = {
    ...JSON.parse(existing?.privacy_preferences ?? "{}"),
    ...parsed.data.privacyPreferences,
  };
  const quietHours = Object.hasOwn(parsed.data, "quietHours")
    ? parsed.data.quietHours
    : existing?.quiet_hours
      ? JSON.parse(existing.quiet_hours)
      : null;
  await c.env.DB.prepare(
    `INSERT INTO user_settings (user_id, notification_preferences, privacy_preferences, quiet_hours)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET notification_preferences = excluded.notification_preferences,
       privacy_preferences = excluded.privacy_preferences, quiet_hours = excluded.quiet_hours,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
  )
    .bind(
      user.id,
      JSON.stringify(notificationPreferences),
      JSON.stringify(privacyPreferences),
      quietHours === null ? null : JSON.stringify(quietHours),
    )
    .run();
  return c.json({ success: true, data: { updated: true } });
});
