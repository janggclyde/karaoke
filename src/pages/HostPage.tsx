import { Disc3, Smartphone, Tv, Wifi, WifiOff } from 'lucide-react';
import { useKaraokeSocket } from '../lib/socket';
import { PlaybackPanel } from '../components/host/PlaybackPanel';
import { QueuePanel } from '../components/host/QueuePanel';
import { SongManagerPanel } from '../components/host/SongManagerPanel';
import { SoundboardPanel } from '../components/host/SoundboardPanel';

export function HostPage() {
  const { socket, state, connected } = useKaraokeSocket();

  if (!state) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-yellow-300 font-osd text-xl">
        Connecting to Videoke Server...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#060a14] text-white pb-12">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur border-b border-yellow-400/40 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Disc3 className="w-8 h-8 text-yellow-300 animate-[spin_9s_linear_infinite]" />
            <div>
              <h1 className="font-osd text-xl font-bold text-yellow-300 tracking-wider leading-none">
                PLATINUM FAM VIDEOKE — HOST CONTROL
              </h1>
              <div className="flex items-center gap-2 text-xs text-slate-400 mt-1">
                {connected ? (
                  <span className="inline-flex items-center gap-1 text-lime-300">
                    <Wifi className="w-3.5 h-3.5" /> Server Live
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

          <div className="flex items-center gap-2">
            <a
              href="/tv"
              target="_blank"
              rel="noreferrer"
              className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-osd font-bold tracking-wider flex items-center gap-1.5"
            >
              <Tv className="w-4 h-4" /> LAUNCH TV
            </a>
            <a
              href="/remote"
              target="_blank"
              rel="noreferrer"
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 text-cyan-200"
            >
              <Smartphone className="w-4 h-4" /> PREVIEW PHONE
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        <PlaybackPanel state={state} socket={socket} />
        <SoundboardPanel socket={socket} />
        <QueuePanel state={state} socket={socket} />
        <SongManagerPanel socket={socket} totalSongs={state.totalSongs} />
      </main>
    </div>
  );
}
