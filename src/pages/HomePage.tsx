import { Link } from 'react-router-dom';
import { Disc3, SlidersHorizontal, Smartphone, Tv } from 'lucide-react';
import { QrCodeImg } from '../components/QrCodeImg';
import { useKaraokeSocket } from '../lib/socket';

export function HomePage() {
  const { state, cloudMode, hasSupabase, roomCode } = useKaraokeSocket({ role: 'home' });

  const remoteUrl =
    state?.remoteUrl ||
    (cloudMode && roomCode
      ? `${window.location.origin}/remote?room=${encodeURIComponent(roomCode)}`
      : `${window.location.origin}/remote`);

  const tvPath = cloudMode && roomCode ? `/tv?room=${encodeURIComponent(roomCode)}` : '/tv';
  const hostPath = cloudMode && roomCode ? `/host?room=${encodeURIComponent(roomCode)}` : '/host';
  const remotePath =
    cloudMode && roomCode ? `/remote?room=${encodeURIComponent(roomCode)}` : '/remote';

  return (
    <div className="min-h-screen classic-scenic-bg flex items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" />
      <div className="relative z-10 max-w-4xl w-full space-y-7">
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
              {state ? state.totalSongs.toLocaleString() : '5,104'} songs
            </span>{' '}
            ready {cloudMode ? `in Cloud Room ${roomCode}` : 'on your home Wi-Fi'}
          </p>
        </div>

        {cloudMode && !hasSupabase && (
          <div className="bg-amber-950/90 border border-amber-400/75 rounded-2xl p-4 text-xs sm:text-sm text-amber-100 text-center space-y-1">
            <div className="font-osd font-bold text-yellow-300 tracking-wider uppercase">
              Final Vercel Step: Connect Free Supabase Realtime
            </div>
            <p>
              In Vercel → Project Settings → Environment Variables, add{' '}
              <code className="text-yellow-300 font-bold">VITE_SUPABASE_URL</code> and{' '}
              <code className="text-yellow-300 font-bold">VITE_SUPABASE_ANON_KEY</code> from any
              free Supabase project, then Redeploy. No SQL tables needed!
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Link
            to={tvPath}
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
            to={hostPath}
            className="group bg-slate-900/90 hover:bg-emerald-950/80 border-2 border-emerald-400/60 rounded-2xl p-6 transition-all hover:-translate-y-1 shadow-xl"
          >
            <SlidersHorizontal className="w-10 h-10 text-emerald-300 mb-3 group-hover:scale-110 transition-transform" />
            <div className="font-osd text-2xl font-bold text-white tracking-wider">
              HOST CONTROL
            </div>
            <p className="text-xs text-slate-300 mt-1.5">
              Control playback, First Reserve, fiesta soundboard SFX, and manage the 5,104-song
              library from your laptop or tablet.
            </p>
          </Link>

          <Link
            to={remotePath}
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

        <div className="bg-slate-950/85 border border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row items-center justify-center gap-6">
          <div className="bg-white rounded-xl p-2.5">
            <QrCodeImg value={remoteUrl} alt="Scan QR" className="w-32 h-32 block" />
          </div>
          <div className="text-center sm:text-left">
            <div className="font-osd text-sm font-bold text-cyan-300 tracking-widest uppercase">
              {cloudMode ? `FAMILY PHONE QR • ROOM ${roomCode}` : 'FAMILY PHONE QR CODE'}
            </div>
            <div className="font-lcd text-base font-bold text-yellow-300 mt-1 break-all">
              {remoteUrl}
            </div>
            <p className="text-xs text-slate-400 mt-1.5 max-w-md">
              {cloudMode
                ? 'Open TV Screen first, then scan this QR from any phone (Wi-Fi or mobile data)!'
                : 'Make sure phones are connected to the same Wi-Fi network as this PC, and allow Node.js through Windows Firewall if prompted.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
