<p align="center">
  <img src="logo.svg" width="100" alt="listendeck Logo" />
</p>

<h1 align="center">listendeck.</h1>

<p align="center">
  <strong>Minimalist music utilities for your ListenBrainz listening history.</strong>
</p>

<p align="center">
  <a href="https://listendeck.vercel.app"><img src="https://img.shields.io/badge/live-listendeck.vercel.app-6366f1?style=flat" alt="Live App" /></a>
  <a href="https://github.com/snw-mint/listendeck/activity"><img src="https://img.shields.io/github/last-commit/snw-mint/listendeck?style=flat&color=6366f1" alt="Last Commit" /></a>
  <a href="https://github.com/snw-mint/listendeck/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-6366f1?style=flat" alt="License" /></a>
  <img src="https://img.shields.io/badge/maintained-yes-22c55e?style=flat" alt="Maintained" />
</p>

## Utilities

- **01 · Charts** — Explore weekly and monthly top artists, tracks, and albums with real listening minutes, obsession peaks, and `1080×1920` Story recaps via **ListenBrainz**.
- **02 · Match** — Compare music taste, shared artists, and compatibility between two **ListenBrainz** profiles.
- **03 · Lyrics** — Search tracks via **LRCLIB**, select verses, translate inline, and export custom lyric cards in `1:1` or Story formats.
- **04 · Cards** — Generate minimal track and album cover cards with automatic artwork color extraction via **Deezer**.

## Architecture

- **Static site:** Every tool is a page built with Vite and runs in the browser. Charts, Match, Lyrics and Cards talk to public APIs directly and cache answers in `localStorage` and `sessionStorage`.
- **Caching server:** Year in Music (the `/year-in-music` page) needs a whole year of listens. A small API at `/api/v1` keeps a copy of a user's public ListenBrainz listens so that history is fetched from ListenBrainz once, not on every visit. It is a [Hono](https://hono.dev) app running as one Vercel Function, with a Postgres database on [Neon](https://neon.tech). If the server is missing, busy or down, the page fetches from ListenBrainz directly as before.
- **Group Recap:** `/year-in-music/group.html` compares 2 to 6 ListenBrainz users from their public yearly stats, read in the browser. The names live in the page's address and nothing goes to the server.
- **Open data:** Powered by [ListenBrainz](https://listenbrainz.org), [LRCLIB](https://lrclib.net), [Deezer](https://developers.deezer.com), and [Cover Art Archive](https://coverartarchive.org).

### How the cache works

- Listens are stored per user per UTC month, gzipped. A month is **final** 62 hours after it ends (48 hours for late scrobbles plus time zones). Final months are served with `Cache-Control: private, max-age=31536000, immutable`, so the browser keeps them.
- Each visit asks for new listens (at most every 2 minutes per user) and re-reads the last 72 hours to catch late scrobbles. When a month becomes final it is read once more in full.
- If the ListenBrainz listen count stops matching the cache twice in a row (an import or deletion in the past), the user is marked for a full re-check, which the daily cron runs.
- All server instances share one ListenBrainz request every 1.1 seconds through a row in Postgres. When the queue is longer than 8 seconds the API answers `503 busy` and the page falls back to ListenBrainz.
- Day, month and year summaries ("rollups") are built in the listener's time zone. Finished ones are stored.
- A username's cache is deleted after 180 days without a visit, when its ListenBrainz account disappears, or on request from the [privacy page](privacy.html). If cached listens pass 800 MB (Neon's free plan holds 1 GB), the daily cron forgets the usernames that have gone longest without a visit.
- If ListenBrainz is busy on a first visit, the page fetches directly and the daily cron fills in that user's cache for next time.

### API

| Method | Path | What it does |
| --- | --- | --- |
| `POST` | `/api/v1/users/:name/sync` | Runs one sync step (up to about 20 seconds) and returns the cache status. Body: `{ "from": <unix seconds> }`. Call again until `ready` is `true`. |
| `GET` | `/api/v1/users/:name/sync?from=` | The cache status without doing any work. |
| `GET` | `/api/v1/users/:name/listens/:month` | One UTC month (`2026-03`) as an array of listen tuples; field order is in `shared/listen-format.js`. Add `?v=<hash>` from the status to get the immutable cache header on final months. |
| `GET` | `/api/v1/users/:name/rollups?period=&start=&tz=` | Summary of a `day` (`2026-03-14`), `month` (`2026-03`) or `year` (`2026`) in an IANA time zone. |
| `DELETE` | `/api/v1/users/:name` | Forgets everything cached for a username. |
| `GET` | `/api/v1/preview?url=` | Passes a Deezer preview through so the story's visuals can read the audio (same origin). Only Deezer's preview hosts are allowed; `Range` is forwarded and nothing is stored. |
| `GET` | `/api/v1/health` | Database check. |
| `GET` | `/api/v1/cron/daily` | Daily housekeeping for Vercel Cron; needs `Authorization: Bearer $CRON_SECRET`. |

## Development

```bash
npm install
npm run dev          # the site on http://localhost:5173
npm run dev:api      # the caching server on :8787 (Vite proxies /api/v1 to it)
npm test             # server and shared-module tests (PGlite and a fake ListenBrainz)
npm run typecheck
```

`npm run dev:api` uses `DATABASE_URL` if set, otherwise an in-process Postgres (PGlite) saved in `.data/pglite`.

## Deploying the caching server

1. In the Vercel project, add **Neon** from the Marketplace (Storage tab). It sets `DATABASE_URL`. The free plan is enough.
2. Add a `CRON_SECRET` environment variable: a random string of at least 16 letters and numbers.
3. Optional: add `LB_TOKEN`, a ListenBrainz user token, so the server's requests count against one account's rate limit rather than Vercel's shared IP addresses.
4. Deploy. Tables are created on the first request (or run `npm run db:migrate` with `DATABASE_URL` set). The daily cron is declared in `vercel.json`.

## Privacy

The [privacy page](privacy.html) lists what the caching server keeps, where, for how long, and how to delete it. There are no accounts, and the browser never uploads listens.

## Feedback & Contributions

- Found an issue? [Report a bug](https://github.com/snw-mint/listendeck/issues/new?template=bug.yml)
- Want to improve an existing tool? [Request a feature](https://github.com/snw-mint/listendeck/issues/new?template=feature.yml)
- Have an idea for a standalone utility? [Propose a new tool](https://github.com/snw-mint/listendeck/issues/new?template=new-tool.yml)

## License

Released under the [GNU General Public License v3.0](LICENSE) by **Snow Mint**.
