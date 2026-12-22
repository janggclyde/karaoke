import { Link } from 'react-router-dom';
import { Disc3, SlidersHorizontal, Smartphone, Tv } from 'lucide-react';
import { useKaraokeSocket } from '../lib/socket';

export function HomePage() {
  const { state } = useKaraokeSocket();
  const qrSrc = state ? `/api/qr?url=${encodeURIComponent(state.remoteUrl)}` : '/api/qr';

  return (
    <div className="min-h-screen classic-scenic-bg flex items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" />
      <div className="relative z-10 max-w-4xl w-full space-y-8">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-yellow-400 text-black shadow-[0_0_30px_rgba(250,204,21,0.45)] mb-2">
            <Disc3 className="w-10 h-10 animate-[spin_7s_linear_infinite]" />
          </div>
          <h1 className="font-osd text-4xl sm:text-5xl font-bold text-yellow-300 osd-shadow tracking-wider">
            PLATINUM FAM VIDEOKE
          </h1>
          <p className="text-slate-300 text-base sm:text-lg">
            Classic Filipino Karaoke •{' '}
            <span className="text-lime-300 font-bold">
              {state ? state.totalSongs.toLocaleString() : '5,000+'} songs
            </span>{' '}
            ready on your home Wi-Fi
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Link
            to="/tv"
            className="group bg-slate-900/90 hover:bg-blue-950/90 border-2 border-yellow-400/70 rounded-2xl p-6 transition-all hover:-translate-y-1 shadow-xl"
          >
            <Tv className="w-10 h-10 text-yellow-300 mb-3 group-hover:scale-110 transition-transform" />
            <div className="font-osd text-2xl font-bold text-white tracking-wider">TV SCREEN</div>
            <p className="text-xs text-slate-300 mt-1.5">
              Open fullscreen on your TV! Shows classic Platinum OSD, live digit voiceover, QR code,
              video player, and fanfare score screen.
            </p>
          </Link>

          <Link
            to="/host"
            className="group bg-slate-900/90 hover:bg-emerald-950/80 border-2 border-emerald-400/60 rounded-2xl p-6 transition-all hover:-translate-y-1 shadow-xl"
          >
            <SlidersHorizontal className="w-10 h-10 text-emerald-300 mb-3 group-hover:scale-110 transition-transform" />
            <div className="font-osd text-2xl font-bold text-white tracking-wider">
              HOST CONTROL
            </div>
            <p className="text-xs text-slate-300 mt-1.5">
              Keep on your laptop screen to pause, skip, First Reserve, trigger fiesta soundboard
              SFX, manage the 5,000-song library, and scan local MP4s.
            </p>
          </Link>

          <Link
            to="/remote"
            className="group bg-slate-900/90 hover:bg-cyan-950/80 border-2 border-cyan-400/60 rounded-2xl p-6 transition-all hover:-translate-y-1 shadow-xl flex flex-col justify-between"
          >
            <div>
              <Smartphone className="w-10 h-10 text-cyan-300 mb-3 group-hover:scale-110 transition-transform" />
              <div className="font-osd text-2xl font-bold text-white tracking-wider">
                PHONE SONGBOOK
              </div>
              <p className="text-xs text-slate-300 mt-1.5">
                What family members see when they scan the QR: digital songbook binder + tactile
                classic number keypad below!
              </p>
            </div>
          </Link>
        </div>

        {state && (
          <div className="bg-slate-950/85 border border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row items-center justify-center gap-6">
            <div className="bg-white rounded-xl p-2.5">
              <img src={qrSrc} alt="Scan QR" className="w-32 h-32 block" />
            </div>
            <div className="text-center sm:text-left">
              <div className="font-osd text-sm font-bold text-cyan-300 tracking-widest uppercase">
                FAMILY PHONE QR CODE
              </div>
              <div className="font-lcd text-base font-bold text-yellow-300 mt-1 break-all">
                {state.remoteUrl}
              </div>
              <p className="text-xs text-slate-400 mt-1.5 max-w-md">
                Make sure phones are connected to the same Wi-Fi network as this PC, and allow
                Node.js through Windows Firewall if prompted.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
