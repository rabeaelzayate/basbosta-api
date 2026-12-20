import type { Env } from "../types/env";

export async function enqueuePrivateNotification(
  env: Env,
  recipientId: string,
  idempotencyKey: string,
  type: string,
  data: Record<string, unknown>,
): Promise<void> {
  const dataJson = JSON.stringify(data);
  const messageAr =
    type === "message"
      ? "عندك رسالة جديدة."
      : type === "love_note"
        ? "وصلك نوتة حب."
        : type === "incoming_call"
          ? "مكالمة واردة."
          : type === "missed_call"
            ? "عندك مكالمة فائتة."
            : "عندك إشعار جديد.";
  const messageEn =
    type === "message"
      ? "You have a new message."
      : type === "love_note"
        ? "You received a love note."
        : type === "incoming_call"
          ? "Incoming call."
          : type === "missed_call"
            ? "You have a missed call."
            : "You have a new notification.";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO notification_outbox
         (id, idempotency_key, user_id, notification_type, data_json)
       VALUES (?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), idempotencyKey, recipientId, type, dataJson),
    env.DB.prepare(
      `INSERT OR IGNORE INTO notifications
         (id, idempotency_key, user_id, notification_type, title, body, data_json)
       SELECT ?, ?, id, ?, 'Basbosta ❤️',
              CASE WHEN language = 'ar' THEN ? ELSE ? END, ?
       FROM users WHERE id = ? AND is_active = 1`,
    ).bind(
      crypto.randomUUID(),
      idempotencyKey,
      type,
      messageAr,
      messageEn,
      dataJson,
      recipientId,
    ),
  ]);
}
