# AGENTS.md — Platinum Fam Videoke

Classic 2000s Platinum / Megapro Filipino Karaoke web app with dual **Local Wi-Fi PC** + **Vercel/Supabase Cloud** runtime.

## Quick Commands
- `pnpm dev` — Run Express server (`:3456`) + Vite dev server (`:5173`) concurrently
- `pnpm build` — Build frontend bundle into `dist/` (copies `public/catalog.json` & `public/audio/*.wav`)
- `pnpm start` — Run production Express + Socket.IO server on port `3456` (serves `dist/` + local MP4s)
- `pnpm typecheck` — Strict TypeScript check across `src`, `shared`, `server`, `scripts`, `api`
- `pnpm harvest` — Harvest real YouTube karaoke channels into `data/karaoke.db`
- `pnpm harvest:2000s` — Harvest +5,000 Filipino (2000s & Modern Era) + +5,000 International (2000s) verified clean no-intro/no-outro karaoke songs
- `pnpm revisit-videos` — Audit all DB YouTube videos (oEmbed + SponsorBlock) and upgrade intro/outro or non-embeddable videos to clean no-intro/no-outro sources
- `pnpm export-catalog` — Export SQLite YouTube songs to compact `public/catalog.json` for Vercel
- `start-karaoke.bat` — Windows 1-click launcher (starts `:3456` and opens `/tv` & `/host`)

## Architecture Map
- `shared/types.ts` — Shared domain types (`Song`, `QueueItem`, `KaraokeState`, `VocalTelemetry`, `ScoreBreakdown`, etc.)
- `shared/scoring.ts` — Unified deterministic vocal scoring & fallback classic curve shared by Local and Cloud engines
- `server/` — Local PC backend (Node v24 built-in `node:sqlite`, Express 5, Socket.IO, no native addons):
  - `server/index.ts` — Port `3456` (avoid `3000`), REST APIs, `/media/*` Range streaming, Socket.IO
  - `server/db.ts` — `data/karaoke.db` (WAL mode, 5-digit codes: `10xxx` OPM, `20xxx` OPM Rock, `30xxx` English Classics, `40xxx` Pop/Duets, `50xxx` 80s/90s, `90xxx` Local MP4)
  - `server/state.ts` — Authoritative local engine (queue, 5s digit-entry voiceover lock, scoring, auto-heal)
  - `server/youtube.ts` — `yt-search` wrapper, strict no-intro/no-outro + embeddable karaoke ranking, SponsorBlock check, title/artist cleaner, auto-heal
  - `server/localScanner.ts` — Watches `songs/` (`90xxx` offline MP4s) & `backgrounds/`
- `api/` — Vercel Serverless Functions (`/api/youtube-search`, `/api/youtube-info`, `/api/youtube-playlist`, `/api/youtube-heal`)
- `src/` — React 19 + Vite 6 + Tailwind v4 SPA (`/` Home, `/tv` TV Player, `/remote` Mobile QR Songbook+Keypad, `/host` Host Dashboard):
  - `src/lib/socket.ts` — Unified `KaraokeTransport` switching automatically between Local Socket.IO and Vercel/Supabase Realtime Broadcast
  - `src/lib/cloudEngine.ts` — Browser-hosted TV room engine for Vercel (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, zero SQL tables required)
  - `src/lib/soundEngine.ts` — Preloaded `/audio/*.wav` Platinum female digit voiceover queue, Web Audio SFX (score roll ticks, fanfare, applause, cheer, drumroll, airhorn, lounge BGM)
  - `src/lib/vocalAnalyzer.ts` — Real-time Web Audio vocal band-pass + `pitchy` (McLeod Pitch Method Hz/clarity/cent accuracy) + `meyda` (RMS/spectral flatness/chroma diatonic key consistency) analyzer streaming `tv:mic-telemetry` (on `/tv` or auto-activated on singer's `/remote` phone)
  - `src/lib/webrtcMic.ts` — Mode B (`phone_amp`) WebRTC low-latency wireless phone mic sender & TV vocal EQ + compressor + classic videoke slapback echo receiver
  - `src/lib/catalogStore.ts` — Compact `/catalog.json` decoder + custom song overlay
  - `src/components/tv/` — `VideoPlayer` (direct fullscreen YouTube IFrame + HTML5 `<video>`), `TvIdleScreen`, `TvOsdOverlay`, `TvScoreScreen`, `TvHostDrawer`
  - `src/components/remote/` — Minimalist read-only virtualized `SongbookList` (single slim search bar, no system title or genre filters to maximize song space) + docked tactile `NumberKeypad` (strictly Reserve-only, live TV digit voiceover)
  - `src/components/host/` — `PlaybackPanel`, `QueuePanel`, `SoundboardPanel`, `SongManagerPanel`

## Important Conventions & Gotchas
- **Env vars**: Use `SUPABASE_URL` and `SUPABASE_ANON_KEY` (NO `VITE_` prefix). `vite.config.ts` injects ONLY those two public keys via `define` so server secrets can never leak.
- **Direct YouTube Video Playback (No Sync/Custom Lyrics Mode)**: `/tv` plays the YouTube karaoke video (or local MP4) directly fullscreen with its native karaoke visuals and lyrics. Do not overlay custom synced lyrics or hide the active YouTube video.
- **Strict No-Intro / No-Outro YouTube Sourcing**: Prioritize embeddable (`oEmbed 200`), zero-intro/zero-outro karaoke channels (e.g. Zoom Karaoke, Stingray, CoversPH, CC Karaoke) and check SponsorBlock (`intro`, `outro`, `selfpromo`, `interaction`, `music_offtopic`) to deprioritize or replace videos with channel bumpers or long subscribe outros.
- **Express 5 catch-all**: Uses `/{*splat}` (not `*`).
- **Windows shell**: PowerShell 5.1 (no `&&`; use `;` + `$LASTEXITCODE`). Built-in `node:sqlite` requires Node 22.5+/24+.
- **pnpm 12**: `pnpm-workspace.yaml` has `allowBuilds: { esbuild: true }`.
