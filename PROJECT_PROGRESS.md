# Project progress

## Local implementation

- Worker entry point, security headers, request IDs, Firebase ID-token verification, two-account allowlist, and active-user checks.
- Hashed app sessions and device management with revocation.
- Private conversation and message APIs with pagination/sync, idempotency, edit history, per-user deletion, reactions, pins, read/delivery state, and attachment references.
- Relationship, calendar, reminders, dreams, love notes, memories/albums, encrypted scheduled messages, notifications, usage, attachment, and encryption key/prekey APIs.
- Durable Object WebSocket ticket flow, session/device checks, basic chat events, and basic call signaling.
- Nine migrations and 40 application tables validated using a Python SQLite migration/integrity verifier.
- CI workflow and project documentation, including an Android contract.

## Checks run

- `pnpm lint` passed.
- `pnpm typecheck` passed.
- `pnpm test` passed with five unit tests.
- `python scripts/verify-migrations.py` passed with nine migrations and 40 application tables.
- `pnpm build` passed as a Wrangler dry run. It lists D1 and R2 bindings but deploys nothing.

## External state and blockers

- Cloudflare Workers Free and D1 `basbosta-db` exist. D1 ID is `eb63e276-268f-4a29-a704-051a0c2413fb` in `wrangler.jsonc`.
- Firebase project `basbosta-d08f3` is on Spark, with email/password provider enabled. Authorized account UIDs and local profiles are not provisioned, so API use is closed.
- Private GitHub repository `rabeaelzayate/basbosta-api` exists. The main branch had successful CI before this local expansion. These new local changes have not yet been pushed.
- No Worker is deployed and remote migrations are not confirmed. Wrangler login was not completed because the offered broad OAuth grant included billing write access.
- R2 remains inactive. Its activation flow requested permission to charge for usage beyond free allowances. Media endpoints are disabled by default.
- App notifications are stored in D1. Push delivery is not implemented without a Firebase service-account credential.

## Remaining work

- Provision the two Firebase accounts and UIDs, bootstrap matching user rows and the private conversation, then configure the Worker allowlist.
- Obtain an appropriately scoped Cloudflare credential, apply migrations remotely, decide on a free-only media bucket if activation permits it, and deploy only after an explicit deployment confirmation.
- Add FCM delivery with a suitable credential, complete client-side E2EE, and implement/test complete WebRTC negotiation and call lifecycle.
- Expand tests beyond the five route/configuration tests, especially database-backed endpoint and WebSocket integration coverage. Add an OpenAPI document and client collection.
- Push current local changes and verify the resulting GitHub Actions run.

No paid subscription, overage authorization, or production deployment has been enabled.
