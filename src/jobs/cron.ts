import type { Env } from "../types/env";
import { enqueuePrivateNotification } from "../lib/notifications";
import {
  getFirebaseMessagingToken,
  sendFirebaseNotification,
} from "../lib/firebase-messaging";

export async function runScheduledTasks(env: Env): Promise<void> {
  await Promise.all([
    processScheduledMessages(env),
    processScheduledLoveNotes(env),
    markMissedCalls(env),
    expireUploadReservations(env),
    cleanExpiredTickets(env),
    deliverFirebaseNotifications(env),
  ]);
}

async function deliverFirebaseNotifications(env: Env): Promise<void> {
  if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) return;
  const due = await env.DB.prepare(
    `SELECT id FROM notification_outbox
     WHERE (status = 'pending' AND available_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        OR (status = 'processing' AND claimed_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 minutes'))
     ORDER BY available_at LIMIT 25`,
  ).all<{ id: string }>();
  let accessToken: string | null = null;
  for (const item of due.results) {
    const job = await env.DB.prepare(
      `UPDATE notification_outbox SET status = 'processing', claimed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
         attempts = attempts + 1
       WHERE id = ? AND (status = 'pending' OR
         (status = 'processing' AND claimed_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 minutes')))
         AND available_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')
       RETURNING id, idempotency_key AS idempotencyKey, user_id AS userId,
                 notification_type AS notificationType, data_json AS dataJson, attempts`,
    )
      .bind(item.id)
      .first<{
        id: string;
        idempotencyKey: string;
        userId: string;
        notificationType: string;
        dataJson: string;
        attempts: number;
      }>();
    if (!job) continue;
    try {
      const preference = await env.DB.prepare(
        `SELECT user_settings.notification_preferences AS preferences,
                user_settings.quiet_hours AS quietHours, users.timezone AS timezone
         FROM users LEFT JOIN user_settings ON user_settings.user_id = users.id
         WHERE users.id = ? AND users.is_active = 1`,
      )
        .bind(job.userId)
        .first<{
          preferences: string | null;
          quietHours: string | null;
          timezone: string;
        }>();
      const prefs = JSON.parse(preference?.preferences ?? "{}") as Record<
        string,
        unknown
      >;
      const preferenceKey =
        job.notificationType === "message"
          ? "messages"
          : job.notificationType === "incoming_call" ||
              job.notificationType === "missed_call"
            ? "calls"
            : job.notificationType === "love_note"
              ? "loveNotes"
              : job.notificationType === "memory"
                ? "memories"
                : "reminders";
      if (prefs[preferenceKey] === false || !preference) {
        await completeNotification(env, job.id);
        continue;
      }
      if (
        prefs.quietHoursEnabled === true &&
        preference.quietHours &&
        isQuietHours(preference.quietHours, preference.timezone)
      ) {
        await env.DB.prepare(
          `UPDATE notification_outbox SET status = 'pending', claimed_at = NULL,
             available_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','+15 minutes')
           WHERE id = ? AND status = 'processing'`,
        )
          .bind(job.id)
          .run();
        continue;
      }
      const notification = await env.DB.prepare(
        `SELECT title, body FROM notifications
         WHERE user_id = ? AND idempotency_key = ? LIMIT 1`,
      )
        .bind(job.userId, job.idempotencyKey)
        .first<{ title: string; body: string }>();
      const devices = await env.DB.prepare(
        `SELECT devices.id, devices.fcm_token AS fcmToken FROM devices
         JOIN sessions ON sessions.device_id = devices.id
         WHERE devices.user_id = ? AND devices.revoked_at IS NULL
           AND devices.fcm_token IS NOT NULL AND sessions.revoked_at IS NULL
           AND sessions.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
         GROUP BY devices.id`,
      )
        .bind(job.userId)
        .all<{ id: string; fcmToken: string }>();
      if (!notification || devices.results.length === 0) {
        await completeNotification(env, job.id);
        continue;
      }
      accessToken ??= await getFirebaseMessagingToken(env);
      if (!accessToken) {
        await env.DB.prepare(
          `UPDATE notification_outbox SET status = 'pending', claimed_at = NULL,
             available_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','+5 minutes'), last_error_code = 'FCM_NOT_CONFIGURED'
           WHERE id = ? AND status = 'processing'`,
        )
          .bind(job.id)
          .run();
        return;
      }
      const rawData = JSON.parse(job.dataJson) as Record<string, unknown>;
      const data = Object.fromEntries(
        Object.entries(rawData).flatMap(([key, value]) =>
          ["string", "number", "boolean"].includes(typeof value)
            ? [[key, String(value)]]
            : [],
        ),
      );
      data.notificationId = job.id;
      data.idempotencyKey = job.idempotencyKey;
      let shouldRetry = false;
      for (const device of devices.results) {
        const result = await sendFirebaseNotification(
          env,
          accessToken,
          device.fcmToken,
          notification.title,
          notification.body,
          data,
        );
        if (result === "retry") shouldRetry = true;
        if (result === "invalid_token")
          await env.DB.prepare(
            "UPDATE devices SET fcm_token = NULL WHERE id = ? AND fcm_token = ?",
          )
            .bind(device.id, device.fcmToken)
            .run();
      }
      if (shouldRetry && job.attempts < 8)
        await env.DB.prepare(
          `UPDATE notification_outbox SET status = 'pending', claimed_at = NULL,
             available_at = strftime('%Y-%m-%dT%H:%M:%fZ','now', ?), last_error_code = 'FCM_DELIVERY_FAILED'
           WHERE id = ? AND status = 'processing'`,
        )
          .bind(`+${Math.min(60, 2 ** job.attempts)} minutes`, job.id)
          .run();
      else if (shouldRetry)
        await env.DB.prepare(
          `UPDATE notification_outbox SET status = 'failed', claimed_at = NULL, last_error_code = 'FCM_RETRIES_EXHAUSTED'
           WHERE id = ? AND status = 'processing'`,
        )
          .bind(job.id)
          .run();
      else await completeNotification(env, job.id);
    } catch {
      if (job.attempts < 8)
        await env.DB.prepare(
          `UPDATE notification_outbox SET status = 'pending', claimed_at = NULL,
             available_at = strftime('%Y-%m-%dT%H:%M:%fZ','now', ?), last_error_code = 'FCM_DELIVERY_FAILED'
           WHERE id = ? AND status = 'processing'`,
        )
          .bind(`+${Math.min(60, 2 ** job.attempts)} minutes`, job.id)
          .run();
      else
        await env.DB.prepare(
          `UPDATE notification_outbox SET status = 'failed', claimed_at = NULL, last_error_code = 'FCM_RETRIES_EXHAUSTED'
           WHERE id = ? AND status = 'processing'`,
        )
          .bind(job.id)
          .run();
    }
  }
}

