# Basbosta backend architecture

```mermaid
flowchart LR
  Android[React Native Android client] -->|Firebase ID token plus app session| Worker[Cloudflare Worker and Hono]
  Worker -->|RS256 JWKS verification| Google[Firebase secure-token JWKS]
  Worker -->|two-UID authorization and domain data| D1[(Cloudflare D1)]
  Worker <-->|one-use ticketed WebSocket| DO[ChatRoom Durable Object]
  Worker -. disabled pending free-only bucket .-> R2[(Private R2)]
  Cron[Worker Cron Trigger] -->|scheduled work and FCM outbox| D1
  Cron -->|service account OAuth and generic payload| FCM[Firebase Cloud Messaging]
  Android <-->|WebRTC media, public STUN configured| Peer[Other Android device]
```

## Worker and data flow

The Worker is a modular monolith using Hono, Zod, parameterized D1 statements, and Firebase authentication. Firebase ID tokens are checked with Google's secure-token JWKS, RS256, issuer, project audience, and required claims. Application access also needs a configured two-UID allowlist, an active D1 user, and a separate random app session whose SHA-256 hash is stored in D1.

D1 is the canonical source for messages and other shared modules. The schema is defined by nine ordered SQL migrations and has 40 application tables. A Python SQLite verifier applies the complete migration chain and checks key constraints. The [ERD](DATABASE_ERD.md) summarizes ownership relationships. Message events are best-effort Durable Object notifications. Clients resync from D1 after reconnect.

`ChatRoom` uses the WebSocket Hibernation API and serialized socket identity. Clients get a one-use ticket through authenticated HTTP. Every incoming event and each broadcast recipient is checked against current session/device state. Event payloads are limited to safe metadata and call signaling. Typing is throttled. REST remains canonical.

## Scheduled work and notifications

A Worker Cron Trigger processes due encrypted scheduled messages, scheduled love notes, missed calls, expired upload reservations, expired realtime tickets, and notification outbox entries. Job claims and retries are stored in D1. FCM HTTP v1 delivery uses an OAuth token generated from a Firebase service-account key. Payloads include generic localized text and string IDs, never message plaintext. The feature stays inactive while secrets are absent.

## Media and calls

R2 is configured as a private binding but is not activated. Production attachment operations are disabled by `MEDIA_ENABLED=false`, with quota reservation, ownership checks, completion verification, and cleanup paths in code. No paid service is enabled. App quotas are not a provider bill cap.

Call APIs track the basic lifecycle and provide Cloudflare STUN config. The WebSocket route supports basic authenticated call signaling. Full WebRTC SDP/ICE offer-answer behavior and real-device call verification remain incomplete. TURN remains off because usage may create charges.

## External bootstrap

Firebase project `basbosta-d08f3` is on Spark. Authorized UIDs and local user rows are not configured, so protected requests intentionally fail closed. No Worker is deployed and remote D1 migration state has not been verified. Wrangler's OAuth flow was cancelled when the offered permissions included billing write access. R2 activation was left alone because its flow requested overage-charge authorization.
