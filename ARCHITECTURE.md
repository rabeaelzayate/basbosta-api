# Basbosta backend architecture

## Current implementation

```mermaid
flowchart LR
  Android[Future Android client] -->|Firebase ID token over HTTPS| Worker[Cloudflare Worker + Hono]
  Worker -->|RS256 JWKS verification| Google[Google secure-token JWKS]
  Worker -->|Firebase UID allowlist + user lookup| D1[(Cloudflare D1)]
  Worker --> DO[ChatRoom Durable Object]
  Worker -. configured, not activated .-> R2[(Private R2 bucket)]
```

The Worker is a modular monolith. D1 is the durable system of record. `ChatRoom` is a Durable Object scaffold and currently closes unauthenticated traffic. The current Hono routes include health/readiness, Firebase-authenticated profile read/update, partner profile read, private conversation read, and `/auth/me`.

## Identity and access

Firebase ID tokens are verified using Google's secure-token JWKS. The verifier enforces RS256, Firebase project audience, issuer, and required claims. Access then requires a server-side two-UID allowlist and an active local `users` row. Public APIs do not create user rows.

The project ID is `basbosta-d08f3`. The two authorized UIDs and local account records are not yet set, so protected application routes remain closed.

## Data

D1 migrations are in `migrations/`. The first two migrations define users, devices, sessions, a private two-member conversation, messages, attachment metadata, upload reservations, message receipts, reactions, read state, revisions, and attachment links. D1 is provisioned remotely, but these migrations have only been applied to the local Wrangler database so far.

R2 is not active. `wrangler.jsonc` retains the intended private binding for local simulation, but a production deploy cannot work until an R2 bucket is activated without exceeding the user's no-payment authorization.

## Planned components

Device revocation, opaque application sessions, message REST APIs, authenticated WebSocket tickets, FCM delivery, storage quota reservations, call signaling, relationship features, exports, OpenAPI, and the Android integration contract remain to be implemented.
