# Deployment status and procedure

## Current state

- Workers Free is active, and D1 `basbosta-db` is provisioned.
- Firebase project `basbosta-d08f3` is on Spark.
- Worker `basbosta-api` is deployed at `https://basbosta-api.rabea-alzayate.workers.dev`.
- R2 remains inactive and media is disabled. Do not authorize over-free billing.
- Two Firebase users and their active D1 profiles are provisioned in the private conversation. All nine production migrations are applied.
- `/health` and `/api/v1` were checked after deployment and returned the expected responses.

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

1. For future deployments, use a Cloudflare token scoped to Workers Scripts Edit, D1 Edit, and Account Settings Read.
2. Run the free-only deployment script. It applies outstanding migrations, bootstraps the two active profiles and private conversation, sets UID secrets, then deploys with `APP_ENV=production` and `MEDIA_ENABLED=false`.
3. Verify `/health` and `/api/v1`, then exercise authenticated flows with the two authorized Firebase accounts.

On Windows, run `scripts\deploy-free.cmd` from PowerShell in the project directory. It securely prompts for the Cloudflare token, applies migrations, bootstraps the two profiles, sets UID secrets, and deploys with media disabled. The token is kept only in the PowerShell process environment and removed when the script exits. This command uses the repository's installed Wrangler directly and does not require `pnpm` on PATH.

No production deploy should run automatically in CI. The scoped token must never be committed or pasted into chat.

## Firebase push secret setup

When the service account is available, configure the email and private key as Worker secrets. Do not put them in `wrangler.jsonc`, commit them, or paste them into chat.

```powershell
pnpm exec wrangler secret put FIREBASE_CLIENT_EMAIL
pnpm exec wrangler secret put FIREBASE_PRIVATE_KEY
```

The Firebase service account needs the Firebase Cloud Messaging API permission for the project. The scheduled job sends generic titles/bodies and string IDs only. Delivery remains unverified until a real authorized Android device receives a test notification.
