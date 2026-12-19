---
trigger: model_decision
description: JamClan backend deployment rules for Cloudflare Workers and D1 migrations. Apply whenever adding, editing, or reviewing backend routes, migrations, or config in worker/.
---

# JamClan Agent Guidelines — Worker & D1 Deployment

Every backend change under `worker/` MUST stay synchronized with the live `jamclan-api` Cloudflare Worker (`https://jamclan-api.majorminus66.workers.dev`) so the GitHub Pages frontend never calls endpoints missing from production.

## 1. Local Verification Before Push
From `worker/`:
- Run `npm ci` (never `npm install` when lockfile hasn't changed), `npm run typecheck`, `npm test`, and `npx wrangler deploy --dry-run`.
- If you added a SQL migration under `worker/migrations/`, run `npm test` (the test DB in `worker/src/__tests__/sqliteD1.ts` loads every migration file automatically).

## 2. Automatic Deployment via GitHub Actions
- `.github/workflows/deploy-worker.yml` runs on pushes to `main` touching `worker/**` (and via `workflow_dispatch`): it verifies typecheck/tests/dry-run, applies pending remote D1 migrations (`npx wrangler d1 migrations apply jamclan-db --remote -y`), deploys `jamclan-api` (`npx wrangler deploy`), and verifies `/api/health`.
- After landing backend changes on `main`, check the workflow run (`gh run list --workflow deploy-worker.yml --limit 5`) to confirm deployment succeeded.

## 3. Fallback Manual Deployment (When Needed)
- If GitHub Actions has not yet been configured with the `CLOUDFLARE_API_TOKEN` repository secret (or when an immediate hotfix deploy is requested), deploy directly from `worker/` using the environment's `$CLOUDFLARE_API_TOKEN`:
  1. If new migrations exist: `npx wrangler d1 migrations apply jamclan-db --remote -y`
  2. Deploy: `npx wrangler deploy`
  3. Verify `GET https://jamclan-api.majorminus66.workers.dev/api/health` returns `"ok":true`.
- Never print, echo, or copy `$CLOUDFLARE_API_TOKEN` or `$SPOTIFY_CLIENT_SECRET` anywhere.
