# Deployment status and procedure

## Current status

- Workers Free is active in the Cloudflare account.
- D1 `basbosta-db` is provisioned in Eastern Europe.
- Firebase project `basbosta-d08f3` is on the Spark no-cost plan.
- R2 is not activated, Firebase user UIDs are not configured, and GitHub repository creation is complete but the code has not been pushed.
- No Worker is deployed.

## Local checks

```powershell
pnpm install
pnpm exec wrangler d1 migrations apply basbosta-db --local
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Remote prerequisites

1. Configure the two authorized Firebase UIDs and provision exactly two local user profiles and one private conversation.
2. Apply migrations 0001 through 0003 to remote D1. Wrangler CLI currently has no Cloudflare login. Its OAuth flow requested a broad grant including billing write, so it was cancelled.
3. Activate R2 only if its payment/overage authorization can be declined while retaining the free tier. The observed activation flow did not allow that.
4. Set secrets using the least-privilege credential method. Never commit `.dev.vars` or API credentials.
5. Run all local checks and conduct the security review.
6. Push the local repository to the private GitHub remote after restoring GitHub CLI authentication.
7. Obtain deployment approval immediately before production deployment.

No production deployment should run from CI automatically.
