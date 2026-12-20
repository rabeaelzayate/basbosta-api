يلا بينا يا هندسة ❤️🔥

هنبدأ رسميًا مشروع **Basbosta**، وده البرومبت النهائي الشامل للـ Backend باستخدام Cloudflare، جاهز للنسخ في Codex أو Claude Code لتنفيذ المشروع بالكامل.

# Basbosta — Complete Backend Development

## 1. Project Overview

Act as a senior backend engineer, software architect, database engineer, Cloudflare specialist, and security-conscious developer.

Build a complete, production-oriented backend for an exclusive private Android communication application named **Basbosta**, designed for exactly two authorized users:

- Rabea
- Basbosa

The application is a private digital space for communication, shared memories, relationship milestones, voice and video calls, and future plans.

The entire infrastructure must target a recurring monthly cost of $0 by remaining within documented free-tier allowances.

Do not use paid VPS hosting, paid containers, or infrastructure that requires an ongoing subscription.

Build actual working code, not a prototype.

## 2. Technology Stack

Use the following technologies:

- TypeScript with strict mode.
- Hono framework.
- Cloudflare Workers.
- Cloudflare D1 database.
- Cloudflare R2 Object Storage.
- Cloudflare Durable Objects with SQLite.
- WebSocket Hibernation API.
- Cloudflare Queues where appropriate.
- Cloudflare Cron Triggers.
- Firebase Authentication.
- Firebase Cloud Messaging.
- WebRTC.
- Cloudflare STUN and optional TURN.
- Drizzle ORM.
- Zod validation.
- OpenAPI documentation.
- Swagger UI for protected development documentation.
- Vitest.
- Wrangler CLI.
- GitHub Actions.
- ESLint.
- Prettier.
- pnpm.

The future Android application will use React Native.

Verify all dependencies against the latest stable versions and official documentation before implementation.

Do not use Laravel, PHP, MySQL, Redis, or Docker in production for this architecture.

## 3. Infrastructure Cost Requirements

The project must be compatible with Cloudflare Workers Free and Firebase Spark.

Target the following free-tier allowances, verifying current limits against official documentation:

- Workers: 100,000 requests per day.
- D1: 5 GB total database storage.
- D1: 5 million rows read per day.
- D1: 100,000 rows written per day.
- R2 Standard: 10 GB-month storage.
- R2: 1 million Class A operations monthly.
- R2: 10 million Class B operations monthly.
- Durable Objects: 100,000 requests daily, subject to computation and storage limits.
- Cloudflare Queues: 10,000 operations daily.
- Firebase Cloud Messaging: no-cost service.
- Cloudflare Realtime: optional TURN usage within the verified free allowance.

Implement a dedicated usage-control module.

Application limits:

- Maximum total media storage: 8 GB.
- Maximum image size: 10 MB.
- Maximum video size: 50 MB.
- Maximum voice message size: 10 MB.
- Maximum document size: 20 MB.
- Maximum avatar size: 2 MB.
- Configurable daily upload limits.
- Rate-limited messaging, typing, signaling, and notification events.
- Disable incomplete uploads automatically.
- Prevent duplicate file uploads where practical.

Use atomic quota reservations before accepting files.

Track pending, completed, expired, and deleted uploads.

Reject operations exceeding application quotas.

Implement a usage dashboard and warning thresholds of 70%, 85%, and 95%.

Do not automatically upgrade any paid plan.

R2 and optional TURN may incur usage charges beyond their included allowances. Implement conservative usage controls, operational monitoring, and a documented emergency-disable procedure.

Do not claim that application-side quotas constitute a guaranteed Cloudflare billing cap.

## 4. Project Initialization

Create a project named:

`basbosta-api`

Use the following repository structure:

```
basbosta-api/
├── src/
│   ├── index.ts
│   ├── app.ts
│   ├── config/
│   ├── middleware/
│   ├── database/
│   │   ├── schema/
│   │   ├── repositories/
│   │   └── client.ts
│   ├── modules/
│   │   ├── authentication/
│   │   ├── users/
│   │   ├── devices/
│   │   ├── conversations/
│   │   ├── messages/
│   │   ├── attachments/
│   │   ├── encryption/
│   │   ├── realtime/
│   │   ├── calls/
│   │   ├── notifications/
│   │   ├── relationship/
│   │   ├── memories/
│   │   ├── albums/
│   │   ├── love-notes/
│   │   ├── dreams/
│   │   ├── calendar/
│   │   ├── scheduled-messages/
│   │   ├── privacy/
│   │   └── usage/
│   ├── durable-objects/
│   ├── queues/
│   ├── scheduled/
│   ├── services/
│   ├── utils/
│   ├── types/
│   └── constants/
├── migrations/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── security/
├── scripts/
├── docs/
├── postman/
├── .github/workflows/
├── .dev.vars.example
├── .gitignore
├── wrangler.jsonc
├── drizzle.config.ts
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── README.md
├── ARCHITECTURE.md
├── SECURITY.md
├── DEPLOYMENT.md
└── PROJECT_PROGRESS.md
```

