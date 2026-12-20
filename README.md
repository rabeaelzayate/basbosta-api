# Basbosta API

Private backend for two authorized users, built on Cloudflare Workers, Hono, D1, Durable Objects, and Firebase Authentication. The repository is private. All cloud resources selected so far are on free plans. No paid subscriptions or payment authorization have been enabled.

## Implemented

- Firebase ID token verification with the project audience, issuer, RS256 signature, and a two-UID allowlist.
- Profile settings and avatar assignment/removal from owned, completed avatar attachments.
- Opaque 256-bit app sessions stored as SHA-256 hashes, with session/device listing and revocation.
- Private two-member conversation APIs, message sync and history, idempotent sends, edits, deletes, reactions, pins, delivery/read receipts, and per-user conversation preferences.
- Relationship dates and milestones, dreams, calendar events/reminders, love notes, memories/albums, encrypted-payload scheduling, notification inbox, attachment metadata, usage reporting, and key bundle/prekey APIs.
- Durable Object WebSocket sessions authenticated using one-time tickets, origin session checks, typing/heartbeat events, and basic call signaling.
- Nine ordered D1 migrations. The local SQLite verification script confirms 40 application tables and important integrity constraints.
- Cron tasks for scheduled message/love-note release, missed-call status, expired upload reservation cleanup, and expired realtime tickets.

## Important limits

The Firebase authorized UIDs and matching local user profiles are empty, so authenticated access remains closed until exactly two accounts are provisioned. No Worker has been deployed. Remote D1 migration status has not been verified from this workspace. R2 stays behind `MEDIA_ENABLED=false` because Cloudflare's observed activation flow requested authorization to bill over-free usage. Upload/download routes return a disabled response until a free-only R2 bucket is available. TURN is disabled. Cloudflare's public STUN service is used for ICE configuration, while actual call signaling remains a basic signaling channel.

Notifications are stored in the app inbox and outbox. FCM HTTP v1 delivery is implemented but inactive until service-account secrets are configured, and has not been verified on real Android devices. E2EE public-key/prekey exchange is supported, while clients must implement and audit the cryptographic protocol. The in-memory request limiter is best-effort per Worker isolate. The usage endpoint reports application estimates, not authoritative provider billing data.

## Local development

1. Install Node.js, pnpm, and Python 3, then run `pnpm install`.
2. Copy `.dev.vars.example` to `.dev.vars`. Keep authorized UIDs blank until the intended Firebase accounts are known. Never commit secrets.
3. Run `python scripts/verify-migrations.py` to validate all migrations against local SQLite.
4. Run `pnpm dev` for the Worker locally. Wrangler's local database can be initialized with `pnpm exec wrangler d1 migrations apply basbosta-db --local` when its log directory is writable.
5. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`.

## Account bootstrap required before use

Provision exactly two Firebase email/password accounts, record their Firebase UIDs, set `AUTHORIZED_RABEA_UID` and `AUTHORIZED_BASBOSA_UID`, then insert matching active user rows and one private conversation with both memberships in D1. Never send passwords through chat or commit them. A production deploy also needs approved Cloudflare credentials, remotely applied migrations, and an explicitly free-only storage decision. No billing permissions or payment authorization should be granted.

See [API reference](API_REFERENCE.md), the generated [OpenAPI 3.1 specification](openapi.json), [Postman collection](postman/Basbosta.postman_collection.json), [Android integration](ANDROID_INTEGRATION.md), [architecture](ARCHITECTURE.md), [database ERD](DATABASE_ERD.md), [security](SECURITY.md), [deployment](DEPLOYMENT.md), and [project progress](PROJECT_PROGRESS.md).
