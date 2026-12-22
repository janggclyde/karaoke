-- OPTIONAL Supabase Postgres Persistence for Platinum Fam Videoke
-- Note: The app works immediately on Vercel WITHOUT running this SQL
-- (using Supabase Realtime Broadcast + TV browser localStorage).
-- Run this script in Supabase -> SQL Editor if you want custom lyrics
-- and per-song timing offsets shared permanently across all TVs/browsers!

CREATE TABLE IF NOT EXISTS public.song_lyrics (
  song_id INTEGER PRIMARY KEY,
  lrc_text TEXT,
  offset_ms INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'custom',
  track_duration_sec INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.song_lyrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read song_lyrics" ON public.song_lyrics;
CREATE POLICY "Allow public read song_lyrics"
  ON public.song_lyrics
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Allow public upsert song_lyrics" ON public.song_lyrics;
CREATE POLICY "Allow public upsert song_lyrics"
  ON public.song_lyrics
  FOR INSERT
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public update song_lyrics" ON public.song_lyrics;
CREATE POLICY "Allow public update song_lyrics"
  ON public.song_lyrics
  FOR UPDATE
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public delete song_lyrics" ON public.song_lyrics;
CREATE POLICY "Allow public delete song_lyrics"
  ON public.song_lyrics
  FOR DELETE
  USING (true);