Use a maintainable modular monolith architecture.

Do not introduce microservices or unnecessary abstractions.

## 5. Cloudflare Configuration

Configure Wrangler with the following bindings:

- `DB`: Cloudflare D1 database.
- `MEDIA`: private Cloudflare R2 bucket.
- `CHAT_ROOM`: SQLite-backed Durable Object.
- `NOTIFICATION_QUEUE`: Cloudflare Queue if enabled.
- `USAGE_MANAGER`: usage coordinator if required.

Resource names:

- Worker: `basbosta-api`
- Database: `basbosta-db`
- R2 bucket: `basbosta-media`
- Durable Object: `ChatRoom`
- Queue: `basbosta-notifications`

Configure:

- Environment-specific bindings.
- Local development.
- Test environment.
- Production environment.
- Durable Object migrations.
- Scheduled handlers.
- Health endpoints.
- Type-safe environment bindings.
- Secret management.

Use:

`wrangler.jsonc`

Ensure the configuration does not require a Workers Paid plan.

Use local Cloudflare bindings for development and testing.

Do not deploy or activate billable resources without explicit approval.

## 6. Authentication and Account Restriction

Use Firebase Authentication with email and password.

Create the two authorized accounts manually or through a secure provisioning script.

Do not implement public user registration.

Use an immutable server-controlled allowlist containing the Firebase UIDs of Rabea and Basbosa.

Even if the external authentication provider permits creation of additional identities, those identities must never receive access to the application or create a local user record.

Disable external self-registration where supported without requiring a paid plan.

Verify Firebase ID tokens using a Workers-compatible JWT library and official Firebase token verification requirements.

Validate:

- Token signature.
- Issuer.
- Audience.
- Expiration.
- Issued-at time.
- Authentication time.
- Subject.
- Signing key identifier.
- Authorized UID.
- Local account state.
- Session and device revocation.

Cache verification keys according to provider caching instructions.

Never trust unverified JWT payloads.

Implement:

- Login integration.
- Current user.
- Authenticated device registration.
- Logout.
- Logout from all devices.
- Password reset through Firebase.
- Device revocation.
- Session management.
- Account disabling.
- Login protection.
- API rate limiting.

Endpoints:

```
POST   /api/v1/auth/session
GET    /api/v1/auth/me
POST   /api/v1/auth/logout
POST   /api/v1/auth/logout-all
GET    /api/v1/auth/sessions
DELETE /api/v1/auth/sessions/:id
```

The Android client handles Firebase sign-in and token refresh.

The backend must enforce per-device application session revocation, including existing WebSocket connections.

Ensure exactly two authorized application profiles exist and no public API can create another.

## 7. User Profiles

Create profile functionality for both users.

Fields:

- ID.
- Firebase UID.
- Display name.
- Username.
- Nickname.
- Profile picture.
- Biography.
- Birthday.
- Online status.
- Last seen.
- Language.
- Timezone.
- Notification preferences.
- Privacy preferences.

Endpoints:

```
GET    /api/v1/profile
PATCH  /api/v1/profile
POST   /api/v1/profile/avatar
DELETE /api/v1/profile/avatar
GET    /api/v1/partner/profile
PATCH  /api/v1/settings
```

Support Arabic and English.

Default timezone: `Africa/Cairo`.

Store timestamps in UTC and convert only when needed for display or scheduling.

## 8. Private Conversation

Create exactly one private conversation between the two authorized accounts.

Do not implement:

- Public rooms.
- Groups.
- User discovery.
- Friend requests.
- Additional participants.

Support:

- Conversation metadata.
- Last message.
- Unread count.
- Conversation wallpaper preference.
- Notification muting.
- Pinned messages.
- Archived state.

Endpoints:

