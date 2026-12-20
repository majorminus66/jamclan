# JamClan — guide for Claude

JamClan is a $0-hosted "Music League" web app: friends join a league, each round everyone
submits a Spotify track for a prompt, then votes anonymously on the others' picks; points
roll up into league standings, clan stats, and cross-league "relationships".

- **Frontend** `web/` — Vite + React 19 + TypeScript + vanilla CSS, deployed to GitHub Pages
  at `https://majorminus66.github.io/jamclan/`.
- **Backend** `worker/` — Hono on Cloudflare Workers with a D1 (SQLite) database, deployed as
  `jamclan-api` at `https://jamclan-api.majorminus66.workers.dev`.

There is no shared package between the two: API payload types are duplicated in
`worker/src/routes/*` (serializers) and `web/src/lib/types.ts`. Change both sides together.

## Commands

Run from the repo root (each package has its own `node_modules`, so install both first):

| Task | Command |
| --- | --- |
| Install both packages | `npm run setup` |
| Typecheck worker + web | `npm run typecheck` |
| Worker tests (vitest) | `npm test` |
| Web production build | `npm run build` |
| Everything CI checks | `npm run check` |
| Single worker test file | `npm --prefix worker test -- src/__tests__/scoring.test.ts` |
| Worker bundle check | `cd worker && npx wrangler deploy --dry-run` |
| Local API (port 8787) | `npm run db:migrate:local && npm run dev:worker` |
| Local web (port 5173) | `npm run dev:web` → open `http://127.0.0.1:5173/jamclan/` |

Always use `127.0.0.1`, not `localhost` (Spotify OAuth redirect URIs require it). The Vite dev
server proxies `/api` to the local Worker.

Before finishing any change, run `npm run check` (or at least the half you touched).

## Layout

```
web/src/
  App.tsx              HashRouter routes: /, /clans, /clan/:id, /league/:id, /league/:id/round/:id
  pages/               One component per route (HomePage, ClansPage, ClanDetailPage, LeaguePage, RoundPage)
  components/          Modals, ballot, track picker, results, leaderboards
  context/             AuthContext (JWT session, auth modal, Spotify session), ToastContext
  lib/api.ts           Typed fetch client for every Worker endpoint (the only place that calls fetch on the API)
  lib/types.ts         Frontend copies of API payload types
  lib/spotifyPkce.ts   Host-only Spotify PKCE login + playlist creation (runs in the browser)
  lib/googleAuth.ts    Google Identity Services button loader
  styles/              tokens.css (design tokens) → base.css → components.css
worker/src/
  index.ts             App factory (createApp), CORS, no-store headers, route mounting, cron handler
  routes/              auth, clans, leagues, rounds, submissions, votes, invites (/api/join), spotify
  lib/deadlines.ts     Round state machine + deadline/pacing logic
  lib/scoring.ts       Ballot validation, round results, leaderboards, tie-breakers
  lib/relationships.ts Biggest Fan / Critic / Taste Ally / Rival stats
  lib/notifications.ts Push event scan + dedupe/dispatch (cron and after mutations); per-user toggles
  lib/webPush.ts       VAPID signing + RFC 8291 payload encryption (WebCrypto, no deps)
  lib/spotifyApp.ts    Client-credentials Spotify search, track lookup, album-art hydration
  middleware/auth.ts   requireAuth (Bearer JWT) and getAuthUser
  __tests__/           vitest suites; sqliteD1.ts is an in-memory D1 shim on node:sqlite
worker/migrations/     Numbered D1 SQL migrations (append-only)
```

## How the game works (core invariants)

- **Round lifecycle:** `DRAFT` → `SUBMITTING` → `VOTING` → `RESULTS`. All rounds are created
  with the league (`POST /api/leagues/:id/rounds` is intentionally disabled). Only one round per
  league may be `SUBMITTING`/`VOTING` at a time, and rounds open in `round_number` order.
- **Deadlines are enforced lazily.** `syncRoundDeadline()` advances a round whose deadline has
  passed; every route that reads or writes a round calls it first, and the 15-minute cron
  (`syncAllDueRounds`) catches idle leagues. Any new route touching rounds must sync first.
