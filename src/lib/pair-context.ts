import type { D1Database } from "@cloudflare/workers-types";

export type PairContext = {
  userId: string;
  conversationId: string;
  partnerId: string;
};

export async function getPairContext(
  db: D1Database,
  firebaseUid: string,
): Promise<PairContext | null> {
  return db
    .prepare(
      `SELECT me.id AS userId, mine.conversation_id AS conversationId,
              partner.id AS partnerId
       FROM users me
       JOIN conversation_members mine ON mine.user_id = me.id
       JOIN conversation_members theirs ON theirs.conversation_id = mine.conversation_id
         AND theirs.user_id <> me.id
       JOIN users partner ON partner.id = theirs.user_id AND partner.is_active = 1
       WHERE me.firebase_uid = ? AND me.is_active = 1 LIMIT 1`,
    )
    .bind(firebaseUid)
    .first<PairContext>();
}

export function unavailableConversation(c: {
  json: (body: unknown, status?: number) => Response;
}) {
  return c.json(
    {
      success: false,
      code: "CONVERSATION_UNAVAILABLE",
      message: "Private conversation is not provisioned",
    },
    404,
  );
}