```
GET   /api/v1/conversation
PATCH /api/v1/conversation/settings
GET   /api/v1/conversation/statistics
```

## 9. Messaging System

Implement a complete messaging module.

Supported message types:

- Text.
- Image.
- Video.
- Audio.
- Voice note.
- Document.
- Sticker.
- GIF.
- Emoji.
- Link.
- Encrypted payload.
- System message.

Features:

- Send messages.
- Edit messages.
- Delete for me.
- Delete for everyone.
- Reply to messages.
- Reactions.
- Pin messages.
- Delivery receipts.
- Read receipts.
- Unread counters.
- Cursor pagination.
- Offline synchronization.
- Scheduled messages.
- Disappearing messages.
- Idempotent sending.
- Duplicate prevention.
- Message revision history where appropriate.

Use client-generated UUIDs to support offline message submission.

Use server-generated ordering information for reliable synchronization.

Support message states:

```
pending
sent
delivered
read
failed
```

Endpoints:

```
GET    /api/v1/messages
POST   /api/v1/messages
GET    /api/v1/messages/:id
PATCH  /api/v1/messages/:id
DELETE /api/v1/messages/:id
POST   /api/v1/messages/:id/reply
POST   /api/v1/messages/:id/delivered
POST   /api/v1/messages/:id/read
POST   /api/v1/messages/:id/reactions
DELETE /api/v1/messages/:id/reactions
POST   /api/v1/messages/:id/pin
DELETE /api/v1/messages/:id/pin
GET    /api/v1/messages/pinned
GET    /api/v1/messages/unread-count
POST   /api/v1/messages/read-all
GET    /api/v1/messages/sync
```

Enforce authorization on every message operation.

Use D1 as the canonical durable source for messages.

Design reliable event publication and recovery so that database commits and WebSocket delivery inconsistencies can be reconciled.

Never rely on WebSocket delivery alone as permanent message storage.

## 10. Real-Time Chat

Use a SQLite-backed Cloudflare Durable Object named `ChatRoom`.

Use Cloudflare WebSocket Hibernation API rather than keeping the Durable Object continuously active.

WebSocket endpoint:

```
GET /api/v1/realtime
```

Implement:

- Authenticated WebSocket connections.
- Only two authorized users.
- Device-specific connection identity.
- Short-lived WebSocket authentication tickets where necessary.
- Message delivery.
- Online status.
- Last seen.
- Typing indicators.
- Read receipts.
- Delivery receipts.
- Heartbeats.
- Reconnection.
- Session revocation.
- Offline synchronization.
- Call signaling.
- Event ordering.
- Event deduplication.
- Connection cleanup.

Events:

```
message.created
message.updated
message.deleted
message.delivered
message.read
message.reaction.added
message.reaction.removed
user.online
user.offline
user.typing
user.stop_typing
call.incoming
call.accepted
call.rejected
call.ended
call.signal
love_note.received
memory.created
```

Requirements:

- Validate every incoming event.
- Do not trust user IDs supplied by clients.
- Derive sender identity from the authenticated session.
- Throttle typing and presence updates.
- Avoid writing every heartbeat to D1.
- Persist required connection metadata using WebSocket attachment serialization.
- Restore state correctly after Durable Object hibernation.
- Handle missed events through authenticated REST synchronization.
- Do not broadcast sensitive plaintext information.

## 11. Cloudflare R2 Media Storage

Store all media in the private R2 bucket.

Supported content:

- Profile pictures.
- Chat images.
- Videos.
- Voice recordings.
- Audio.
- Documents.
- Stickers.
- Shared memories.
- Encrypted backup files.

Use organized object keys:

```
avatars/
messages/images/
messages/videos/
messages/audio/
messages/documents/
stickers/
memories/
backups/
```

Use randomized object identifiers, not user-controlled paths.

Implement:

- Private storage.
- Authenticated upload authorization.
- Upload reservation.
- Upload completion verification.
- Authorized download.
- Secure deletion.
- File size limits.
- Media metadata.
- Quota tracking.
- Storage cleanup.
- Expired upload cleanup.
- Orphaned object detection.
- Streaming downloads.
- Range requests when appropriate.
- Short-lived authorized download links.

Prefer Worker-mediated uploads with bounded streaming where practical.

If presigned direct uploads are used, enforce object-specific authorization, validate actual uploaded sizes, limit outstanding reservations, and automatically delete invalid or abandoned objects.

Never make the R2 bucket public.

Endpoints:

