# Basbosta API

Private two-user backend foundation using Cloudflare Workers, Hono, D1, R2, Durable Objects, and Firebase Authentication.

## Current status

This is an in-progress backend foundation. Firebase ID-token verification and two-user allowlist checks are implemented. Firebase project `basbosta-d08f3` is on Spark with email/password sign-in enabled. Authorized user UIDs and local user records are still missing, so protected API calls are denied until they are provisioned. The message REST API and its schema are implemented, while real-time messaging, media workflows, and deployment remain incomplete. The Durable Object currently rejects unauthenticated events. The D1 database exists, while no Worker has been deployed.

## Local setup

1. Install dependencies with `pnpm install`.
2. Copy `.dev.vars.example` to `.dev.vars` and supply local development values.
3. The free-tier D1 database has been provisioned and its ID is present in `wrangler.jsonc`.
4. Apply local migrations with `pnpm exec wrangler d1 migrations apply basbosta-db --local`.
5. Run `pnpm dev`.

## Safety and cost

Do not deploy or provision paid resources. Cloudflare's Workers Free allowance currently lists 100,000 requests/day and 10 ms CPU per invocation. D1 free limits list 5 million rows read/day, 100,000 written/day, and 5 GB total. R2 Standard includes 10 GB-month storage and 1 million Class A plus 10 million Class B operations monthly. R2 overages can incur charges. These estimates do not guarantee a $0 bill. Check the linked provider pricing before provisioning.

## Configuration

The D1 database is provisioned in the signed-in Cloudflare account. R2 remains unactivated because the activation flow requires explicit authorization to charge for usage above free limits. Secrets must be set with Wrangler secret management and must not be committed.

## Current external setup blockers

- The Firebase project is created, but authorized Firebase users and their UIDs still need to be provisioned. The API stays closed until both UIDs and local records are configured.
- Remote D1 migrations have not been applied. Wrangler CLI authentication was not completed because its OAuth grant requests billing write permission in addition to D1 and Worker permissions.
- R2 remains inactive because activation explicitly requires authorization to bill usage above free limits.
- The private GitHub repository `rabeaelzayate/basbosta-api` has been created. The local GitHub CLI token is invalid, so the code has not been pushed.
