# Project progress

## Completed

- Workspace inspected. It was empty.
- Initial TypeScript, Wrangler, Vitest, and package manifests created.
- Hono health/readiness routes and request IDs added.
- Initial D1 migration for users, devices, sessions, private conversations, messages, attachments, and upload reservations added.
- Durable Object class scaffolded with unauthenticated traffic rejected.
- Combined project prompt saved to `PROJECT_PROMPT.md` and opened in the Codex workspace panel.
- Initial D1 migration executed successfully against local SQLite using the Python standard library. It creates eight tables.
- No paid subscriptions activated and no Worker deployed.
- Cloudflare Workers Free plan verified in account billing. No payment method is on file.
- Cloudflare D1 database `basbosta-db` created successfully in Eastern Europe with ID `eb63e276-268f-4a29-a704-051a0c2413fb`.
- Dependencies installed from npm and updated to versions resolved from the registry. Build scripts are explicitly allowed only for `esbuild` and `workerd`.
- Firebase RS256 ID-token verification implemented using Google's remote JWKS, project audience/issuer checks, required claims, and a two-UID server allowlist.
- Authenticated `GET /api/v1/auth/me` added. It requires a matching active local user record and does not create accounts.
- Authenticated profile read/update and private partner profile routes added. A private conversation read route reports unread sequence counts.
- Message REST routes added for cursor listing, idempotent creation, message reads, edits with version history, sender deletion, delivery/read receipts, reactions, and pins.
- Firebase project `Basbosta` created with project ID `basbosta-d08f3` on the Spark no-cost plan. Email/password sign-in is enabled. Gemini and Google Analytics were left disabled.
- A second D1 migration adds message sequence state, the two-member cap, receipts, reactions, user read state, message edit history, and message-attachment references.
- Local D1 migrations 0001 and 0002 applied through Wrangler.
- Local D1 migration 0003 applied through Wrangler. It adds per-user message deletion records and pinned messages.
- Migration verification script applies all migrations to SQLite and checks the two-member/private-conversation constraints.
- ESLint, TypeScript, Vitest, formatting, Python migration verification, and Wrangler dry-run build pass. Three Worker smoke tests pass.
- GitHub Actions CI workflow added.
- Local Git repository initialized on `main` and committed as `5fe2184` (`Build Basbosta backend foundation`). Private GitHub repository `rabeaelzayate/basbosta-api` exists. Push failed because terminal network access cannot resolve GitHub, and the local GitHub CLI token is invalid.
- Firebase project ID added to the Worker configuration.

## Not complete

- Firebase user accounts and authorized UIDs. The allowlist remains empty because Basbosa's email and account credentials are not available. Protected API calls are denied until both UIDs are configured.
- Device/session management, authenticated sync endpoint, WebSocket authentication/tickets and event delivery, media upload, atomic quota reservations, notifications, calls, relationship modules, and remaining migrations.
- OpenAPI/Postman, full endpoint documentation, comprehensive security/integration tests, Android contract, and deployment.
- R2 activation and bucket provisioning. Cloudflare's activation flow requires billing address, acceptance of Terms, and an explicit authorization to charge for usage over free limits. It was exited without accepting or activating R2.
- GitHub source push. The private repository exists, but the local GitHub CLI token is invalid.
- Remote D1 migrations. Wrangler is not authenticated. `wrangler login` displayed a broad OAuth grant including billing write permission, so that flow was cancelled. The D1 Studio is open and available, but remote schema changes have not been applied.

## Verified constraints

- Local workspace was empty before this scaffold.
- `gh auth status` reported the configured GitHub CLI token is invalid.
- The registry became available after network access was approved. Current dependency versions were installed from npm.
- Cloudflare Workers Free is active, D1 reports zero prior usage, and no payment method is on file.
- R2 activation was not accepted because the checkout explicitly asks to authorize charges beyond free limits.
- Wrangler CLI has no authenticated Cloudflare account. The broad login grant was not accepted.