function isQuietHours(value: string, timezone: string): boolean {
  try {
    const quiet = JSON.parse(value) as { start?: string; end?: string };
    if (!quiet.start || !quiet.end) return false;
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date());
    const localMinutes =
      Number(parts.find((part) => part.type === "hour")?.value ?? 0) * 60 +
      Number(parts.find((part) => part.type === "minute")?.value ?? 0);
    const toMinutes = (time: string) => {
      const [hour, minute] = time.split(":").map(Number);
      return hour * 60 + minute;
    };
    const start = toMinutes(quiet.start);
    const end = toMinutes(quiet.end);
    return start <= end
      ? localMinutes >= start && localMinutes < end
      : localMinutes >= start || localMinutes < end;
  } catch {
    return false;
  }
}

async function completeNotification(env: Env, id: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE notification_outbox SET status = 'sent', claimed_at = NULL, last_error_code = NULL
     WHERE id = ? AND status = 'processing'`,
  )
    .bind(id)
    .run();
}

async function processScheduledMessages(env: Env): Promise<void> {
  const due = await env.DB.prepare(
    `SELECT id FROM scheduled_messages
     WHERE scheduled_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')
       AND (status = 'pending' OR (status = 'processing' AND claimed_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 minutes')))
     ORDER BY scheduled_at LIMIT 50`,
  ).all<{ id: string }>();
  for (const item of due.results) {
    const job = await env.DB.prepare(
      `UPDATE scheduled_messages SET status = 'processing', claimed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
         attempts = attempts + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ? AND scheduled_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')
         AND (status = 'pending' OR (status = 'processing' AND claimed_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 minutes')))
       RETURNING id, conversation_id AS conversationId, sender_id AS senderId,
                 client_id AS clientId, encrypted_payload AS encryptedPayload, attempts`,
    )
      .bind(item.id)
      .first<{
        id: string;
        conversationId: string;
        senderId: string;
        clientId: string;
        encryptedPayload: string;
        attempts: number;
      }>();
    if (!job) continue;
    try {
      const existing = await env.DB.prepare(
        "SELECT id FROM messages WHERE sender_id = ? AND client_id = ? LIMIT 1",
      )
        .bind(job.senderId, job.clientId)
        .first<{ id: string }>();
      let messageId = existing?.id;
      if (!messageId) {
        const allocation = await env.DB.prepare(
          `UPDATE conversations SET next_sequence = next_sequence + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ? RETURNING next_sequence - 1 AS sequence`,
        )
          .bind(job.conversationId)
          .first<{ sequence: number }>();
        if (!allocation) throw new Error("CONVERSATION_UNAVAILABLE");
        messageId = crypto.randomUUID();
        await env.DB.prepare(
          `INSERT INTO messages
             (id, conversation_id, sender_id, client_id, message_type, body, sequence)
           VALUES (?, ?, ?, ?, 'encrypted_payload', ?, ?)`,
        )
          .bind(
            messageId,
            job.conversationId,
            job.senderId,
            job.clientId,
            job.encryptedPayload,
            allocation.sequence,
          )
          .run();
      }
      await env.DB.prepare(
        `UPDATE scheduled_messages SET status = 'sent', sent_message_id = ?, claimed_at = NULL,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'processing'`,
      )
        .bind(messageId, job.id)
        .run();
      const partner = await env.DB.prepare(
        `SELECT user_id AS userId FROM conversation_members
         WHERE conversation_id = ? AND user_id <> ? LIMIT 1`,
      )
        .bind(job.conversationId, job.senderId)
        .first<{ userId: string }>();
      if (partner)
        await enqueuePrivateNotification(
          env,
          partner.userId,
          `message:${messageId}`,
          "message",
          { messageId },
        );
    } catch {
      await env.DB.prepare(
        `UPDATE scheduled_messages SET status = CASE WHEN attempts >= 10 THEN 'failed' ELSE 'pending' END,
           claimed_at = NULL, last_error_code = 'DELIVERY_FAILED',
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'processing'`,
      )
        .bind(job.id)
        .run();
    }
  }
}

async function processScheduledLoveNotes(env: Env): Promise<void> {
  const due = await env.DB.prepare(
    `SELECT id, recipient_id AS recipientId FROM love_notes
     WHERE scheduled_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now') AND delivered_at IS NULL AND deleted_at IS NULL
     ORDER BY scheduled_at LIMIT 50`,
  ).all<{ id: string; recipientId: string }>();
  for (const note of due.results) {
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE love_notes SET delivered_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND delivered_at IS NULL AND deleted_at IS NULL`,
      ).bind(note.id),
    ]);
    const delivered = await env.DB.prepare(
      "SELECT recipient_id AS recipientId FROM love_notes WHERE id = ? AND delivered_at IS NOT NULL AND deleted_at IS NULL",
    )
      .bind(note.id)
      .first<{ recipientId: string }>();
    if (delivered)
      await enqueuePrivateNotification(
        env,
        delivered.recipientId,
        `love-note:${note.id}`,
        "love_note",
        { loveNoteId: note.id },
      );
  }
}

