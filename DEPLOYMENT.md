# Deployment status and procedure

## Current state

- Workers Free is active, and D1 `basbosta-db` is provisioned.
- Firebase project `basbosta-d08f3` is on Spark.
- No Worker is deployed. The current local changes have not yet been pushed.
- R2 remains inactive and media is disabled. Do not authorize over-free billing.
- Firebase allowlist UIDs and matching D1 users/conversation are not provisioned.

## Local verification

```powershell
pnpm install
python scripts/verify-migrations.py
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm audit --prod
pnpm contract:check
```

`pnpm build` is a Wrangler dry-run build. It does not deploy. Local Wrangler D1 commands require writable Wrangler log/config paths.

## Safe production checklist

1. Create exactly two authorized Firebase accounts in the Spark project and record the UIDs securely.
2. Set the two UID variables and provision matching active D1 users, one private conversation, and both memberships. Do not place credentials in source control or chat.
3. Obtain a least-privilege Cloudflare credential that avoids billing permissions. Current Wrangler OAuth requested billing write, so it was cancelled.
4. Apply all nine migrations to remote D1 and verify the schema.
5. Keep `MEDIA_ENABLED=false` unless R2 can be activated without payment or overage authorization. Do not enable TURN on a cost-incurring service.
6. Configure production secrets and an explicit browser-origin policy if a web client is introduced.
7. Verify CI, run an integration/security review, and receive explicit confirmation immediately before deploying.

No production deploy should run automatically in CI.

## Firebase push secret setup

When the service account is available, configure the email and private key as Worker secrets. Do not put them in `wrangler.jsonc`, commit them, or paste them into chat.

```powershell
pnpm exec wrangler secret put FIREBASE_CLIENT_EMAIL
pnpm exec wrangler secret put FIREBASE_PRIVATE_KEY
```

The Firebase service account needs the Firebase Cloud Messaging API permission for the project. The scheduled job sends generic titles/bodies and string IDs only. Delivery remains unverified until a real authorized Android device receives a test notification.
