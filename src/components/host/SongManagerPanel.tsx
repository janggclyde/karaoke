import { useEffect, useState } from 'react';
import {
  BookOpen,
  FolderSync,
  Image as ImageIcon,
  ListPlus,
  Music2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Youtube,
  Check,
  X,
} from 'lucide-react';
import type {
  Song,
  SongCategory,
  SongSearchResult,
  YouTubeSearchCandidate,
} from '../../../shared/types';
import { SONG_CATEGORIES } from '../../../shared/types';
import {
  applyCatalogOverlay,
  loadStaticBaseCatalog,
  readLocalOverlay,
} from '../../lib/catalogStore';
import { isCloudMode } from '../../lib/cloudEngine';
import type { KaraokeTransport } from '../../lib/socket';

interface SongManagerPanelProps {
  socket: KaraokeTransport;
  totalSongs: number;
  customBackdropUrls: string[];
  onEditLyrics: (song: Song) => void;
}

export function SongManagerPanel({
  socket,
  totalSongs,
  customBackdropUrls,
  onEditLyrics,
}: SongManagerPanelProps) {
  const cloud = isCloudMode();
  const [tab, setTab] = useState<'browse' | 'youtube' | 'local' | 'backdrops'>('browse');
  const [newBackdropUrl, setNewBackdropUrl] = useState('');

  // Browse state
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<SongSearchResult>({
    songs: [],
    total: 0,
    categoryCounts: {},
  });
  const [loadingList, setLoadingList] = useState(false);
  const [editingSong, setEditingSong] = useState<Song | null>(null);

  // YouTube search / URL / playlist state
  const [ytQuery, setYtQuery] = useState('');
  const [ytCandidates, setYtCandidates] = useState<YouTubeSearchCandidate[]>([]);
  const [ytSearching, setYtSearching] = useState(false);
  const [ytUrl, setYtUrl] = useState('');
  const [ytTitle, setYtTitle] = useState('');
  const [ytArtist, setYtArtist] = useState('');
  const [ytCategory, setYtCategory] = useState<SongCategory>('OPM Classics');
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [playlistCat, setPlaylistCat] = useState<SongCategory>('OPM Classics');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const PAGE_SIZE = 50;

  const notify = (ok: boolean, text: string) => {
    setStatusMsg({ ok, text });
    window.setTimeout(() => setStatusMsg(null), 5000);
  };

  const fetchList = () => {
    setLoadingList(true);
    if (cloud) {
      loadStaticBaseCatalog()
        .then((base) => {
          const { songs, categoryCounts } = applyCatalogOverlay(base, readLocalOverlay());
          const targetCat = tab === 'local' ? 'Local' : category;
          const q = query.trim().toLowerCase();
          const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
          const filtered = songs.filter((s) => {
            if (targetCat !== 'All' && s.category !== targetCat) return false;
            if (tokens.length > 0) {
              const hay = `${s.code} ${s.title} ${s.artist}`.toLowerCase();
              if (!tokens.every((t) => hay.includes(t))) return false;
            }
            return true;
          });
          setResult({
            songs: filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
            total: filtered.length,
            categoryCounts,
          });
        })
        .catch(() => {})
        .finally(() => setLoadingList(false));
      return;
    }

    const params = new URLSearchParams({
      q: query,
      category: tab === 'local' ? 'Local' : category,
      offset: String(page * PAGE_SIZE),
      limit: String(PAGE_SIZE),
    });
    fetch(`/api/songs?${params.toString()}`)
      .then((r) => r.json())
      .then((d: SongSearchResult) => setResult(d))
      .catch(() => {})
      .finally(() => setLoadingList(false));
  };

  useEffect(() => {
    fetchList();
  }, [query, category, page, tab, totalSongs]);

  const handleYouTubeSearch = async () => {
    if (!ytQuery.trim()) return;
    setYtSearching(true);
    try {
      const endpoint = cloud
        ? `/api/youtube-search?q=${encodeURIComponent(ytQuery.trim())}`
        : `/api/host/youtube/search?q=${encodeURIComponent(ytQuery.trim())}`;
      const res = await fetch(endpoint);
      const data = await res.json();
      setYtCandidates(data.candidates ?? []);
    } catch {
      notify(false, 'YouTube search failed');
    } finally {
      setYtSearching(false);
    }
  };

  const addYouTubeSong = async (
    payload: {
      urlOrId: string;
      title?: string;
      artist?: string;
      category?: SongCategory;
      durationSec?: number;
    },
    alsoQueue = false
  ) => {
    setBusyAction(true);
    try {
      if (cloud) {
        const res = await fetch('/api/youtube-info', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urlOrId: payload.urlOrId }),
        });
        const data = await res.json();
        if (!res.ok || !data.info) {
          notify(false, data.error || 'Could not resolve YouTube video');
          return;
        }
        const item = {
          youtubeId: data.info.youtubeId as string,
          title: payload.title?.trim() || (data.info.title as string),
          artist: payload.artist?.trim() || (data.info.artist as string),
          category: (payload.category || data.info.category || 'English Classics') as SongCategory,
          durationSec: payload.durationSec ?? data.info.durationSec ?? 210,
        };
        socket.emit('host:cloud-add-songs', { items: [item] }, (ack: unknown) => {
          const parsed = ack as { ok?: boolean; added?: Song[] } | undefined;
          const addedSong = parsed?.added?.[0];
          if (addedSong) {
            notify(true, `Added #${addedSong.code}: ${addedSong.title} (${addedSong.artist})`);
            if (alsoQueue) {
              socket.emit('queue:reserve', { code: addedSong.code, singerName: 'Host' });
            }
            fetchList();
          } else {
            notify(false, 'Song already exists in book or TV screen is not open');
          }
        });
        setYtUrl('');
        setYtTitle('');
        setYtArtist('');
        return;
      }

      const res = await fetch('/api/host/songs/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.song && alsoQueue) {
          socket.emit('queue:reserve', { code: data.song.code, singerName: 'Host' });
          notify(true, `Already in book as #${data.song.code} — queued now!`);
          return;
        }
        notify(false, data.error || 'Could not add song');
        return;
      }
      notify(true, `Added #${data.song.code}: ${data.song.title} (${data.song.artist})`);
      if (alsoQueue && data.song?.code) {
        socket.emit('queue:reserve', { code: data.song.code, singerName: 'Host' });
      }
      setYtUrl('');
      setYtTitle('');
      setYtArtist('');
    } catch {
      notify(false, 'Network error adding YouTube video');
    } finally {
      setBusyAction(false);
    }
  };

  const handleImportPlaylist = async () => {
    if (!playlistUrl.trim()) return;
    setBusyAction(true);
    try {
      if (cloud) {
        const res = await fetch('/api/youtube-playlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playlistUrl: playlistUrl.trim(), defaultCategory: playlistCat }),
        });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.items) || data.items.length === 0) {
          notify(false, data.error || 'No playable videos found in playlist');
          return;
        }
        socket.emit('host:cloud-add-songs', { items: data.items }, (ack: unknown) => {
          const parsed = ack as { ok?: boolean; added?: Song[]; skipped?: number } | undefined;
          const count = parsed?.added?.length ?? 0;
          notify(
            true,
            `Imported ${count} new songs from playlist! (${parsed?.skipped ?? 0} duplicates skipped)`
          );
          fetchList();
        });
        setPlaylistUrl('');
        return;
      }

      const res = await fetch('/api/host/songs/youtube-playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlistUrl: playlistUrl.trim(), defaultCategory: playlistCat }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(false, data.error || 'Playlist import failed');
        return;
      }
      notify(
        true,
        `Imported ${data.added} new songs from playlist! (${data.skipped} duplicates skipped)`
      );
      setPlaylistUrl('');
    } catch {
      notify(false, 'Network error importing playlist');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRescanLocal = async () => {
    if (cloud) {
      notify(false, 'Local MP4 folder is only available when running locally via start-karaoke.bat');
      return;
    }
    setBusyAction(true);
    try {
      const res = await fetch('/api/host/local/rescan', { method: 'POST' });
      const data = await res.json();
      notify(
        true,
        `Rescanned songs/ folder: ${data.totalLocal} files (+${data.added} added, -${data.removed} removed)`
      );
      fetchList();
    } catch {
      notify(false, 'Rescan failed');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingSong) return;
    if (cloud) {
      socket.emit('host:cloud-update-song', {
        id: editingSong.id,
        updates: {
          code: editingSong.code,
          title: editingSong.title,
          artist: editingSong.artist,
          category: editingSong.category,
        },
      });
      notify(true, `Updated #${editingSong.code}`);
      setEditingSong(null);
      window.setTimeout(fetchList, 150);
      return;
    }
    try {
      const res = await fetch(`/api/host/songs/${editingSong.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: editingSong.code,
          title: editingSong.title,
          artist: editingSong.artist,
          category: editingSong.category,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        notify(false, d.error || 'Update failed');
        return;
      }
      notify(true, `Updated #${editingSong.code}`);
      setEditingSong(null);
      fetchList();
    } catch {
      notify(false, 'Update failed');
    }
  };

  const handleDelete = async (song: Song) => {
    if (!window.confirm(`Delete #${song.code} — ${song.title}?`)) return;
    if (cloud) {
      socket.emit('host:cloud-delete-song', { id: song.id });
      notify(true, `Deleted #${song.code}`);
      window.setTimeout(fetchList, 150);
      return;
    }
    await fetch(`/api/host/songs/${song.id}`, { method: 'DELETE' });
    notify(true, `Deleted #${song.code}`);
    fetchList();
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-4">
      {/* Header Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2 font-osd text-base font-bold text-yellow-300 tracking-wider">
          <BookOpen className="w-5 h-5" />
          SONGBOOK MANAGER ({totalSongs.toLocaleString()} SONGS)
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => {
              setTab('browse');
              setPage(0);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-osd font-bold tracking-wider ${
              tab === 'browse'
                ? 'bg-yellow-400 text-black'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            BROWSE &amp; EDIT
          </button>
          <button
            onClick={() => setTab('youtube')}
            className={`px-3 py-1.5 rounded-lg text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 ${
              tab === 'youtube'
                ? 'bg-rose-500 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Youtube className="w-4 h-4" /> ADD YOUTUBE / PLAYLIST
          </button>
          {!cloud && (
            <button
              onClick={() => {
                setTab('local');
                setPage(0);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 ${
                tab === 'local'
                  ? 'bg-emerald-500 text-black'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <FolderSync className="w-4 h-4" /> LOCAL FOLDER (90xxx)
            </button>
          )}
          <button
            onClick={() => setTab('backdrops')}
            className={`px-3 py-1.5 rounded-lg text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 ${
              tab === 'backdrops'
                ? 'bg-cyan-400 text-black'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <ImageIcon className="w-4 h-4" /> SCENIC BACKDROPS
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold ${
            statusMsg.ok
              ? 'bg-emerald-950/80 border-emerald-400/50 text-emerald-200'
              : 'bg-rose-950/80 border-rose-400/50 text-rose-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* TAB 1 & TAB 3: Browse/Edit or Local Songs */}
      {(tab === 'browse' || tab === 'local') && (
        <div className="space-y-3">
          {tab === 'local' && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-950/35 border border-emerald-500/35 rounded-xl p-3">
              <div className="text-xs text-emerald-100 space-y-0.5">
                <div className="font-bold">
                  Drop .mp4, .webm, .mkv, or .mov files into the <code className="text-yellow-300">songs/</code> folder!
                </div>
                <div className="text-emerald-200/75">
                  Name files like <code>Aegis - Halik.mp4</code> — they automatically get 90xxx codes and play 100% offline with zero ads.
                </div>
              </div>
              <button
                onClick={handleRescanLocal}
                disabled={busyAction}
                className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-osd font-bold text-xs flex items-center gap-1.5 shrink-0"
              >
                <FolderSync className="w-4 h-4" /> RESCAN FOLDERS
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder="Filter songbook by code, title, or artist..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:border-yellow-400 outline-none"
              />
            </div>

            {tab === 'browse' && (
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(0);
                }}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
              >
                <option value="All">All Categories ({result.categoryCounts.All ?? totalSongs})</option>
                {SONG_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c} ({result.categoryCounts[c] ?? 0})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="overflow-x-auto border border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 font-osd uppercase tracking-wider border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2.5 w-24">Code</th>
                  <th className="px-3 py-2.5">Title</th>
                  <th className="px-3 py-2.5">Artist</th>
                  <th className="px-3 py-2.5 w-36">Category</th>
                  <th className="px-3 py-2.5 w-44 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {loadingList ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      Loading songbook...
                    </td>
                  </tr>
                ) : result.songs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No songs matched this filter.
                    </td>
                  </tr>
                ) : (
                  result.songs.map((song) => {
                    const isEditing = editingSong?.id === song.id;
                    return (
                      <tr key={song.id} className="hover:bg-slate-800/40">
                        <td className="px-3 py-2 font-lcd font-bold text-yellow-300">
                          {isEditing ? (
                            <input
                              value={editingSong.code}
                              onChange={(e) =>
                                setEditingSong({
                                  ...editingSong,
                                  code: e.target.value.replace(/\D/g, '').slice(0, 5),
                                })
                              }
                              className="w-20 px-1.5 py-1 rounded bg-slate-950 border border-yellow-400 text-yellow-300"
                            />
                          ) : (
                            song.code
                          )}
                        </td>
                        <td className="px-3 py-2 text-white font-semibold">
                          {isEditing ? (
                            <input
                              value={editingSong.title}
                              onChange={(e) =>
                                setEditingSong({ ...editingSong, title: e.target.value })
                              }
                              className="w-full px-2 py-1 rounded bg-slate-950 border border-yellow-400"
                            />
                          ) : (
                            song.title
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-300">
                          {isEditing ? (
                            <input
                              value={editingSong.artist}
                              onChange={(e) =>
                                setEditingSong({ ...editingSong, artist: e.target.value })
                              }
                              className="w-full px-2 py-1 rounded bg-slate-950 border border-yellow-400"
                            />
                          ) : (
                            song.artist
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-400">
                          {isEditing ? (
                            <select
                              value={editingSong.category}
                              onChange={(e) =>
                                setEditingSong({
                                  ...editingSong,
                                  category: e.target.value as SongCategory,
                                })
                              }
                              className="px-1.5 py-1 rounded bg-slate-950 border border-yellow-400 text-white"
                            >
                              {SONG_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          ) : (
                            song.category
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {isEditing ? (
                            <div className="inline-flex gap-1">
                              <button
                                onClick={handleSaveEdit}
                                className="p-1.5 rounded bg-lime-500 text-black"
                                title="Save"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setEditingSong(null)}
                                className="p-1.5 rounded bg-slate-700 text-white"
                                title="Cancel"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() =>
                                  socket.emit('queue:reserve', {
                                    code: song.code,
                                    singerName: '',
                                    priority: false,
                                  })
                                }
                                title="Reserve"
                                className="px-2 py-1 rounded bg-lime-600/30 hover:bg-lime-600/50 text-lime-200 font-bold"
                              >
                                + Queue
                              </button>
                              <button
                                onClick={() =>
                                  socket.emit('queue:reserve', {
                                    code: song.code,
                                    singerName: '',
                                    priority: true,
                                  })
                                }
                                title="First Reserve (Play Next)"
                                className="p-1.5 rounded bg-amber-500/20 hover:bg-amber-500/40 text-amber-300"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => onEditLyrics(song)}
                                title="Custom Lyrics & Tap-to-Sync Studio"
                                className={`p-1.5 rounded ${
                                  song.hasCustomLyrics
                                    ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-400/50'
                                    : 'bg-slate-800 hover:bg-slate-700 text-cyan-300'
                                }`}
                              >
                                <Music2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setEditingSong(song)}
                                title="Edit"
                                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDelete(song)}
                                title="Delete"
                                className="p-1.5 rounded bg-rose-500/20 hover:bg-rose-500/40 text-rose-300"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Showing {result.songs.length === 0 ? 0 : page * PAGE_SIZE + 1}–
              {Math.min((page + 1) * PAGE_SIZE, result.total)} of {result.total.toLocaleString()}
            </span>
            <div className="flex gap-2">
              <button
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-white"
              >
                Prev
              </button>
              <button
                disabled={(page + 1) * PAGE_SIZE >= result.total}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-white"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Add from YouTube Search / URL / Playlist */}
      {tab === 'youtube' && (
        <div className="space-y-6">
          {/* Direct YouTube Karaoke Search */}
          <div className="space-y-3">
            <div className="text-xs font-osd font-bold text-cyan-300 uppercase tracking-wider">
              1. Search YouTube Karaoke (No API Key Needed)
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={ytQuery}
                onChange={(e) => setYtQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleYouTubeSearch()}
                placeholder="Search any song (e.g. Eraserheads Magasin, Adele Hello)..."
                className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:border-yellow-400 outline-none"
              />
              <button
                onClick={() => void handleYouTubeSearch()}
                disabled={ytSearching}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-osd font-bold text-xs tracking-wider"
              >
                {ytSearching ? 'SEARCHING...' : 'SEARCH YOUTUBE'}
              </button>
            </div>

            {ytCandidates.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto karaoke-scroll pr-1">
                {ytCandidates.map((c) => (
                  <div
                    key={c.youtubeId}
                    className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-950 border border-slate-800"
                  >
                    <img
                      src={c.thumbnail}
                      alt={c.title}
                      className="w-24 h-14 object-cover rounded-lg shrink-0 bg-black"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-white line-clamp-2">{c.title}</div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {c.channel} • {Math.floor(c.durationSec / 60)}:
                        {String(c.durationSec % 60).padStart(2, '0')}
                      </div>
                      <div className="flex gap-1.5 mt-1.5">
                        <button
                          disabled={busyAction}
                          onClick={() =>
                            void addYouTubeSong(
                              { urlOrId: c.youtubeId, durationSec: c.durationSec },
                              false
                            )
                          }
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-yellow-300 flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> Add to Book
                        </button>
                        <button
                          disabled={busyAction}
                          onClick={() =>
                            void addYouTubeSong(
                              { urlOrId: c.youtubeId, durationSec: c.durationSec },
                              true
                            )
                          }
                          className="px-2 py-1 rounded bg-lime-600 hover:bg-lime-500 text-[11px] font-bold text-black flex items-center gap-1"
                        >
                          <ListPlus className="w-3 h-3" /> Add &amp; Queue
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Paste Single YouTube URL */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-800">
            <div className="space-y-2.5 bg-slate-950/60 border border-slate-800 rounded-xl p-3.5">
              <div className="text-xs font-osd font-bold text-yellow-300 uppercase tracking-wider">
                2. Paste Single YouTube Video URL
              </div>
              <input
                type="text"
                value={ytUrl}
                onChange={(e) => setYtUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={ytTitle}
                  onChange={(e) => setYtTitle(e.target.value)}
                  placeholder="Title (auto if blank)"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
                <input
                  type="text"
                  value={ytArtist}
                  onChange={(e) => setYtArtist(e.target.value)}
                  placeholder="Artist (auto if blank)"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>
              <div className="flex gap-2">
                <select
                  value={ytCategory}
                  onChange={(e) => setYtCategory(e.target.value as SongCategory)}
                  className="flex-1 px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                >
                  {SONG_CATEGORIES.filter((c) => c !== 'Local').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button
                  disabled={busyAction || !ytUrl.trim()}
                  onClick={() =>
                    void addYouTubeSong({
                      urlOrId: ytUrl,
                      title: ytTitle || undefined,
                      artist: ytArtist || undefined,
                      category: ytCategory,
                    })
                  }
                  className="px-4 py-2 rounded-lg bg-yellow-400 hover:bg-yellow-300 disabled:opacity-40 text-black font-osd font-bold text-xs"
                >
                  ADD SONG
                </button>
              </div>
            </div>

            {/* Bulk Import YouTube Playlist */}
            <div className="space-y-2.5 bg-slate-950/60 border border-slate-800 rounded-xl p-3.5">
              <div className="text-xs font-osd font-bold text-lime-300 uppercase tracking-wider">
                3. Bulk Import Entire YouTube Playlist
              </div>
              <p className="text-[11px] text-slate-400">
                Paste any public YouTube karaoke playlist URL to import dozens/hundreds of songs at
                once with auto-cleaned titles and 5-digit codes.
              </p>
              <input
                type="text"
                value={playlistUrl}
                onChange={(e) => setPlaylistUrl(e.target.value)}
                placeholder="https://www.youtube.com/playlist?list=PL..."
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              />
              <div className="flex gap-2">
                <select
                  value={playlistCat}
                  onChange={(e) => setPlaylistCat(e.target.value as SongCategory)}
                  className="flex-1 px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                >
                  {SONG_CATEGORIES.filter((c) => c !== 'Local').map((c) => (
                    <option key={c} value={c}>
                      Fallback: {c}
                    </option>
                  ))}
                </select>
                <button
                  disabled={busyAction || !playlistUrl.trim()}
                  onClick={() => void handleImportPlaylist()}
                  className="px-4 py-2 rounded-lg bg-lime-500 hover:bg-lime-400 disabled:opacity-40 text-black font-osd font-bold text-xs"
                >
                  {busyAction ? 'IMPORTING...' : 'IMPORT PLAYLIST'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Custom Scenic Backdrop URLs (for Classic Platinum Scenic Mode on Vercel or Local) */}
      {tab === 'backdrops' && (
        <div className="space-y-4">
          <div className="bg-blue-950/40 border border-cyan-400/35 rounded-xl p-3.5 text-xs text-slate-200 space-y-1">
            <div className="font-osd font-bold text-cyan-300 uppercase tracking-wider">
              Classic Platinum Scenic Mode Backdrops
            </div>
            <p className="text-slate-300">
              By default, Scenic Mode rotates through <strong>6 built-in animated Filipino/tropical videoke scenes</strong>{' '}
              (Boracay Sunset, Manila Night Drive, Golden Ocean, Tagaytay Dawn, Fiesta Sky, Platinum Stage).
              You can also add custom image or looping MP4 URLs below (or drop files in <code>backgrounds/</code> locally).
            </p>
          </div>

          <div className="flex gap-2">
            <input
              type="url"
              value={newBackdropUrl}
              onChange={(e) => setNewBackdropUrl(e.target.value)}
              placeholder="https://example.com/beach-sunset.mp4 or .jpg"
              className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:border-cyan-400 outline-none"
            />
            <button
              disabled={!/^https?:\/\//i.test(newBackdropUrl.trim())}
              onClick={() => {
                const next = [...customBackdropUrls, newBackdropUrl.trim()];
                socket.emit('host:set-custom-backdrops', { urls: next });
                setNewBackdropUrl('');
                notify(true, 'Added custom scenic backdrop URL!');
              }}
              className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-black font-osd font-bold text-xs"
            >
              + ADD URL
            </button>
          </div>

          {customBackdropUrls.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-6 border border-dashed border-slate-800 rounded-xl">
              No custom URLs added — using the 6 built-in rotating classic scenes (plus any local backgrounds/ files).
            </div>
          ) : (
            <div className="space-y-2">
              {customBackdropUrls.map((url, idx) => (
                <div
                  key={`${url}-${idx}`}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                >
                  <span className="truncate text-cyan-200 font-lcd">{url}</span>
                  <button
                    onClick={() => {
                      const next = customBackdropUrls.filter((_, i) => i !== idx);
                      socket.emit('host:set-custom-backdrops', { urls: next });
                    }}
                    className="p-1.5 rounded bg-rose-500/20 hover:bg-rose-500/40 text-rose-300 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
