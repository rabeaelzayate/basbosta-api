# Deployment status and procedure

## Current state

- Workers Free is active, and D1 `basbosta-db` is provisioned.
- Firebase project `basbosta-d08f3` is on Spark.
- No Worker is deployed. The current local changes have not yet been pushed.
- R2 remains inactive and media is disabled. Do not authorize over-free billing.
- Two Firebase users exist. Their UIDs and matching local D1 profiles are configured in ignored `.dev.vars`. Production D1 bootstrap is not yet complete.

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

1. Use the Cloudflare token scoped to Workers Scripts Edit, D1 Edit, and Account Settings Read. It expires after 90 days.
2. Apply all nine migrations to remote D1 and verify the schema.
3. Run `python scripts/bootstrap-accounts.py --remote` to create the two active profiles, private conversation, and memberships.
4. Set `AUTHORIZED_RABEA_UID` and `AUTHORIZED_BASBOSA_UID` as Worker secrets from the ignored local `.dev.vars` values.
5. Deploy with `APP_ENV=production` and `MEDIA_ENABLED=false`. R2 is unbound and TURN remains disabled.
6. Verify the health and API root endpoints, then exercise authenticated flows with the two authorized Firebase accounts.

On Windows, run `scripts\deploy-free.cmd` from PowerShell in the project directory. It securely prompts for the Cloudflare token, applies migrations, bootstraps the two profiles, sets UID secrets, and deploys with media disabled. The token is kept only in the PowerShell process environment and removed when the script exits. This command uses the repository's installed Wrangler directly and does not require `pnpm` on PATH.

No production deploy should run automatically in CI. The scoped token must never be committed or pasted into chat.

## Firebase push secret setup

When the service account is available, configure the email and private key as Worker secrets. Do not put them in `wrangler.jsonc`, commit them, or paste them into chat.

```powershell
pnpm exec wrangler secret put FIREBASE_CLIENT_EMAIL
pnpm exec wrangler secret put FIREBASE_PRIVATE_KEY
```

The Firebase service account needs the Firebase Cloud Messaging API permission for the project. The scheduled job sends generic titles/bodies and string IDs only. Delivery remains unverified until a real authorized Android device receives a test notification.
