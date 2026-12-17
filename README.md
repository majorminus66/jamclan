# JamClan

A \$0-hosted Music League app built for clans:

- **Frontend (GitHub Pages):** Vite + React + TypeScript + Vanilla CSS in [`web/`](./web), styled in minimal **Liquid Glass** with sculpted **neumorphic** league cards and a shifting pink/purple/light-blue aurora hero.
- **Backend & Database (Cloudflare Workers + D1 SQLite):** Hono API in [`worker/`](./worker) holding server-side anonymity, vote-budget rules, and Spotify Client Credentials search so **every friend can search Spotify by name without needing a Spotify login**.
- **Single-Host Spotify Playlist Generation:** Only **you** (the league host) connect Spotify via PKCE OAuth (`client_id: 06d21013f8d24f409ce9a3d0236e2a15`) to create a shuffled public round playlist link (`POST /v1/me/playlists` + `POST /v1/playlists/{id}/items`) for the entire clan.

---

## Local Development

### 1. Apply the local D1 database migration and start the Worker API
```bash
cd worker
npm install
npm run db:migrate:local
# Optional (enables live Spotify search locally):
# echo 'SPOTIFY_CLIENT_SECRET="your_spotify_client_secret"' > .dev.vars
npm run dev
```
The Worker API runs at `http://127.0.0.1:8787`.

### 2. Start the Frontend
In a second terminal:
```bash
cd web
npm install
npm run dev
```
Open `http://127.0.0.1:5173/jamclan/` (note: Spotify requires `127.0.0.1` instead of `localhost`).

### 3. Run Tests & Production Build
```bash
npm test    # runs worker scoring & API tests
npm run build
```

---

## \$0 Production Deployment Guide

### A. Spotify Developer Dashboard (`06d21013f8d24f409ce9a3d0236e2a15`)
1. Open your app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Under **Redirect URIs**, add both:
   - `https://majorminus66.github.io/jamclan/`
   - `http://127.0.0.1:5173/jamclan/`
3. Copy your **Client Secret** for the Cloudflare Worker secret below (never commit it to Git).

### B. Google Sign-In Setup (\$0, Free)
1. In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), create an **OAuth 2.0 Client ID** of type **Web application**.
2. Under **Authorized JavaScript origins**, add:
   - `https://majorminus66.github.io`
   - `http://127.0.0.1:5173`
3. Paste the Client ID into `GOOGLE_CLIENT_ID` inside `worker/wrangler.toml` (and optionally set `VITE_GOOGLE_CLIENT_ID` in GitHub Actions Variables — the frontend also auto-discovers it from `/api/health`).

### C. Cloudflare Workers & D1 (\$0 Free Tier)
1. Authenticate Wrangler and create your D1 database:
   ```bash
   cd worker
   npx wrangler login
   npx wrangler d1 create jamclan-db
   ```
2. Copy the printed `database_id` into `worker/wrangler.toml`.
3. Apply all schema migrations in `worker/migrations/` to remote D1 and set your secrets:
   ```bash
   npm run db:migrate:remote
   npx wrangler secret put SPOTIFY_CLIENT_SECRET
   npx wrangler secret put JWT_SECRET
   npx wrangler deploy
   ```
4. Note your deployed Worker URL (e.g. `https://jamclan-api.<your-subdomain>.workers.dev`).
5. **Automatic deployments on push to `main`:** `.github/workflows/deploy-worker.yml` automatically runs Worker typechecking/tests, applies pending remote D1 migrations, and deploys `jamclan-api` whenever `worker/**` changes on `main` (or via manual workflow dispatch). To enable it, add `CLOUDFLARE_API_TOKEN` (with **Edit Cloudflare Workers** and **Account → D1 → Edit** permissions) under GitHub **Settings → Secrets and variables → Actions → Secrets** (and optionally set `CLOUDFLARE_ACCOUNT_ID` in Actions Variables or Secrets).

### D. GitHub Pages (\$0 Free Tier)
1. Ensure `majorminus66/jamclan` is **Public** on GitHub (free GitHub Pages requires a public repo).
2. In GitHub **Settings → Pages**, set **Source** to **GitHub Actions**.
3. In GitHub **Settings → Secrets and variables → Actions → Variables**, add:
   - `VITE_API_URL` = `https://jamclan-api.<your-subdomain>.workers.dev`
   - `VITE_GOOGLE_CLIENT_ID` = your Google Web Client ID (optional; also loaded from `/api/health`)
4. Push to `main` — `.github/workflows/deploy.yml` builds and publishes your app to `https://majorminus66.github.io/jamclan/`.

## Go-Live Checklist (in order)

1. **Spotify** — add Redirect URIs `https://majorminus66.github.io/jamclan/` and `http://127.0.0.1:5173/jamclan/`; keep the Client Secret handy.
2. **Google** — create a Web OAuth Client ID with origin `https://majorminus66.github.io`; put it in `GOOGLE_CLIENT_ID` in `worker/wrangler.toml`.
3. **Cloudflare** — `cd worker && npx wrangler login && npx wrangler d1 create jamclan-db`; paste `database_id` into `wrangler.toml`.
4. **Migrate + secrets + deploy** — `npm run db:migrate:remote`, `npx wrangler secret put SPOTIFY_CLIENT_SECRET`, `npx wrangler secret put JWT_SECRET` (any long random string), `npx wrangler deploy`.
5. **GitHub** — Settings → Pages → Source: GitHub Actions; Settings → Secrets and variables → Actions → Variables: `VITE_API_URL` (your Worker URL) and optionally `VITE_GOOGLE_CLIENT_ID`.
6. **Publish** — push to `main` (or re-run the Deploy workflow); the site goes live at `https://majorminus66.github.io/jamclan/`.
