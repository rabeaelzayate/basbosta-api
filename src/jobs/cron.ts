import type { Env } from "../types/env";
import { enqueuePrivateNotification } from "../lib/notifications";

export async function runScheduledTasks(env: Env): Promise<void> {
  await Promise.all([
    processScheduledMessages(env),
    processScheduledLoveNotes(env),
    markMissedCalls(env),
    expireUploadReservations(env),
    cleanExpiredTickets(env),
  ]);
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
    if (env.APP_ENV !== "production" || env.MEDIA_ENABLED === "true")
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