```
POST   /api/v1/attachments/initiate
POST   /api/v1/attachments/:id/complete
GET    /api/v1/attachments/:id
GET    /api/v1/attachments/:id/download
DELETE /api/v1/attachments/:id
GET    /api/v1/storage/usage
```

For plaintext files, validate file content and metadata where feasible.

For encrypted files, validate ciphertext size and permitted metadata without claiming the server can inspect encrypted content.

Media compression and thumbnail generation should occur on the Android client to minimize Worker computation and storage usage.

## 12. End-to-End Encryption

Design infrastructure for genuine client-side end-to-end encryption.

Use an established, maintained, reviewed encryption protocol and Android-compatible library.

Do not invent cryptographic algorithms.

Implement backend APIs for:

- Device identity registration.
- Public key bundles.
- Signed prekeys.
- One-time prekeys.
- Atomic one-time-prekey retrieval.
- Device verification metadata.
- Device revocation.
- Key rotation notifications.
- Encrypted payload storage.
- Encrypted attachment storage.
- Encrypted backups.

Endpoints:

```
POST   /api/v1/encryption/devices
GET    /api/v1/encryption/devices
GET    /api/v1/encryption/keys/:userId
POST   /api/v1/encryption/prekeys
DELETE /api/v1/encryption/devices/:id
```

Never store client private keys in plaintext on the backend.

Never include private message plaintext in logs, push notifications, or analytics.

Use local encrypted client-side search instead of server-side plaintext message indexing.

Document recovery, device migration, key changes, and key-verification requirements.

The actual E2EE protocol must be implemented and tested in the Android client before claiming full end-to-end encryption.

## 13. Voice and Video Calls

Implement authenticated WebRTC signaling through Durable Objects.

Support:

- Voice calls.
- Video calls.
- Incoming calls.
- Accept.
- Reject.
- Cancel.
- End.
- Missed calls.
- Call history.
- Call duration.
- SDP offer and answer.
- ICE candidate exchange.
- Call timeouts.
- Connection state transitions.
- Busy state.

Endpoints:

```
POST /api/v1/calls
GET  /api/v1/calls
GET  /api/v1/calls/:id
POST /api/v1/calls/:id/accept
POST /api/v1/calls/:id/reject
POST /api/v1/calls/:id/cancel
POST /api/v1/calls/:id/end
GET  /api/v1/calls/ice-config
```

Call states:

```
initiated
ringing
accepted
connected
rejected
cancelled
missed
ended
failed
```

Use direct peer-to-peer WebRTC media transmission where possible.

Use Cloudflare free STUN.

Provide optional Cloudflare TURN integration with short-lived credentials.

TURN must remain disabled until explicitly configured and approved.

If direct connectivity fails and TURN is unavailable, return a clear connection error rather than silently activating paid infrastructure.

Do not record audio or video calls.

## 14. Firebase Push Notifications

Integrate Firebase Cloud Messaging HTTP v1.

Implement a Workers-compatible FCM client.

Use service account credentials stored in Cloudflare secrets.

Do not expose service account credentials to Android clients.

Cache OAuth access tokens safely and refresh them before expiration.

Use Cloudflare Queues for background delivery when appropriate.

Support:

- New messages.
- Incoming calls.
- Missed calls.
- Love notes.
- Memory updates.
- Anniversary reminders.
- Scheduled messages.
- Shared dream reminders.

Implement:

- FCM device registration.
- Token rotation.
- Invalid token cleanup.
- Retry handling.
- Idempotent notification processing.
- Notification preferences.
- Quiet hours.
- Muted notifications.
- Generic private notification text.

Example notifications:

```
Basbosta ❤️
You have a new message.
```

Never expose private message content in push notifications.

Endpoints:

```
POST   /api/v1/devices
GET    /api/v1/devices
DELETE /api/v1/devices/:id
GET    /api/v1/notifications
PATCH  /api/v1/notifications/:id/read
POST   /api/v1/notifications/read-all
PATCH  /api/v1/notification-settings
```

## 15. Relationship — Our Story

Create a shared relationship dashboard.

Support:

- Relationship start date.
- Engagement date.
- Wedding date.
- Days together.
- Upcoming anniversaries.
- Important dates.
- Custom milestones.
- Shared countdowns.

Endpoints:

