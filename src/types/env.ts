export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  CHAT_ROOM: DurableObjectNamespace;
  APP_ENV: string;
  APP_TIMEZONE: string;
  FIREBASE_PROJECT_ID?: string;
  AUTHORIZED_RABEA_UID?: string;
  AUTHORIZED_BASBOSA_UID?: string;
  SESSION_SECRET?: string;
  MAX_STORAGE_BYTES?: string;
}

export type AppVariables = { requestId: string; uid: string };
