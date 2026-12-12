# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

StreamCast Pro — a Next.js (App Router) app that gives Twitch broadcasters a moderation dashboard and a browser-source overlay for OBS. It reads live Twitch chat via `tmi.js` directly in the browser (no backend chat relay), lets a broadcaster/moderator push a chat message to the on-stream overlay, and optionally overlays KaraFun "now playing" / queue widgets and runs a karaoke request flow.

The backend is a **self-hosted Supabase stack** (Postgres + GoTrue + PostgREST + Realtime behind an Envoy gateway, deployed with Dokploy; see `supabase/`). Postgres holds all state and Supabase Realtime (`postgres_changes`) is the transport between dashboard, overlay and relay — there is no websocket server of our own. A separate small Node service in `relay/` holds the KaraFun socket (see below). The app was migrated from Firebase/Firestore in late 2026; the old stack is fully removed and there is **no way back** to it, so schema/RLS changes must be forward-safe.

Branding note: the product is going to be renamed WidgetPunk (separate task, not done yet) — don't rename things opportunistically.

## Commands

```bash
npm run dev      # start Next.js dev server (localhost:3000)
npm run build    # production build
npm run start    # run production build
npm run lint     # eslint (flat config, eslint-config-next core-web-vitals)
```

There is no test suite/runner configured in this repo. CI (`.github/workflows/node.js.yml`) runs `npm ci`, `npm run build`, then `npm run lint` on every push/PR to `main`. `.github/workflows/build.yml` runs a SonarQube scan on push to `main`.

The relay (`relay/`) is its own package with its own `package.json`; see `relay/README.md` for local dev and deployment.

## Deployment

- **App**: Vercel, auto-deploys `main` (production, `overlay.sandschi.xyz`) and `Beta` (`betaoverlay.sandschi.xyz`). Env vars live in Vercel.
- **Supabase**: `supabase/docker-compose.yml` deployed as a Dokploy compose service (domain `base.sandschi.xyz`). The `db` service uses a **named volume** (`db-data`) — never switch it back to a bind mount inside the git checkout, that wiped the database repeatedly. Schema is applied manually (see below), never auto-applied on deploy.
- **Relay**: two Dokploy apps built from `relay/Dockerfile` — "KaraFun Relay" (branch `main`) and "KaraFun Relay (Beta)" (branch `Beta`). Both connect to the **same** database and compete for the same per-user advisory lock, so whichever holds it serves production; that's by design, not a bug.
- Ship work via a branch + PR (never push straight to `main`); CodeRabbit reviews PRs.

## Database (`supabase/schema/`)