```
GET    /api/v1/relationship
PATCH  /api/v1/relationship
GET    /api/v1/relationship/statistics
GET    /api/v1/relationship/countdowns
GET    /api/v1/milestones
POST   /api/v1/milestones
PATCH  /api/v1/milestones/:id
DELETE /api/v1/milestones/:id
```

Do not invent relationship dates.

Allow the two users to configure them.

Calculate dates accurately with timezone awareness.

## 16. Memories and Shared Albums

Build a shared private memory album.

Support:

- Create memories.
- Edit memories.
- Delete memories.
- Memory titles.
- Descriptions.
- Memory dates.
- Multiple attachments.
- Favorite memories.
- Reactions.
- Shared albums.
- Memory timeline.
- Optional explicitly entered location.
- Anniversary reminders.

Endpoints:

```
GET    /api/v1/memories
POST   /api/v1/memories
GET    /api/v1/memories/:id
PATCH  /api/v1/memories/:id
DELETE /api/v1/memories/:id
POST   /api/v1/memories/:id/favorite
DELETE /api/v1/memories/:id/favorite
POST   /api/v1/memories/:id/reactions
GET    /api/v1/memories/timeline
GET    /api/v1/albums
POST   /api/v1/albums
GET    /api/v1/albums/:id
PATCH  /api/v1/albums/:id
DELETE /api/v1/albums/:id
```

Store media in private Cloudflare R2.

Support encrypted memory content.

Do not implement automatic location tracking.

## 17. Love Notes

Implement affectionate interactions between the two users.

Predefined love notes:

- وحشتيني
- وحشتني
- بحبك
- صباح الخير يا بسبوسة
- تصبحي على خير
- بفكر فيكي
- Sending hearts

Support:

- Instant love notes.
- Custom love notes.
- Scheduled love notes.
- Push notifications.
- Reactions.
- Favorite notes.
- History.

Respect recipient notification settings.

Prevent notification spam through rate limits.

Endpoints:

```
GET    /api/v1/love-notes
POST   /api/v1/love-notes
GET    /api/v1/love-notes/:id
POST   /api/v1/love-notes/:id/reaction
POST   /api/v1/love-notes/:id/favorite
DELETE /api/v1/love-notes/:id
```

## 18. Our Dreams

Create a shared future-planning module.

Support:

- Shared wishlists.
- Future goals.
- Wedding plans.
- Places to visit.
- Shared tasks.
- Priorities.
- Categories.
- Due dates.
- Completion status.
- Reminders.

Statuses:

```
pending
in_progress
completed
cancelled
```

Endpoints:

```
GET    /api/v1/dreams
POST   /api/v1/dreams
GET    /api/v1/dreams/:id
PATCH  /api/v1/dreams/:id
DELETE /api/v1/dreams/:id
POST   /api/v1/dreams/:id/complete
GET    /api/v1/dreams/statistics
```

## 19. Shared Calendar

Implement a shared calendar.

Support:

- Anniversaries.
- Birthdays.
- Important dates.
- Shared events.
- Recurring events.
- Event reminders.
- Upcoming events.

Endpoints:

```
GET    /api/v1/calendar/events
POST   /api/v1/calendar/events
GET    /api/v1/calendar/events/:id
PATCH  /api/v1/calendar/events/:id
DELETE /api/v1/calendar/events/:id
GET    /api/v1/calendar/upcoming
```

## 20. Scheduled Messages and Background Jobs

Use Cloudflare Cron Triggers, Durable Object alarms, and Queues where appropriate.

Store long-term scheduled jobs in D1 rather than relying on Queue retention.

Implement:

- Scheduled messages.
- Scheduled love notes.
- Anniversary reminders.
- Calendar reminders.
- Expired message deletion.
- Expired uploads cleanup.
- Storage reconciliation.
- Notification retries.

Schedule processing using indexed due-date queries.

Do not scan entire database tables on every scheduled invocation.

Implement idempotent processing and atomic job claiming.

Persist retry states.

Prevent duplicate logical message delivery.

Endpoints:

```
GET    /api/v1/scheduled-messages
POST   /api/v1/scheduled-messages
PATCH  /api/v1/scheduled-messages/:id
DELETE /api/v1/scheduled-messages/:id
```

Use encrypted payloads for scheduled private messages.

## 21. Database Design

Use Cloudflare D1 and Drizzle ORM.

Create migrations for all necessary entities.

Suggested tables:

