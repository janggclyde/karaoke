import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Music2,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import type { LyricVoice, Song, SongLyricsRecord } from '../../../shared/types';
import { formatLrcTime, parseLrc, serializeLrc } from '../../../shared/lrc';
import { isCloudMode } from '../../lib/cloudEngine';
import { loadCloudLyrics } from '../../lib/lyricsStore';
import type { KaraokeTransport } from '../../lib/socket';

interface YTStudioPlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (sec: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  destroy: () => void;
}

let studioYtReady: Promise<void> | null = null;
function ensureYtApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (studioYtReady) return studioYtReady;
  studioYtReady = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  });
  return studioYtReady;
}

interface LyricsStudioModalProps {
  song: Song;
  socket: KaraokeTransport;
  onClose: () => void;
}

export function LyricsStudioModal({ song, socket, onClose }: LyricsStudioModalProps) {
  const cloud = isCloudMode();
  const [mode, setMode] = useState<'edit' | 'tap'>('edit');
  const [lrcText, setLrcText] = useState('');
  const [offsetMs, setOffsetMs] = useState(0);
  const [sourceLabel, setSourceLabel] = useState<string>('none');
  const [loading, setLoading] = useState(true);
  const [fetchingApi, setFetchingApi] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Tap-to-Sync Studio state
  const [plainLinesText, setPlainLinesText] = useState('');
  const [tapLines, setTapLines] = useState<Array<{ text: string; voice: LyricVoice; timeMs: number | null }>>([]);
  const [tapCursor, setTapCursor] = useState(0);
  const [tapActive, setTapActive] = useState(false);
  const [clockMs, setClockMs] = useState(0);

  const ytMountRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTStudioPlayer | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const showNotice = (ok: boolean, text: string) => {
    setNotice({ ok, text });
    window.setTimeout(() => setNotice(null), 4000);
  };

  // Load existing saved/cached lyrics
  useEffect(() => {
    let active = true;
    setLoading(true);

    const load = async () => {
      try {
        if (cloud) {
          const rec = await loadCloudLyrics(song.id);
          if (!active) return;
          if (rec) {
            setLrcText(rec.lrcText ?? '');
            setOffsetMs(rec.offsetMs ?? 0);
            setSourceLabel(rec.source);
          }
        } else {
          const res = await fetch(`/api/songs/${song.id}/lyrics`);
          const data = (await res.json()) as { lyrics?: SongLyricsRecord };
          if (!active) return;
          if (data.lyrics) {
            setLrcText(data.lyrics.lrcText ?? '');
            setOffsetMs(data.lyrics.offsetMs ?? 0);
            setSourceLabel(data.lyrics.source);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [song.id, cloud]);

  // Mount preview YouTube player when Tap-to-Sync tab is open
  useEffect(() => {
    if (mode !== 'tap' || song.sourceType !== 'youtube' || !song.youtubeId) return;
    let cancelled = false;

    const mount = async () => {
      await ensureYtApi();
      if (cancelled || !ytMountRef.current || !window.YT?.Player) return;
      const node = document.createElement('div');
      node.style.width = '100%';
      node.style.height = '100%';
      ytMountRef.current.innerHTML = '';
      ytMountRef.current.appendChild(node);

      ytPlayerRef.current = new window.YT.Player(node, {
        videoId: song.youtubeId,
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 0, controls: 1, modestbranding: 1, rel: 0 },
      }) as unknown as YTStudioPlayer;
    };
    void mount();

    return () => {
      cancelled = true;
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      ytPlayerRef.current = null;
    };
  }, [mode, song.sourceType, song.youtubeId]);

  const getPlayerTimeMs = (): number => {
    if (song.sourceType === 'youtube' && ytPlayerRef.current) {
      try {
        return Math.round((ytPlayerRef.current.getCurrentTime() || 0) * 1000);
      } catch {
        return 0;
      }
    }
    if (localVideoRef.current) {
      return Math.round((localVideoRef.current.currentTime || 0) * 1000);
    }
    return 0;
  };

  // Update studio clock readout while Tap-to-Sync tab is open
  useEffect(() => {
    if (mode !== 'tap') return;
    const id = window.setInterval(() => setClockMs(getPlayerTimeMs()), 80);
    return () => clearInterval(id);
  }, [mode]);

  const handleFetchFromLrclib = async () => {
    setFetchingApi(true);
    try {
      const qs = new URLSearchParams({
        title: song.title,
        artist: song.artist,
        ...(song.durationSec ? { duration: String(song.durationSec) } : {}),
      });
      const res = await fetch(`/api/lyrics?${qs.toString()}`);
      const data = (await res.json()) as { ok?: boolean; lrcText?: string | null };
      if (data.ok && data.lrcText) {
        setLrcText(data.lrcText);
        setSourceLabel('lrclib');
        showNotice(true, 'Fetched synced lyrics from LRCLIB! Review or click Save.');
      } else {
        showNotice(
          false,
          'LRCLIB had no synced lyrics for this song — paste plain lyrics in Tap-to-Sync or upload a .lrc file!'
        );
      }
    } catch {
      showNotice(false, 'Could not reach LRCLIB API');
    } finally {
      setFetchingApi(false);
    }
  };

  const handleFileUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      setLrcText(text);
      setSourceLabel('custom');
      showNotice(true, `Loaded ${file.name} (${parseLrc(text).length} timed lines)`);
    };
    reader.readAsText(file);
  };

  const handleSave = async (overrideLrc?: string, overrideOffset?: number) => {
    const finalLrc = (overrideLrc !== undefined ? overrideLrc : lrcText).trim();
    const finalOffset = overrideOffset !== undefined ? overrideOffset : offsetMs;
    const parsedCount = parseLrc(finalLrc).length;

    if (finalLrc && parsedCount === 0) {
      showNotice(
        false,
        'No [mm:ss.xx] timestamps found! Use the Tap-to-Sync tab to add timestamps to plain lyrics.'
      );
      return;
    }

    setSaving(true);
    try {
      if (cloud) {
        socket.emit('host:cloud-save-lyrics', {
          songId: song.id,
          lrcText: finalLrc || null,
          offsetMs: finalOffset,
          reset: false,
        });
        setSourceLabel(finalLrc ? 'custom' : 'none');
        showNotice(
          true,
          finalLrc
            ? `Saved custom lyrics (${parsedCount} lines)! Classic Scenic Mode active.`
            : 'Cleared lyrics — will show original YouTube video.'
        );
      } else {
        const res = await fetch(`/api/songs/${song.id}/lyrics`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lrcText: finalLrc || null,
            offsetMs: finalOffset,
            source: finalLrc ? 'custom' : 'none',
          }),
        });
        if (!res.ok) throw new Error('Save failed');
        setSourceLabel(finalLrc ? 'custom' : 'none');
        showNotice(
          true,
          finalLrc
            ? `Saved custom lyrics (${parsedCount} lines) to SQLite!`
            : 'Cleared lyrics — will fall back to original YouTube video.'
        );
      }
    } catch {
      showNotice(false, 'Failed to save lyrics');
    } finally {
      setSaving(false);
    }
  };

  const handleResetToAuto = async () => {
    setSaving(true);
    try {
      if (cloud) {
        socket.emit('host:cloud-save-lyrics', { songId: song.id, reset: true });
      } else {
        await fetch(`/api/songs/${song.id}/lyrics`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lrcText: null, offsetMs: 0, source: null }),
        });
      }
      setLrcText('');
      setOffsetMs(0);
      setSourceLabel('none');
      showNotice(true, 'Reset to auto-detect (will auto-fetch LRCLIB or fall back to YouTube video).');
    } finally {
      setSaving(false);
    }
  };

  // Prepare plain text for Tap-to-Sync when switching to Tap tab
  const openTapTab = () => {
    if (!plainLinesText.trim() && lrcText.trim()) {
      const stripped = lrcText
        .split('\n')
        .map((line) => line.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim())
        .filter(Boolean)
        .join('\n');
      setPlainLinesText(stripped);
    }
    setMode('tap');
  };

  const startTapSession = () => {
    const rawLines = plainLinesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length === 0) {
      showNotice(false, 'Paste at least one line of lyrics first!');
      return;
    }

    const prepared = rawLines.map((line) => {
      const vm = line.match(/^\[(M|F|D)\]\s*(.+)$/i);
      if (vm) {
        return {
          voice: vm[1].toUpperCase() as LyricVoice,
          text: vm[2].trim(),
          timeMs: null,
        };
      }
      return { voice: 'D' as LyricVoice, text: line, timeMs: null };
    });

    setTapLines(prepared);
    setTapCursor(0);
    setTapActive(true);

    if (song.sourceType === 'youtube' && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.seekTo(0, true);
        ytPlayerRef.current.playVideo();
      } catch {
        // ignore
      }
    } else if (localVideoRef.current) {
      localVideoRef.current.currentTime = 0;
      localVideoRef.current.play().catch(() => {});
    }
  };

  const stampCurrentLine = () => {
    if (!tapActive || tapCursor >= tapLines.length) return;
    const t = getPlayerTimeMs();
    setTapLines((prev) =>
      prev.map((item, idx) => (idx === tapCursor ? { ...item, timeMs: t } : item))
    );
    const nextIdx = tapCursor + 1;
    setTapCursor(nextIdx);
    if (nextIdx >= tapLines.length) {
      setTapActive(false);
    }
  };

  const undoLastStamp = () => {
    if (tapCursor <= 0) return;
    const prevIdx = tapCursor - 1;
    setTapLines((prev) =>
      prev.map((item, idx) => (idx === prevIdx ? { ...item, timeMs: null } : item))
    );
    setTapCursor(prevIdx);
    setTapActive(true);
  };

  // Spacebar triggers stamp during active Tap-to-Sync!
  useEffect(() => {
    if (!tapActive || mode !== 'tap') return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        stampCurrentLine();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        undoLastStamp();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tapActive, mode, tapCursor, tapLines]);

  const applyTapToLrc = async () => {
    const stamped = tapLines.filter((l) => l.timeMs !== null) as Array<{
      text: string;
      voice: LyricVoice;
      timeMs: number;
    }>;
    if (stamped.length === 0) {
      showNotice(false, 'Tap at least one line first!');
      return;
    }
    const generated = serializeLrc(stamped);
    setLrcText(generated);
    setOffsetMs(0);
    setMode('edit');
    await handleSave(generated, 0);
  };

  const parsedPreviewCount = parseLrc(lrcText).length;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-950 border-2 border-yellow-400/75 rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl text-white">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-osd text-lg font-bold text-yellow-300 tracking-wider">
              <Music2 className="w-5 h-5" />
              LYRICS &amp; TAP-TO-SYNC STUDIO
            </div>
            <div className="text-xs text-slate-300 truncate">
              <span className="font-lcd text-cyan-300 mr-1.5">#{song.code}</span>
              {song.title} — {song.artist}{' '}
              <span className="text-slate-500 ml-1">({sourceLabel.toUpperCase()})</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setMode('edit')}
              className={`px-3 py-1.5 rounded-lg text-xs font-osd font-bold ${
                mode === 'edit' ? 'bg-yellow-400 text-black' : 'bg-slate-800 text-slate-300'
              }`}
            >
              LRC EDITOR
            </button>
            <button
              onClick={openTapTab}
              className={`px-3 py-1.5 rounded-lg text-xs font-osd font-bold flex items-center gap-1 ${
                mode === 'tap' ? 'bg-lime-400 text-black' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> TAP-TO-SYNC
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto karaoke-scroll p-5 space-y-4">
          {notice && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold ${
                notice.ok
                  ? 'bg-emerald-950/80 border-emerald-400/60 text-emerald-200'
                  : 'bg-rose-950/80 border-rose-400/60 text-rose-200'
              }`}
            >
              {notice.text}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-slate-400 text-sm">Loading lyrics...</div>
          ) : mode === 'edit' ? (
            <div className="space-y-4">
              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => void handleFetchFromLrclib()}
                    disabled={fetchingApi}
                    className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-osd font-bold flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {fetchingApi ? 'FETCHING...' : 'AUTO-FETCH LRCLIB'}
                  </button>

                  <label className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-osd font-bold flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    UPLOAD .LRC FILE
                    <input
                      type="file"
                      accept=".lrc,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleFileUpload(f);
                      }}
                    />
                  </label>
                </div>

                {/* Timing Offset Controls */}
                <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-xs">
                  <span className="text-slate-400 font-osd">SYNC OFFSET:</span>
                  <button
                    onClick={() => setOffsetMs((v) => v - 500)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-yellow-300 font-lcd"
                  >
                    -0.5s
                  </button>
                  <span className="font-lcd font-bold text-lime-300 min-w-[56px] text-center">
                    {offsetMs >= 0 ? `+${(offsetMs / 1000).toFixed(1)}s` : `${(offsetMs / 1000).toFixed(1)}s`}
                  </span>
                  <button
                    onClick={() => setOffsetMs((v) => v + 500)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-yellow-300 font-lcd"
                  >
                    +0.5s
                  </button>
                  {offsetMs !== 0 && (
                    <button
                      onClick={() => setOffsetMs(0)}
                      className="text-slate-400 hover:text-white ml-1"
                      title="Reset to 0.0s"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="text-[11px] text-slate-400">
                Format: <code className="text-yellow-300">[00:18.50] Your lyric line</code> •
                Optional duet colors:{' '}
                <code className="text-cyan-300">[M]</code> Male (Blue),{' '}
                <code className="text-pink-300">[F]</code> Female (Pink),{' '}
                <code className="text-yellow-300">[D]</code> Duet (Gold) • Parsed:{' '}
                <strong className="text-lime-300">{parsedPreviewCount} timed lines</strong>
              </div>

              <textarea
                rows={13}
                value={lrcText}
                onChange={(e) => setLrcText(e.target.value)}
                placeholder={`[00:14.20] And now, the end is near\n[00:19.50] And so I face the final curtain\n[00:25.10] [M] My friend, I'll say it clear`}
                className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3.5 font-lcd text-xs text-slate-100 leading-relaxed focus:border-yellow-400 outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  onClick={() => void handleResetToAuto()}
                  disabled={saving}
                  className="px-3 py-2 rounded-xl bg-rose-950/70 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-xs font-osd font-bold flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" /> RESET TO AUTO / YOUTUBE VIDEO
                </button>

                <button
                  onClick={() => void handleSave()}
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-lime-400 hover:bg-lime-300 text-black font-osd font-extrabold text-xs tracking-wider flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'SAVING...' : 'SAVE CUSTOM LYRICS'}
                </button>
              </div>
            </div>
          ) : (
            /* TAB 2: INTERACTIVE TAP-TO-SYNC STUDIO */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Embedded Song Player + Tap Button */}
              <div className="lg:col-span-6 space-y-3">
                <div className="aspect-video w-full rounded-xl overflow-hidden bg-black border border-slate-700">
                  {song.sourceType === 'youtube' ? (
                    <div ref={ytMountRef} className="w-full h-full" />
                  ) : (
                    <video
                      ref={localVideoRef}
                      src={song.localPath ? `/media/${encodeURI(song.localPath)}` : ''}
                      controls
                      className="w-full h-full"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2">
                  <span className="text-xs font-osd text-slate-400 uppercase">VIDEO TIME</span>
                  <span className="font-lcd text-xl font-extrabold text-lime-300">
                    {formatLrcTime(clockMs)}
                  </span>
                </div>

                {!tapActive && tapLines.length === 0 ? (
                  <button
                    onClick={startTapSession}
                    className="w-full py-3.5 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-black font-osd font-extrabold text-sm tracking-wider flex items-center justify-center gap-2"
                  >
                    <Play className="w-5 h-5" /> START TAP-TO-SYNC FROM 00:00
                  </button>
                ) : (
                  <div className="space-y-2.5">
                    <div className="bg-blue-950/90 border-2 border-yellow-400 rounded-xl p-4 text-center">
                      <div className="text-[11px] font-osd text-cyan-300 uppercase tracking-widest">
                        {tapCursor < tapLines.length
                          ? `NEXT LINE TO STAMP (${tapCursor + 1}/${tapLines.length})`
                          : 'ALL LINES STAMPED!'}
                      </div>
                      <div className="text-lg font-bold text-yellow-300 mt-1 min-h-[28px]">
                        {tapLines[tapCursor]?.text ?? '✓ Ready to Save!'}
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        disabled={!tapActive || tapCursor >= tapLines.length}
                        onClick={stampCurrentLine}
                        className="flex-1 py-4 rounded-xl bg-lime-400 hover:bg-lime-300 disabled:opacity-40 text-black font-osd font-extrabold text-base tracking-wider active:scale-95 transition-transform"
                      >
                        TAP ON LINE START [SPACE]
                      </button>
                      <button
                        disabled={tapCursor === 0}
                        onClick={undoLastStamp}
                        title="Undo last tap (Backspace)"
                        className="px-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-amber-300"
                      >
                        <Undo2 className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={startTapSession}
                        className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-osd font-bold text-slate-200"
                      >
                        RESTART
                      </button>
                      <button
                        onClick={() => void applyTapToLrc()}
                        className="flex-1 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-osd font-extrabold text-xs tracking-wider flex items-center justify-center gap-1.5"
                      >
                        <Check className="w-4 h-4" /> APPLY &amp; SAVE SYNCED LYRICS
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Plain Lyrics Paste OR Live Stamped Line List */}
              <div className="lg:col-span-6 space-y-2">
                {tapLines.length === 0 ? (
                  <>
                    <div className="text-xs font-osd text-cyan-300 uppercase tracking-wider">
                      1. Paste Plain Lyrics (One Line Per Lyric)
                    </div>
                    <textarea
                      rows={15}
                      value={plainLinesText}
                      onChange={(e) => setPlainLinesText(e.target.value)}
                      placeholder={`Paste plain song lyrics here...\nOne singing line per row.\nOptional duet prefix: [M] or [F]`}
                      className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-xs text-slate-100 leading-relaxed focus:border-yellow-400 outline-none"
                    />
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-osd text-cyan-300 uppercase tracking-wider">
                        Stamped Timeline ({tapCursor}/{tapLines.length})
                      </span>
                      <button
                        onClick={() => {
                          setTapLines([]);
                          setTapActive(false);
                          setTapCursor(0);
                        }}
                        className="text-xs text-slate-400 hover:text-white"
                      >
                        Edit Plain Text
                      </button>
                    </div>
                    <div className="h-[340px] overflow-y-auto karaoke-scroll rounded-xl border border-slate-800 bg-slate-900/80 divide-y divide-slate-800/80">
                      {tapLines.map((item, idx) => (
                        <div
                          key={idx}
                          className={`px-3 py-2 text-xs flex items-center gap-2.5 ${
                            idx === tapCursor
                              ? 'bg-yellow-400/20 text-yellow-200 font-bold'
                              : item.timeMs !== null
                                ? 'text-lime-200/90'
                                : 'text-slate-400'
                          }`}
                        >
                          <span className="font-lcd w-20 shrink-0 text-[11px] text-cyan-300">
                            {item.timeMs !== null ? `[${formatLrcTime(item.timeMs)}]` : '[ --:--.-- ]'}
                          </span>
                          <span className="truncate">{item.text}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