Numbered SQL files, applied manually in order (there's no migration runner). Run SQL against the live DB with `POST https://base.sandschi.xyz/pg/query` (pg-meta behind the gateway, service-role key in `apikey`/`Authorization`). Always read the file and the live state first; every statement should be safe to re-run or be verified afterwards.

- `0001_schema.sql` — tables: `users`, `settings`, `private_config`, `private_twitch_tokens`, `history`, `message_queue`, `active_message`, `suggestions`, `online`, `permissions`, `karaoke_requests`, `karafun_relay`, `karafun_commands`, `karafun_state`, `overlay_triggers`.
- `0002_rls.sql` + later `0007`–`0009` — Row Level Security. **The overlay is unauthenticated by design** (OBS can't do OAuth): `settings`, `active_message`, `online`, `overlay_triggers`, `karafun_state` are deliberately readable by the `anon` role. Don't "tighten" these without understanding the overlay depends on it. Column-level `grant`s matter here — check them, not just the policies.
- `0003_cron.sql` — pg_cron jobs: karaoke-request expiry and active-message expiry (every minute, the latter with a trigger that promotes the next queued message), plus daily 30-day cleanups of `history`, `karaoke_requests`, and the chat pipeline (`suggestions`, `message_queue`, stale `active_message`). Rows older than 30 days are deleted once a day (03:00), so `history` can briefly hold slightly older rows between runs.
- `0004_realtime.sql` / `0005`/`0006` — Realtime publication membership, constraint fixes, RPCs.
- `0010_karafun_link_state.sql` — `karafun_state.link_state` (idle/connecting/live/gave_up); apply before deploying a relay that writes it.
- `0007_master_admin_bootstrap.sql` — lets the master admin's very first login create its own rows under RLS.

## Architecture

### Two client surfaces, one database
- **Dashboard** (`src/app/dashboard/page.js` and `src/components/dashboard-shell/`): the broadcaster/mod-facing app. Connects to Twitch chat client-side with `tmi.js`, renders it live, and lets a mod click a message to "send to overlay" (writes `active_message`). Data hooks live in `src/hooks/` (`useChatData`, `useSettingsData`, `useKaraFunData`, `useKaraokeData`, …).
- **Overlay** (`src/app/overlay/[userId]/page.js`): the OBS browser source. No auth — a public read-only view keyed by `userId` in the URL. It reads `settings`, `active_message`, `overlay_triggers` and `karafun_state` with the anon key and subscribes to them via Realtime `postgres_changes`. Realtime has no initial-snapshot replay, so the overlay does a select first and then subscribes.

### Auth & roles
- Sign-in is Twitch via Supabase Auth (GoTrue's built-in Twitch provider), **redirect flow** (not a popup), in `src/context/AuthContext.js`, with `signInWithOAuth` requesting `chat:read chat:edit channel:read:redemptions moderator:read:chatters`. The redirect URI `https://base.sandschi.xyz/auth/v1/callback` must be registered on the Twitch developer app; the site URLs must be in GoTrue's `GOTRUE_URI_ALLOW_LIST`.
- Every new broadcaster signup starts in `status: 'waiting'` and must be approved from the Broadcasters admin tab before their dashboard unlocks (`BroadcastersPane`, and the `broadcasterStatus` gating in `dashboard/page.js`). The master admin is auto-approved.
- **Master admin** is identified by Twitch's numeric user ID (`MASTER_ADMIN_TWITCH_ID` in `src/lib/masterAdmin.js`), not by a display name. The JWT claim `app_metadata.is_master_admin` is set by `/api/set-admin-claim` (service role) from the Twitch identity. `MASTER_ADMIN_UID` is a hardcoded UUID fallback that exists in two places — `src/lib/masterAdmin.js` and `relay/src/commandProcessor.js` — and both must be updated if the master admin's Supabase user is ever recreated (this happened once already).
- Roles: `broadcaster` (full access to own dashboard), `mod` (invited via `?host={broadcasterUid}`, needs an approved `permissions` row), `viewer` (read-only chat + "suggestion mode" instead of direct send).
- The user's Twitch OAuth token is stored AES-256-GCM-encrypted (`src/lib/tokenCrypto.js`, key `TWITCH_TOKEN_ENCRYPTION_KEY`) in `private_twitch_tokens`, which the client can't touch at all — only `/api/twitch-token` (service role) reads/writes it.

### API routes (`src/app/api/`)
- `delete-account` — self-service deletion. Revokes the Twitch grant (best-effort), then deletes the `auth.users` row; **FK cascades remove everything else** (including cross-channel `permissions`/`online` rows). The master admin is blocked from self-deleting. A returning user gets a new account and re-enters the approval queue.
- `overlay/[userId]` — remote-control GET endpoint for OBS/Stream Deck, e.g. `?action=toggle-karafun-queue&token=...`. Auth is a per-user `apiToken` (in `private_config`) compared with `crypto.timingSafeEqual`, not a Supabase session. Follow the existing pattern when adding actions: validate `userId`/`token`/`action`, mutate, emit a PostHog event via `captureEvent`, return `{ success, action, state? }`.
- `karafun/[userId]/command` — authorizes a dashboard user (role/turn/ownership logic in `src/lib/karafunCommands.js`) and inserts a row into `karafun_commands` for the relay to execute.
- `set-admin-claim`, `twitch-token`, `notify-signup` (Discord webhook on new signup), `changelog`, `status` (Uptime Kuma badge proxy).
- Server code uses `src/lib/supabase-admin.js` (service role); browser code uses `src/lib/supabase.js` (anon key + user session).

### KaraFun integration (relay)
KaraFun's party socket.io endpoint (`https://www.karafun.com`, `socket.io-client` v2) is **no longer** connected from the browser. The relay (`relay/src/`) does it: `partyManager.js` discovers broadcasters who are currently online (a fresh `online` presence row) and have KaraFun enabled with a party ID, `lease.js` takes a Postgres advisory lock per user (via the Supavisor pooler, session mode) so only one relay instance serves a party, `karafunConnection.js` mirrors party state into `karafun_state`, and `commandProcessor.js` executes rows from `karafun_commands` (add/play/pause/…) that the dashboard queued. `autoSort.js` implements the optional queue auto-sort. Consequence: **if nobody has the dashboard open, no relay lease exists** — that's expected. The relay does not hammer KaraFun: after a failed attempt it retries with growing delays (5/10/20/40/60 s) and then **gives up** (`karafun_state.link_state = 'gave_up'`, dashboard shows "KaraFun paused" + a "Reconnect KaraFun" button that queues a `reconnect` command); it only connects while **Karaoke mode (Settings) AND the KaraFun connection switch (KaraFun tab) are on**, a Party ID is saved, and the **broadcaster's own** dashboard heartbeat is fresh (mods/viewers don't count); it closes the connection as soon as either switch is off or presence has lapsed, and reacts within seconds to settings/presence changes via Realtime. Design background (historical, Firestore-era wording): `docs/karafun-relay-design.md`.

Overlay theme variants (cyberpunk, comic, retro, glass, neon, etc.) are defined inline in `overlay/[userId]/page.js` via `getKaraFunThemeStyles()`/`bubbleStyles` and must stay in sync if adding a new theme option in Settings.

### Emotes (`src/lib/emote-engine.js`)
Client-side fetch + merge of Twitch native emotes (from `tmi.js` tags) plus 7TV/BTTV/FFZ global and per-channel emotes, called directly against those providers' public APIs from the browser (no backend proxy). Results are cached module-level (`globalEmotesCache`, `failedIds`) for the life of the page.

### Images
`next.config.mjs` allowlists remote image hosts via `images.remotePatterns` (Twitch CDN, DiceBear default avatars, 7TV/BTTV/FFZ emote CDNs). Adding a new external image/emote source requires adding its hostname here or `next/image` will refuse to load it.

## Environment variables

App (Vercel): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TWITCH_TOKEN_ENCRYPTION_KEY`, `NEXT_PUBLIC_TWITCH_CLIENT_ID`, `DISCORD_WEBHOOK_URL`, `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`.
Relay (Dokploy): `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_HOST/PORT/USER/PASSWORD/NAME/SSL` (pooler, session mode), `HOSTNAME` (instance label only).

## Known gaps

Tracked as GitHub issues: broken karaoke duet requests (#38), privacy policy vs. stored Twitch emails (#39), YouTube/Kick login and chat (#32–#35).