```
users
user_settings
devices
sessions
conversations
conversation_members
messages
message_versions
message_receipts
message_reactions
message_user_states
pinned_messages
attachments
upload_reservations
scheduled_messages
encryption_devices
identity_public_keys
signed_prekeys
one_time_prekeys
calls
relationships
relationship_milestones
memories
memory_attachments
memory_reactions
memory_favorites
albums
album_memories
love_notes
love_note_reactions
dreams
calendar_events
reminders
notifications
notification_preferences
notification_outbox
usage_counters
audit_logs
privacy_exports
```

Requirements:

- Foreign keys.
- Appropriate unique constraints.
- Composite indexes.
- Cursor pagination indexes.
- UUID identifiers.
- Database normalization.
- Atomic operations.
- Prepared statements.
- Correct deletion behavior.
- Accurate UTC timestamps.
- Idempotency constraints.
- Exactly two authorized application users.

Use D1-compatible SQL and transaction mechanisms.

Do not introduce unnecessary database tables.

Generate complete ERD documentation.

## 22. API Standards

All APIs must use versioning:

`/api/v1`

Success response:

```
{
  "success": true,
  "message": "Operation completed successfully",
  "data": {}
}
```

Error response:

```
{
  "success": false,
  "code": "VALIDATION_ERROR",
  "message": "Validation failed",
  "errors": {}
}
```

Cursor pagination response:

```
{
  "success": true,
  "data": [],
  "pagination": {
    "nextCursor": null,
    "hasMore": false
  }
}
```

Use appropriate HTTP status codes.

Support Arabic and English error messages.

Implement request IDs for debugging without exposing sensitive information.

Validate requests using Zod.

Generate a complete OpenAPI specification.

## 23. Security

Implement:

- HTTPS-only production communication.
- Authenticated REST APIs.
- Authenticated WebSockets.
- Firebase ID token verification.
- Two-user UID allowlist.
- Session revocation.
- Device revocation.
- Resource-level authorization.
- IDOR prevention.
- SQL injection prevention.
- Input validation.
- Rate limiting.
- Upload restrictions.
- Private R2 bucket.
- Strict secret management.
- Replay protection where applicable.
- Secure error handling.
- Minimal production logging.
- Dependency auditing.
- Account recovery.
- Data retention.
- Encrypted backup support.

Never expose:

- Firebase service account credentials.
- Cloudflare API tokens.
- Private encryption keys.
- Authentication tokens in logs.
- Private message contents.
- R2 access credentials.
- Unrestricted TURN credentials.

Do not implement covert surveillance, hidden recording, unauthorized location tracking, or automatic collection of private device information.

Both users must consent to sensitive features.

## 24. Privacy Management

Implement:

- Personal content deletion.
- Delete for me.
- Delete for everyone.
- Data export.
- Device revocation.
- Session history.
- Retention preferences.
- Shared-content deletion rules.
- Account disabling.
- Account deletion procedure.
- Encrypted backup export.

Endpoints:

```
POST   /api/v1/privacy/export
GET    /api/v1/privacy/export/:id
PATCH  /api/v1/privacy/settings
DELETE /api/v1/privacy/account
```

Document how account deletion affects a two-user application.

Ensure deleted media is eventually removed from R2 when no authorized references remain.

## 25. Usage and Cost-Control Dashboard

Implement endpoints:

```
GET /api/v1/usage
GET /api/v1/usage/storage
GET /api/v1/usage/requests
GET /api/v1/usage/notifications
GET /api/v1/usage/limits
```

Track:

- Stored media bytes.
- Reserved upload bytes.
- Completed uploads.
- Upload failures.
- Deleted files.
- Application API requests.
- Message counts.
- Notification jobs.
- Available quota.
- Optional TURN usage.

Use efficient counters.

Avoid database writes for every heartbeat or insignificant event.

Clearly distinguish application estimates from provider billing metrics.

Implement feature flags to disable:

- New media uploads.
- Large video uploads.
- Optional TURN calls.
- Nonessential background processing.

Do not delete personal content automatically merely to reduce costs without a documented retention preference.

## 26. Performance

Optimize for two users and free-tier infrastructure.

Requirements:

- Efficient D1 queries.
- Indexed lookups.
- Cursor pagination.
- Minimal JSON payloads.
- WebSocket hibernation.
- Client-side media compression.
- Streaming uploads and downloads.
- Cached public verification keys.
- Cached Firebase OAuth tokens.
- Bounded background jobs.
- Queue-based notifications where beneficial.
- Duplicate request prevention.
- Minimal dependencies.
- No unnecessary polling.
- No N+1 query patterns.

