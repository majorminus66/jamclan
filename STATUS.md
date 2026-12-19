# JamClan — Project Status & Remaining TODOs

_Last updated: 2026-12-14_

## 1. Current Status

### Codebase & Features (Complete on `main` @ `e6ba47b`)
- **Frontend (`web/`):** React 19 + TypeScript + Vite, minimal Liquid Glass + neumorphic porcelain UI (`#eef1f7`).
  - Google Sign-In (`AuthModal.tsx`, `googleAuth.ts`) + username/PIN fallback.
  - Adjustable upvotes, downvotes (optional/required), and Music League pacing (`Steady`, `Accelerated`, `Speedy`).
  - No round theme suggestions; round notes field is labeled **Subtitle**.
  - **Live Results So Far (`LiveResultsPanel.tsx`):** Anonymized live standings shown after a player votes (submitters and voters hidden until `RESULTS`).
  - **Tie-Breakers (`scoring.ts`):** Rounds rank by points DESC → positive voter count DESC → highest single vote DESC (shared ranks: 1, 1, 3). League/clan standings rank by points DESC → total voters DESC.
  - **Player Relationships (`RelationshipsPanel.tsx`, `relationships.ts`):** Tracks Biggest Fan, Greatest Critic, Taste Ally, and Taste Rival per league and cumulatively across leagues with overlapping players.
  - **Clans (`ClansPage.tsx`, `ClanDetailPage.tsx`, `CreateClanModal.tsx`, `JoinClanModal.tsx`):** Create a league from a clan, save a league as a clan, view all clans, and view curated clan stats (most points, most downvotes, league victories, round victories).
  - **Host Spotify Gate (`CreateLeagueModal.tsx`):** Host must connect Spotify before creating a league; no persistent "Connected to Spotify" pill/card is shown afterward.
  - `"weekly"` removed from all UI copy and metadata.
- **Backend (`worker/`):** Hono + Cloudflare Workers + D1 SQLite.
  - 5 migrations in `worker/migrations/` (`0001_init.sql` through `0005_groups_and_relationships.sql`), applied locally.
  - Unit tests (`npm test`): 5 test files, 18 tests passing.
  - Worker typecheck (`npm --prefix worker run typecheck`) and web build (`npm run build`) passing.

### Deployment & Wiring Status
- **GitHub Pages:** Enabled and live at `https://majorminus66.github.io/jamclan/` (workflow `.github/workflows/deploy.yml`).
- **Google OAuth:** `GOOGLE_CLIENT_ID` (`958351676779-qe62i037fokcoi59qlihkabjhaieqnp0.apps.googleusercontent.com`) is configured in `worker/wrangler.toml` and GitHub Actions variable `VITE_GOOGLE_CLIENT_ID`.
- **Cloudflare Worker & D1:** **Not yet deployed.** User does not have a Cloudflare account/API token configured yet.

---

## 2. Remaining TODOs to Go Live

1. **Cloudflare Account & API Token (User):**
   - Sign up at `https://dash.cloudflare.com/sign-up`, claim a `workers.dev` subdomain, and create an API token using the **Edit Cloudflare Workers** template + **Account → D1 → Edit**.
   - Provide `CLOUDFLARE_API_TOKEN` via `<credential-card>` (never paste in chat).
2. **D1 Database & Worker Deploy (Agent, once token is provided):**
   - Run `npx wrangler d1 create jamclan-db` in `worker/` and update `database_id` in `worker/wrangler.toml`.
   - Run `npm run db:migrate:remote` in `worker/` to apply all migrations (`0001`–`0007`, incl. the sign-in lockout table).
   - Set `JWT_SECRET` (`npx wrangler secret put JWT_SECRET`) and `SPOTIFY_CLIENT_SECRET` (`npx wrangler secret put SPOTIFY_CLIENT_SECRET` — user must provide via `<credential-card>` or Cloudflare dashboard).
   - Run `npx wrangler deploy` in `worker/` and note the deployed Worker URL.
   - Commit & push updated `worker/wrangler.toml` to `main`.
3. **Spotify Developer Dashboard (User):**
   - Add Redirect URIs `https://majorminus66.github.io/jamclan/` and `http://127.0.0.1:5173/jamclan/` to app `06d21013f8d24f409ce9a3d0236e2a15`.
4. **GitHub Actions `VITE_API_URL` (Agent):**
   - Set `VITE_API_URL` repository variable to the deployed Worker URL (`gh variable set VITE_API_URL --body "<worker-url>"`).
   - Re-run the `Deploy JamClan to GitHub Pages` workflow so the frontend builds with the live API URL.
