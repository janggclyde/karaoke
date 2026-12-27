import { useState } from 'react';
import { Disc3, Smartphone, Tv, Wifi, WifiOff } from 'lucide-react';
import { InstallAppButton } from '../components/InstallAppButton';
import { useKaraokeSocket } from '../lib/socket';
import { PlaybackPanel } from '../components/host/PlaybackPanel';
import { QueuePanel } from '../components/host/QueuePanel';
import { SongManagerPanel } from '../components/host/SongManagerPanel';
import { SoundboardPanel } from '../components/host/SoundboardPanel';

export function HostPage() {
  const [roomInput, setRoomInput] = useState('');
  const { socket, state, connected, cloudMode, hasSupabase, roomCode, setRoomCode } =
    useKaraokeSocket({ role: 'host' });

  if (cloudMode && !roomCode) {
    return (
      <div className="min-h-screen bg-[#060a14] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full glass-panel animate-fade-up border-2 border-yellow-400/70 rounded-2xl p-6 text-center space-y-4">
          <Disc3 className="w-12 h-12 text-yellow-300 mx-auto animate-[spin_8s_linear_infinite]" />
          <h1 className="font-osd text-2xl font-bold text-gold-shimmer tracking-wider">
            CONNECT HOST TO TV ROOM
          </h1>
          <p className="text-xs text-slate-400">
            Open <code className="text-yellow-300">/tv</code> on your TV first, then enter its
            4-letter Room Code below:
          </p>
          <input
            type="text"
            maxLength={8}
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            placeholder="e.g. K7M4"
            className="w-full text-center font-lcd text-2xl font-bold tracking-[0.25em] py-2.5 rounded-xl bg-slate-950 border border-cyan-400/60 focus:border-yellow-400 focus:ring-2 focus:ring-yellow-400/20 transition-all text-yellow-300 outline-none"
          />
          <button
            disabled={roomInput.length < 2}
            onClick={() => {
              localStorage.setItem('videoke_cloud_room_code', roomInput);
              setRoomCode(roomInput);
            }}
            className="w-full py-3 rounded-xl bg-yellow-400 hover:bg-yellow-300 active:scale-[0.98] transition-all disabled:opacity-40 text-black font-osd font-extrabold tracking-wider"
          >
            CONNECT HOST DASHBOARD
          </button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-center space-y-4 animate-fade-in">
        <Disc3 className="w-12 h-12 text-yellow-300 animate-[spin_5s_linear_infinite]" />
        <div className="text-gold-shimmer font-osd text-xl tracking-wider">
          {cloudMode
            ? `WAITING FOR TV SCREEN IN ROOM ${roomCode}...`
            : 'CONNECTING TO VIDEOKE SERVER...'}
        </div>
        {cloudMode && (
          <div className="max-w-md space-y-3 text-xs text-slate-400">
            <p>
              Keep <strong className="text-white">/tv?room={roomCode}</strong> open on the TV
              browser — Host Control connects to it live over Supabase Realtime!
            </p>
            {!hasSupabase && (
              <div className="bg-amber-950/90 border border-amber-400/70 rounded-xl p-3 text-amber-100">
                Add <code className="text-yellow-300">SUPABASE_URL</code> and{' '}
                <code className="text-yellow-300">SUPABASE_ANON_KEY</code> in Vercel
                Environment Variables to sync across separate devices.
              </div>
            )}
            <a
              href={`/tv?room=${encodeURIComponent(roomCode)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 transition-all text-white font-osd font-bold tracking-wider"
            >
              <Tv className="w-4 h-4" /> LAUNCH TV ROOM {roomCode}
            </a>
          </div>
        )}
      </div>
    );
  }

  const tvHref = cloudMode && roomCode ? `/tv?room=${encodeURIComponent(roomCode)}` : '/tv';
  const remoteHref =
    cloudMode && roomCode ? `/remote?room=${encodeURIComponent(roomCode)}` : '/remote';

  return (
    <div className="min-h-screen bg-[#060a14] text-white pb-12">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-md border-b border-yellow-400/40 shadow-[0_8px_24px_rgba(0,0,0,0.6)] px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Disc3 className="w-8 h-8 text-yellow-300 animate-[spin_9s_linear_infinite]" />
            <div>
              <h1 className="font-osd text-xl font-bold text-gold-shimmer tracking-wider leading-none">
                PLATINUM FAM VIDEOKE — HOST CONTROL {cloudMode && roomCode ? `(${roomCode})` : ''}
              </h1>
              <div className="flex items-center gap-2 text-xs text-slate-400 mt-1">
                {connected ? (
                  <span className="inline-flex items-center gap-1.5 text-lime-300">
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-lime-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-lime-400" />
                    </span>
                    <Wifi className="w-3.5 h-3.5" />{' '}
                    {cloudMode ? 'Cloud Realtime Connected' : 'Local Server Live'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-rose-400">
                    <WifiOff className="w-3.5 h-3.5" /> Reconnecting...
                  </span>
                )}
                <span>•</span>
                <span>{state.totalSongs.toLocaleString()} songs in library</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <InstallAppButton variant="header" httpsPort={state.httpsPort ?? 3457} />
            <a
              href={tvHref}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 shadow-md"
            >
              <Tv className="w-4 h-4" /> LAUNCH TV
            </a>
            <a
              href={remoteHref}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 hover:border-cyan-400/50 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 border border-slate-700 text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 text-cyan-200"
            >
              <Smartphone className="w-4 h-4" /> PREVIEW PHONE
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        <PlaybackPanel
          state={state}
          socket={socket}
          roomCode={cloudMode ? roomCode : undefined}
        />
        <SoundboardPanel socket={socket} />
        <QueuePanel state={state} socket={socket} />
        <SongManagerPanel
          socket={socket}
          totalSongs={state.totalSongs}
        />
      </main>
    </div>
  );
}