Verify Worker CPU-time limits.

Do not run expensive password hashing, video processing, or large synchronous computation inside the Worker.

## 27. Environment Variables and Secrets

Provide a `.dev.vars.example` with placeholders.

Variables:

```
APP_NAME=Basbosta
APP_ENV=development
APP_TIMEZONE=Africa/Cairo
APP_LOCALE=ar

FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=

AUTHORIZED_RABEA_UID=
AUTHORIZED_BASBOSA_UID=

SESSION_SECRET=
WEBSOCKET_TICKET_SECRET=

MAX_STORAGE_BYTES=8000000000
MAX_IMAGE_BYTES=10000000
MAX_VIDEO_BYTES=50000000
MAX_AUDIO_BYTES=10000000
MAX_DOCUMENT_BYTES=20000000

TURN_ENABLED=false
TURN_KEY_ID=
TURN_API_TOKEN=
```

Store production secrets with Wrangler secret management.

Never commit `.dev.vars`, production credentials, passwords, or secret keys.

Provide type-safe configuration validation.

## 28. Automated Testing

Create complete unit and integration tests.

Test:

- Firebase token verification.
- Authentication failures.
- Unauthorized third-user access.
- Account allowlist.
- Session revocation.
- Profile management.
- Conversation authorization.
- Message creation.
- Message editing.
- Message deletion.
- Message reactions.
- Read and delivery receipts.
- Duplicate prevention.
- Offline synchronization.
- WebSocket authentication.
- WebSocket session revocation.
- Hibernation-compatible state recovery.
- R2 uploads.
- Unauthorized media access.
- Concurrent storage quota enforcement.
- Orphaned media cleanup.
- Encryption key distribution.
- Atomic one-time-prekey retrieval.
- Call state transitions.
- Scheduling.
- Notification retries.
- Relationship calculations.
- Memories.
- Love notes.
- Dreams.
- Calendar.
- Privacy exports.
- Rate limiting.
- Input validation.
- Database integrity.

Use local Cloudflare test infrastructure and the Workers-compatible Vitest integration.

Mock external FCM and TURN services during automated tests.

Do not claim real external-service verification based only on mocks.

Run:

```
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Fix all discovered issues before declaring completion.

## 29. Documentation

Generate:

- README.md.
- ARCHITECTURE.md.
- SECURITY.md.
- DEPLOYMENT.md.
- PROJECT_PROGRESS.md.
- Complete database ERD.
- OpenAPI specification.
- Postman collection.
- Postman environment.
- Authentication guide.
- Firebase setup guide.
- Cloudflare setup guide.
- D1 migration guide.
- R2 storage guide.
- WebSocket integration guide.
- WebRTC signaling guide.
- Android encryption integration guide.
- Cost monitoring guide.
- Backup and recovery guide.
- Troubleshooting guide.

Every endpoint must document:

- Method.
- URL.
- Authentication.
- Headers.
- Request body.
- Validation rules.
- Success response.
- Error responses.
- Example usage.

Provide Android developers with a complete API integration contract.

## 30. CI/CD

Configure GitHub Actions to perform:

- Dependency installation.
- TypeScript type checking.
- ESLint.
- Formatting checks.
- Automated tests.
- Migration validation.
- Build verification.
- Dependency security auditing.

Do not publish production secrets.

Do not automatically deploy to production without explicit configuration and approval.

## 31. Deployment

Prepare deployment instructions for Cloudflare Workers Free.

Include commands for:

```
pnpm install

pnpm exec wrangler login

pnpm exec wrangler d1 create basbosta-db

pnpm exec wrangler r2 bucket create basbosta-media

pnpm exec wrangler d1 migrations apply basbosta-db --local

