# Security notes

## Controls in the Worker

- Firebase bearer tokens are checked with Google's secure-token JWKS, RS256, project issuer/audience, and required claims.
- Both configured UIDs must be non-empty and distinct. Every user request also requires an active local account row.
- Protected routes require a separate high-entropy app session. Only its SHA-256 hash is stored. Sessions expire after 30 days and can be revoked by session or device.
- Conversation queries are scoped through pre-provisioned membership. The application requires the private conversation to have exactly two members.
- Realtime sockets use short-lived, one-use tickets. The Durable Object checks session/device state on inbound messages and validates conversation membership for signaling.
- Attachment ownership and linked-message access are checked in the API. Media access is disabled while R2 is unavailable.
- SQL inputs are parameterized. Request errors return a request ID and log only error names, not message bodies or tokens.
- `.dev.vars` and production secret files are excluded from source control.

## Security work still required

- The two Firebase UIDs and active D1 profiles are not configured, so authenticated API routes are intentionally closed.
- The five current automated tests are smoke/configuration tests. The migration verifier checks important SQLite constraints, but comprehensive D1 route, concurrency, WebSocket, and adversarial testing remains necessary.
- E2EE is a client responsibility. Key registration and prekey claiming endpoints do not implement a cryptographic protocol or provide a security audit.
- Call signaling is basic. No TURN service or media relay is configured, and end-to-end call negotiation needs client/backend integration tests.
- FCM HTTP v1 delivery is implemented with a service-account OAuth flow and generic payloads. It is inactive without the secret key pair, and real-device delivery remains unverified. Outbox rows may remain pending.
- Production dependency audit completed against npm with no known vulnerabilities at the time of the check. CI now repeats the audit.
- The 120-request-per-minute limiter uses isolate memory and is not a distributed abuse control. Use a suitable platform control before public deployment.
- CORS currently allows no browser origins. Native Android clients are not subject to browser CORS, but a web client needs an explicit origin policy.
- Provider quotas and application quotas do not establish a guaranteed bill cap. R2 activation was left incomplete because the account flow requested authorization to charge over-free usage.

## Cost and deployment safety

Cloudflare Workers Free, D1, and Firebase Spark are selected. R2 remains disabled through `MEDIA_ENABLED=false`; TURN is off. No payment method or paid subscription was added. Do not enable a product or approve an overage/payment prompt to complete setup. Production deployment requires a scoped credential, verified remote migrations, provisioned two-user records, and a deployment confirmation.