async function markMissedCalls(env: Env): Promise<void> {
  const calls = await env.DB.prepare(
    `SELECT id, caller_id AS callerId FROM calls
     WHERE status = 'ringing' AND started_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-60 seconds')
     ORDER BY started_at LIMIT 50`,
  ).all<{ id: string; callerId: string }>();
  for (const call of calls.results) {
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE calls SET status = 'missed', end_reason = 'no_answer', ended_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ? AND status = 'ringing'`,
      ).bind(call.id),
    ]);
    const missed = await env.DB.prepare(
      "SELECT id FROM calls WHERE id = ? AND status = 'missed' AND end_reason = 'no_answer'",
    )
      .bind(call.id)
      .first();
    if (missed)
      await enqueuePrivateNotification(
        env,
        call.callerId,
        `call:${call.id}:missed`,
        "missed_call",
        { callId: call.id },
      );
  }
}

async function expireUploadReservations(env: Env): Promise<void> {
  const expired = await env.DB.prepare(
    `SELECT attachments.id, attachments.object_key AS objectKey
     FROM attachments JOIN upload_reservations ON upload_reservations.attachment_id = attachments.id
     WHERE attachments.status = 'pending' AND upload_reservations.status = 'pending'
       AND upload_reservations.expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')
     ORDER BY upload_reservations.expires_at LIMIT 100`,
  ).all<{ id: string; objectKey: string }>();
  for (const item of expired.results) {
    if (
      env.MEDIA &&
      (env.APP_ENV !== "production" || env.MEDIA_ENABLED === "true")
    )
      await env.MEDIA.delete(item.objectKey).catch(() => undefined);
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE attachments SET status = 'expired' WHERE id = ? AND status = 'pending'",
      ).bind(item.id),
      env.DB.prepare(
        "UPDATE upload_reservations SET status = 'expired' WHERE attachment_id = ? AND status = 'pending'",
      ).bind(item.id),
    ]);
  }
}

async function cleanExpiredTickets(env: Env): Promise<void> {
  await env.DB.prepare(
    `DELETE FROM websocket_tickets WHERE token_hash IN (
       SELECT token_hash FROM websocket_tickets
       WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes') LIMIT 100
     )`,
  ).run();
}
