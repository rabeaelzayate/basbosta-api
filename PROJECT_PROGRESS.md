# Project progress

## Local implementation

- Worker entry point, security headers, request IDs, Firebase ID-token verification, two-account allowlist, and active-user checks.
- Hashed app sessions and device management with revocation.
- Private conversation and message APIs with pagination/sync, idempotency, edit history, per-user deletion, reactions, pins, read/delivery state, and attachment references.
- Relationship, calendar, reminders, dreams, love notes, memories/albums, encrypted scheduled messages, notifications, usage, attachment, and encryption key/prekey APIs.
- Durable Object WebSocket ticket flow, session/device checks, basic chat events, and basic call signaling.
- FCM HTTP v1 delivery implementation with service-account OAuth, generic payloads, stale-job recovery, bounded retries, and invalid-token cleanup. Real delivery awaits secure service-account configuration and device verification.
- Generated OpenAPI 3.1 route inventory for 113 routes, Postman collection/environment, and Mermaid database ERD.
- Nine migrations and 40 application tables validated using a Python SQLite migration/integrity verifier.
- CI workflow and project documentation, including an Android contract.

## Checks run

- `pnpm lint` passed.
- `pnpm typecheck` passed.
- `pnpm test` passed with eight unit tests.
- `python scripts/verify-migrations.py` passed with nine migrations and 40 application tables.
- `pnpm contract:check` validates that generated OpenAPI and Postman artifacts match the registered route inventory.
- `pnpm audit --prod` completed successfully with no known production dependency vulnerabilities.
- `pnpm build` passed as a Wrangler dry run. It lists D1 and Durable Object bindings. R2 is not configured, so media remains disabled.

## External state

- Cloudflare Workers Free and D1 `basbosta-db` exist. D1 ID is `eb63e276-268f-4a29-a704-051a0c2413fb` in `wrangler.jsonc`.
- Firebase project `basbosta-d08f3` is on Spark, with email/password provider enabled. Two authorized users and matching active D1 profiles are provisioned in the private two-member conversation.
- Worker `basbosta-api` is deployed at `https://basbosta-api.rabea-alzayate.workers.dev`. `/health` returned `ok`, and `/api/v1` returned the expected Basbosta v1 response.
- All nine production migrations are applied. Remote D1 verification returned two active users, two private-conversation memberships, and 40 application tables.
- Private GitHub repository `rabeaelzayate/basbosta-api` is current through commit `0d602b6`. GitHub Actions run #7 completed successfully.
- The deploy token was scoped to Workers Scripts Edit, D1 Edit, and Account Settings Read for 90 days. Its value is not stored in the repository or documented here.
- R2 remains inactive. Its activation flow requested permission to charge for usage beyond free allowances. Media endpoints are disabled by default.
- App notifications are stored in D1. FCM delivery code exists but is inactive without a Firebase service-account credential and has not been verified on Android devices.

## Remaining work

- Integrate and exercise the API from the authorized Android clients using Firebase ID tokens and app sessions.
- Configure Firebase service-account secrets and verify delivery on authorized Android devices. Complete client-side E2EE and WebRTC negotiation and call lifecycle.
- Expand tests beyond the eight current route/configuration/FCM mock tests, especially database-backed endpoint and WebSocket integration coverage.
- Implement privacy exports and a shared-account deletion policy before exposing account deletion.
- Implement privacy exports and a shared-account deletion policy before exposing account deletion.

No paid subscription, overage authorization, or R2 storage has been enabled.
