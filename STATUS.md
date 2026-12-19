# JamClan — Project Status

_Last updated: 2026-12-19_

## Live

- **Frontend:** GitHub Pages at `https://majorminus66.github.io/jamclan/`, deployed by
  `.github/workflows/deploy.yml` on every push to `main`.
- **API:** Cloudflare Worker `jamclan-api` at `https://jamclan-api.majorminus66.workers.dev`
  with D1 database `jamclan-db`, deployed by `.github/workflows/deploy-worker.yml` on pushes to
  `main` that touch `worker/**` (applies pending D1 migrations first).
- **Auth:** Google Sign-In (client ID in `worker/wrangler.toml` and the `VITE_GOOGLE_CLIENT_ID`
  Actions variable) plus username/PIN fallback.

## Features

- Leagues with all rounds defined up front; Steady / Accelerated / Speedy pacing; adjustable
  upvote and downvote budgets; one-way final ballots.
- Server-enforced anonymity until results; anonymized live results after you vote.
- Spotify search for everyone via the Worker's client credentials; host-only Spotify playlist
  publishing via PKCE.
- Clans (reusable player groups) with clan stats, and Biggest Fan / Greatest Critic / Taste Ally /
  Taste Rival relationships per league and across leagues.

## Ideas / known gaps

- PIN and Google accounts are separate (no linking), so a locked-out PIN user who uses Google gets a new account.
- No ESLint/Prettier yet; many components still use inline styles instead of CSS classes.
- API payload types are duplicated between `worker/` and `web/src/lib/types.ts`.