pnpm exec wrangler dev
```

Provide separate production migration and deployment commands.

Before deployment:

1. Verify Cloudflare account plan.
2. Verify current free-tier limits.
3. Verify R2 billing configuration.
4. Configure Firebase Spark.
5. Provision the two authorized accounts.
6. Configure secrets.
7. Configure environment bindings.
8. Run all tests.
9. Run production build.
10. Request deployment approval.

Use the free Cloudflare `workers.dev` subdomain.

Provide health endpoints:

```
GET /health
GET /ready
```

Health responses must not disclose private configuration.

## 32. Implementation Order

Execute the project in this sequence:

1. Inspect the workspace.
2. Initialize the TypeScript project.
3. Configure Hono.
4. Configure Wrangler.
5. Configure Drizzle and D1.
6. Build database migrations.
7. Implement authentication.
8. Enforce the two-user restriction.
9. Implement profiles and sessions.
10. Create the private conversation.
11. Build REST messaging.
12. Implement Durable Objects and WebSockets.
13. Implement encryption backend infrastructure.
14. Implement R2 storage.
15. Add storage quota enforcement.
16. Implement FCM notifications.
17. Implement scheduled processing.
18. Implement WebRTC signaling.
19. Build relationship tracking.
20. Build memories and albums.
21. Build love notes.
22. Build shared dreams.
23. Build the calendar.
24. Implement privacy management.
25. Implement cost-control endpoints.
26. Complete automated tests.
27. Complete API documentation.
28. Generate Postman collections.
29. Configure GitHub Actions.
30. Perform the final security and performance review.
31. Prepare deployment.
32. Prepare Android integration handover.

## 33. AI Coding Agent Execution Instructions

Do not only provide explanations or sample snippets.

Create the complete project files.

Inspect the existing repository before modifying files.

Preserve existing working functionality.

Do not overwrite unrelated files.

Use official Cloudflare, Firebase, Hono, Drizzle, and WebRTC documentation.

Complete each module before moving to the next.

After every module:

- Run relevant tests.
- Check type safety.
- Check authorization.
- Review database integrity.
- Verify free-tier compatibility.
- Fix discovered issues.
- Update PROJECT_PROGRESS.md.

Do not leave fake endpoints, empty services, or unnecessary TODO comments.

When real credentials are unavailable, implement the integration with documented configuration requirements and test it locally using appropriate mocks.

Never claim the following are complete unless independently verified:

- Production deployment.
- Real Firebase push delivery.
- Real Android-to-Android calls.
- Android client end-to-end encryption.
- Guaranteed zero cloud charges.

At completion, provide a final report containing:

- Implemented modules.
- Complete API endpoint inventory.
- Database tables.
- Architecture diagram.
- Automated test results.
- Build results.
- Security review.
- Cost-control review.
- External service setup requirements.
- Remaining limitations.
- Local development instructions.
- Production deployment instructions.
- Android application integration guide.

The final deliverable must be a functional, maintainable, private, secure, documented, and tested Cloudflare-native backend for Basbosta, designed to operate without recurring subscription costs within verified free-tier limits.

## **المعمارية النهائية**

## **الحسابات اللي هنحتاجها**

- [Cloudflare](https://dash.cloudflare.com/?utm_source=chatgpt.com) — الاستضافة والتخزين وقاعدة البيانات.
- [Firebase](https://console.firebase.google.com/?utm_source=chatgpt.com) — تسجيل الدخول والإشعارات.
- [GitHub](https://github.com/?utm_source=chatgpt.com) — حفظ الكود في Repository خاص.

**مش هنحتاج نشتري دومين أو VPS أو اشتراك شهري.** اخترت Firebase Authentication بدل بناء نظام كلمات مرور خاص، وخلّيت TURN اختياري لتقليل احتمال المصاريف. التكلفة المستهدفة صفر طالما ملتزمين بحدود الخدمات المجانية.

البرومبت جاهز للتنفيذ، وبعد ما نخلص الباك إند هنبدأ تصميم تطبيق الأندرويد الخاص بيكم. ❤️

---

Take full ownership of implementing the Basbosta project from start to finish.

Use all available terminal, browser, computer-use, mouse, keyboard, and automation capabilities. Perform actions directly instead of asking me to execute commands manually.

- Open websites and dashboards.
- Navigate interfaces, click buttons, and complete configurations.
- Create and configure Cloudflare, Firebase, D1, R2, and GitHub resources using my authorized accounts.
- Install dependencies, write code, configure services, run migrations, and execute tests.
- Diagnose and fix errors independently.
- Verify that all components work together.

Continue autonomously until the entire backend is implemented, tested, documented, and ready for Android integration.

Use free-tier services only. Never activate paid subscriptions or authorize payments.

Only stop when human intervention is genuinely required, such as login verification, CAPTCHA, missing credentials, mandatory security approvals, or deployment confirmation.

Do not just provide instructions. Execute the work yourself and report the actual results.

**Note:** Codex must have computer and browser control tools and appropriate permissions. The prompt alone cannot grant unavailable capabilities.
