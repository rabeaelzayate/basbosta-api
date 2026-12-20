export interface Env {
  DB: D1Database;
  MEDIA?: R2Bucket;
  CHAT_ROOM: DurableObjectNamespace;
  APP_ENV: string;
  APP_TIMEZONE: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_CLIENT_EMAIL?: string;
  FIREBASE_PRIVATE_KEY?: string;
  AUTHORIZED_RABEA_UID?: string;
  AUTHORIZED_BASBOSA_UID?: string;
  MAX_STORAGE_BYTES?: string;
  MAX_AVATAR_BYTES?: string;
  MAX_IMAGE_BYTES?: string;
  MAX_VIDEO_BYTES?: string;
  MAX_AUDIO_BYTES?: string;
  MAX_DOCUMENT_BYTES?: string;
  MEDIA_ENABLED?: string;
}

export type AppVariables = {
  requestId: string;
  uid: string;
  sessionId: string;
};
