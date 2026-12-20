# Security notes

## Implemented

- Firebase JWT signature, issuer, audience, algorithm, and required-claim verification with a remote JWKS.
- Two distinct Firebase UID allowlist entries are required. Requests are rejected while either is missing.
- Every authenticated API request also requires an active local user row.
- The partner profile query only follows membership in the pre-provisioned private conversation.
- Request IDs are returned without logging token values or profile/message contents.
- The Durable Object rejects WebSocket traffic until authentication is implemented.
- `.dev.vars` and production secrets are excluded from Git.

## Known gaps

- Authorized UIDs and user rows have not been provisioned.
- Device-level session revocation and WebSocket revocation are not implemented.
- Message REST authorization, encrypted payload handling, attachment authorization, and quota enforcement are not complete.
- R2 activation is pending because the Cloudflare onboarding flow asks to authorize charges beyond the free allowance.
- No production Worker has been deployed or externally penetration-tested.

## Cost controls

Application quotas cannot guarantee provider billing caps. The R2 account activation form explicitly requested permission to bill overages, and it was exited without activating R2. No paid Cloudflare or Firebase plan was selected.
