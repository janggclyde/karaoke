# Platinum Fam Videoke — Classic Filipino Karaoke

A local Wi-Fi classic 2000s Platinum / Megapro-style Filipino karaoke app built for family gatherings.

## Features
- **Classic TV Screen (`/tv`)**:
  - Bold outlined green/yellow Platinum OSD overlays (`RES:`, `NEXT:`, live `[ 1 0 0 0 1 ]` digit entry box).
  - **Live Classic English Female Digit Voiceover** (`"Zero... One... Two..."`, `"Song Reserved"`, `"Invalid Song Number"`, `"Already Reserved"`) played right over the TV speakers as family members punch numbers on their phones!
  - Prominent scannable **QR code** on the scenic Idle screen, shrinking to a compact top-right corner badge during songs (toggleable with `Q`, never blocks bottom-third lyrics).
  - Classic animated **Post-Song Scoring Screen** with brass fanfare, applause, cheesy Platinum remarks, optional PC-mic activity toggle, and **Tonight's Hall of Fame**.
  - Optional **Idle Lounge BGM** & custom scenic backdrops (`backgrounds/`).
- **Mobile QR Songbook & Keypad (`/remote`)**:
  - Strict read-only **16,000+ song digital songbook binder** on top (instant search, category tabs, A–Z index tabs, smooth virtualized scrolling) + Queue viewer tab.
  - Fixed physical-style **Number Keypad** (`0–9`, `CLR`, `DEL`, `RESERVE`) docked directly below with retro green LCD song preview and optional remembered Singer Name.
  - Strictly Reserve-only on phones (no accidental skips!).
- **Host Control & Song Manager (`/host` + `H` drawer on `/tv`)**:
  - Play/Pause, Skip, Finish & Score, Replay, Volume, First Reserve (priority jump), Reorder/Remove queue.
  - Party Soundboard SFX: **Palakpak (Applause)** `[F1]`, **Cheer!** `[F2]`, **Drumroll** `[F3]`, **Airhorn** `[F4]`.
  - **Hybrid Library**: 16,000+ real no-intro/no-outro YouTube karaoke songs with automatic embed-failure self-healing + drop `.mp4`/`.webm`/`.mkv` videos into `songs/` for 100% offline, ad-free `90xxx` local playback.

## Quick Start (Local Wi-Fi PC + Offline MP4s)
Double-click **`start-karaoke.bat`**, or run in a terminal:
```powershell
pnpm build
pnpm start
```
Then open:
- **TV Screen**: `http://localhost:3456/tv` (click once to unlock audio, press `F` for fullscreen)
- **Host Dashboard**: `http://localhost:3456/host`
- **Family Phones**: Scan the QR code displayed on the TV!

## Cloud Deployment (Vercel + Free Supabase Realtime)
Works over any Wi-Fi or mobile data with all 16,000+ YouTube karaoke songs bundled in `public/catalog.json` — **zero SQL tables needed**:
1. Create a free project at [supabase.com](https://supabase.com) and copy your **Project URL** and **Anon Public Key** (*Project Settings → API*).
2. In your Vercel project → **Settings → Environment Variables**, add:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
3. Redeploy on Vercel. Open `/tv` on your TV (it creates a 4-letter Room Code & QR), then let family members scan the QR from any phone!

## TV Keyboard Shortcuts
- `0–9` + `Enter` — Punch a 5-digit song number directly on the host PC
- `Space` — Play / Pause
- `N` — Skip to Next Song
- `R` — Replay current song
- `Q` — Toggle Corner QR badge during songs
- `H` — Toggle Hidden Host Drawer
- `F` — Toggle Fullscreen
- `F1` / `F2` / `F3` / `F4` — Applause / Cheer / Drumroll / Airhorn
