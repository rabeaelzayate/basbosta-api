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

Two Firebase accounts are configured in the Firebase project, and their UIDs are stored in ignored local `.dev.vars`. The local D1 database has matching profiles and a private two-member conversation. Production D1 migration status and profiles still need to be applied and verified. No Worker has been deployed. R2 is not bound to the Worker, and attachment storage routes return a disabled response. This keeps deployment independent of a product that could request over-free billing authorization. TURN is disabled. Cloudflare's public STUN service is used for ICE configuration, while actual call signaling remains a basic signaling channel.

Notifications are stored in the app inbox and outbox. FCM HTTP v1 delivery is implemented but inactive until service-account secrets are configured, and has not been verified on real Android devices. E2EE public-key/prekey exchange is supported, while clients must implement and audit the cryptographic protocol. The in-memory request limiter is best-effort per Worker isolate. The usage endpoint reports application estimates, not authoritative provider billing data.

## Local development

1. Install Node.js, pnpm, and Python 3, then run `pnpm install`.
2. Copy `.dev.vars.example` to `.dev.vars`. Store the two approved Firebase UIDs there after creating the accounts. Never commit secrets.
3. Run `python scripts/verify-migrations.py` to validate all migrations against local SQLite.
4. Run `pnpm dev` for the Worker locally. Wrangler's local database can be initialized with `pnpm exec wrangler d1 migrations apply basbosta-db --local` when its log directory is writable.
5. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`.

## Account bootstrap required before use

Provision exactly two Firebase email/password accounts, record their Firebase UIDs, set `AUTHORIZED_RABEA_UID` and `AUTHORIZED_BASBOSA_UID`, then run `python scripts/bootstrap-accounts.py` for local D1 or `python scripts/bootstrap-accounts.py --remote` after applying production migrations. Never send passwords through chat or commit them. Production deployment uses a scoped Cloudflare token for Workers and D1, applies remote migrations, configures the UID secrets, and leaves R2 and TURN disabled. No billing permission or payment authorization is needed.

See [API reference](API_REFERENCE.md), the generated [OpenAPI 3.1 specification](openapi.json), [Postman collection](postman/Basbosta.postman_collection.json), [Android integration](ANDROID_INTEGRATION.md), [architecture](ARCHITECTURE.md), [database ERD](DATABASE_ERD.md), [security](SECURITY.md), [deployment](DEPLOYMENT.md), and [project progress](PROJECT_PROGRESS.md).