- **Pacing modes** (`steady` / `accelerated` / `speedy`): accelerated and speedy advance early
  once every member has submitted/voted (`checkEarlyAdvance`); speedy also opens the next round
  immediately.
- **Anonymity is enforced server-side.** Before `RESULTS`, `GET /api/rounds/:id` must never
  return other players' identities, submitter notes, or vote comments. Live results after voting
  are anonymized. Never move this filtering into the frontend.
- **Ballots are final.** A `vote_receipts` row locks a voter's ballot; budgets come from
  `computeEffectivePointBudget` / `computeEffectiveDownvoteBudget` (shared by validation and UI).
- **Duplicate tracks** are rejected per round and per league (409 with `code`).
- Rounds are returned newest-first (`round_number DESC`) by the league endpoints.

## Conventions

- **Backend routes:** validate `c.req.json()` defensively (`.catch(() => null)`), trim/clamp
  strings, and return `{ error: string }` with a proper status. Use `c.env.DB.batch([...])` for
  multi-statement writes. Serialize rows to camelCase in the route file.
- **Migrations:** add a new `worker/migrations/000N_description.sql`; never edit an applied one.
  The test DB loads every file in that folder automatically. CI applies pending migrations to
  remote D1 on deploy.
- **Tests:** API-level tests call `createApp().request(...)` with `createSqliteD1()` (see
  `api.test.ts`). Add or update tests for any scoring, deadline, or anonymity change.
- **Frontend data loading:** pages keep a monotonic `loadSeq` ref so only the newest response
  wins, and re-fetch silently on `visibilitychange`/`pageshow`. After a mutation, reload with
  `{ silent: true }` so the page doesn't flash a loading card or wipe in-progress form state.
- **Frontend API calls** go through `api` in `web/src/lib/api.ts`; errors are `ApiError`.
  Surface failures with `useToast().showToast(msg, 'error')` or an inline `.error-banner`.
- **Styling:** use the existing classes in `components.css` and tokens in `tokens.css`. Prefer a
  class over a new inline `style={{…}}` (the codebase has many legacy inline styles; don't add
  more). Copy is sentence case; never use the word "weekly".
- No ESLint/Prettier is configured: match the surrounding style (2-space indent, single quotes,
  semicolons, trailing commas, ~100-char lines). `tsc` runs in strict mode with
  `noUnusedLocals`/`noUnusedParameters` on the web side.

## UI rules

Every frontend change must follow the neumorphic depth system, button-semantics table, and
zero-overflow rules in @.agents/rules/ui-guidelines.md. Verify UI changes at 360×800, 390×844 and
1280×800 with no horizontal overflow (`document.documentElement.scrollWidth <= innerWidth`).

## Deployment

Pushing to `main` deploys automatically:
- `.github/workflows/deploy.yml` builds `web/` and publishes GitHub Pages.
- `.github/workflows/deploy-worker.yml` (on `worker/**` changes) typechecks, tests, applies
  remote D1 migrations, deploys the Worker, and checks `/api/health`.
- Pull requests run `web-ci.yml` (web build) and the worker verify job.

Details and manual fallback steps: @.agents/rules/worker-deploy.md. Never run remote
migrations, `wrangler deploy`, or `wrangler secret` without the user's go-ahead, and never print
`CLOUDFLARE_API_TOKEN`, `SPOTIFY_CLIENT_SECRET`, or `JWT_SECRET`. Local secrets live in
`worker/.dev.vars` (gitignored).

## Gotchas

- **Web push (PWA):** `web/public/sw.js` + `manifest.webmanifest`; settings live in the profile
  menu → Notifications. Needs Worker secrets `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`
  (`npm --prefix worker run vapid:generate`, then `wrangler secret put` each; locally in
  `worker/.dev.vars`). Without them the API reports `pushConfigured: false` and the UI says so.
  iOS only allows push from a Home Screen install, and the permission prompt must come from a tap.

- The app uses `HashRouter` with Vite `base` `/jamclan/`; invite links look like
  `…/jamclan/#/?join=CODE`.
- `JWT_SECRET` falls back to a dev constant when unset — production must have the secret set.
- Spotify search uses the Worker's client-credentials token (no user login). Only the league
  host connects Spotify (PKCE in the browser) to publish round playlists.
- `vite.config.ts` is outside the web `tsconfig` include, so `tsc` doesn't check it.
