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

## External state and blockers

- Cloudflare Workers Free and D1 `basbosta-db` exist. D1 ID is `eb63e276-268f-4a29-a704-051a0c2413fb` in `wrangler.jsonc`.
- Firebase project `basbosta-d08f3` is on Spark, with email/password provider enabled. Two authorized Firebase users are present. Their UIDs and matching profiles are configured locally in ignored `.dev.vars`, and the local D1 bootstrap has two members.
- Private GitHub repository `rabeaelzayate/basbosta-api` exists. The main branch had successful CI before this local expansion. These new local changes have not yet been pushed.
- No Worker is deployed and remote migrations are not confirmed. A 90-day token scoped to Workers Scripts Edit, D1 Edit, and Account Settings Read has been created for deployment. The user must enter it locally because credentials should not be sent in chat.
- R2 remains inactive. Its activation flow requested permission to charge for usage beyond free allowances. Media endpoints are disabled by default.
- App notifications are stored in D1. FCM delivery code exists but is inactive without a Firebase service-account credential and has not been verified on Android devices.

## Remaining work

- Apply migrations remotely, bootstrap the two authorized D1 profiles and private conversation, set the Worker UID secrets, and deploy the Worker with media disabled.
- Configure a Firebase service-account secret and test delivery on an authorized Android device. Complete client-side E2EE and implement/test complete WebRTC negotiation and call lifecycle.
- Expand tests beyond the eight current route/configuration/FCM mock tests, especially database-backed endpoint and WebSocket integration coverage.
- Implement privacy exports and a shared-account deletion policy before exposing account deletion.
- Push the latest local changes and verify the resulting GitHub Actions run.

No paid subscription, overage authorization, or production deployment has been enabled.
