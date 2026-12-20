# Android integration

## Authentication

1. Sign in with Firebase Authentication email/password and obtain a current Firebase ID token using the Android Firebase SDK.
2. Call `POST /api/v1/auth/session` with `Authorization: Bearer <id token>` and JSON fields `deviceName`, `platform: "android"`, and an optional stable UUID `deviceId`.
3. Store the returned `sessionToken` using Android Keystore-backed encrypted preferences. Never log it or include it in analytics.
4. Send both the current Firebase bearer token and `X-Basbosta-Session` on every protected HTTP request. Refresh the Firebase token through Firebase SDK when needed.
5. Revoke the session at logout. Use session/device revocation when a device is lost. Remove local secrets after logout.

The two Firebase accounts, remote D1 profiles, and Worker UID secrets are configured. The API base URL is `https://basbosta-api.rabea-alzayate.workers.dev`. Protected routes require both a current Firebase ID token and an app session.

## Messaging and reconnect

- Generate one UUID `clientId` for each message and retain it through retries. The API treats it as the sender/conversation idempotency key.
- For first sync request `GET /api/v1/messages?limit=50`, then page backwards with `cursor`. For reconnect, call `GET /api/v1/messages/sync?afterSequence=<last-sequence>&limit=50` and persist the greatest returned sequence.
- REST and D1 are the durable source. WebSocket events can accelerate UI updates, but always resync after reconnect or gaps.
- Text-like messages use `body`. Media messages must reference completed attachment IDs. Attachment storage is disabled because R2 is not enabled under the free-only constraint.
- Avatar assignment accepts only an owned, completed attachment in the `avatars` category. The avatar upload size limit is 2 MB.
- Read/delivery updates should use the corresponding message receipt routes. Keep retry handling idempotent.

## Realtime and calls

Obtain a one-use ticket with `POST /api/v1/realtime/ticket`, then connect to its returned WebSocket URL. Send heartbeat as required and treat typing as ephemeral. A ticket expires quickly. The current WebSocket service provides basic typing and call signaling. Complete SDP/ICE offer-answer handling and call lifecycle need client/server integration work. Cloudflare STUN is configured; TURN is off.

## End-to-end encryption

The API can store encrypted payloads and register identity keys, signed prekeys, and one-time prekeys. It does not implement a secure messaging protocol. Select and audit a maintained client-side protocol, protect private keys with Android Keystore, validate signed prekeys, handle rotation/revocation, and never send plaintext or private keys to the backend.

## Push and app modules

FCM token may be supplied during session bootstrap. Server-side FCM delivery runs from the scheduled Worker job using a Firebase service account. The service-account email and private key are unset until provisioned, so push delivery remains inactive. Payloads are generic and include IDs only. Use the notification inbox endpoint as the durable source. Relationship, calendar, dreams, love notes, memories, and encrypted scheduled-message endpoints are summarized in [API reference](API_REFERENCE.md).

## Network configuration

Use HTTPS in production and do not ship service-account keys in the APK. The Worker currently sets CORS to deny all browser origins, which does not block native Android networking. Configure a real web origin allowlist before a web client is introduced.
