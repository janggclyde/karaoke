import { Link } from 'react-router-dom';
import { Disc3, SlidersHorizontal, Smartphone, Tv } from 'lucide-react';
import { InstallAppButton } from '../components/InstallAppButton';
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

  const totalLabel = state ? state.totalSongs.toLocaleString() : '32,204';

  return (
    <div className="min-h-screen classic-scenic-bg flex items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" />
      {/* Ambient floating bokeh glows */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-yellow-400/15 blur-3xl animate-float-slow" />
      <div
        className="pointer-events-none absolute -bottom-24 -right-20 w-96 h-96 rounded-full bg-cyan-400/15 blur-3xl animate-float-slow"
        style={{ animationDelay: '2.2s' }}
      />

      <div className="relative z-10 max-w-4xl w-full space-y-7">
        <div className="text-center space-y-2 animate-fade-up">
          <div className="animate-float-slow inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-yellow-300 via-yellow-400 to-amber-500 text-black shadow-[0_0_34px_rgba(250,204,21,0.5)] mb-2">
            <Disc3 className="w-10 h-10 animate-[spin_7s_linear_infinite]" />
          </div>
          <h1 className="font-osd text-4xl sm:text-5xl font-bold text-gold-shimmer tracking-wider">
            PLATINUM FAM VIDEOKE
          </h1>
          <p className="text-slate-300 text-base sm:text-lg">
            Classic Filipino Karaoke •{' '}
            <span className="text-lime-300 font-bold">{totalLabel} songs</span> ready{' '}
            {cloudMode ? `in Cloud Room ${roomCode}` : 'on your home Wi-Fi'}
          </p>
          <div className="pt-2">
            <InstallAppButton variant="hero" httpsPort={state?.httpsPort ?? 3457} />
          </div>
        </div>

        {cloudMode && !hasSupabase && (
          <div className="animate-fade-in bg-amber-950/90 border border-amber-400/75 rounded-2xl p-4 text-xs sm:text-sm text-amber-100 text-center space-y-1">
            <div className="font-osd font-bold text-yellow-300 tracking-wider uppercase">
              Final Vercel Step: Connect Free Supabase Realtime
            </div>
            <p>
              In Vercel → Project Settings → Environment Variables, add{' '}
              <code className="text-yellow-300 font-bold">SUPABASE_URL</code> and{' '}
              <code className="text-yellow-300 font-bold">SUPABASE_ANON_KEY</code> from any
              free Supabase project, then Redeploy. No SQL tables needed!
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Link
            to={tvPath}
            style={{ animationDelay: '70ms' }}
            className="animate-fade-up card-interactive glass-panel group hover:bg-blue-950/80 border-2 border-yellow-400/70 hover:border-yellow-300 hover:shadow-[0_18px_40px_-10px_rgba(250,204,21,0.28)] rounded-2xl p-6"
          >
            <Tv className="w-10 h-10 text-yellow-300 mb-3 group-hover:scale-110 transition-transform duration-200" />
            <div className="font-osd text-2xl font-bold text-white tracking-wider">TV SCREEN</div>
            <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
              Open fullscreen on your TV! Shows classic Platinum OSD, live digit voiceover, QR code,
              video player, and fanfare score screen.
            </p>
          </Link>

          <Link
            to={hostPath}
            style={{ animationDelay: '140ms' }}
            className="animate-fade-up card-interactive glass-panel group hover:bg-emerald-950/75 border-2 border-emerald-400/60 hover:border-emerald-300 hover:shadow-[0_18px_40px_-10px_rgba(52,211,153,0.26)] rounded-2xl p-6"
          >
            <SlidersHorizontal className="w-10 h-10 text-emerald-300 mb-3 group-hover:scale-110 transition-transform duration-200" />
            <div className="font-osd text-2xl font-bold text-white tracking-wider">
              HOST CONTROL
            </div>
            <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
              Control playback, First Reserve, fiesta soundboard SFX, and manage the {totalLabel}-song
              library from your laptop or tablet.
            </p>
          </Link>

          <Link
            to={remotePath}
            style={{ animationDelay: '210ms' }}
            className="animate-fade-up card-interactive glass-panel group hover:bg-cyan-950/75 border-2 border-cyan-400/60 hover:border-cyan-300 hover:shadow-[0_18px_40px_-10px_rgba(34,211,238,0.26)] rounded-2xl p-6 flex flex-col justify-between"
          >
            <div>
              <Smartphone className="w-10 h-10 text-cyan-300 mb-3 group-hover:scale-110 transition-transform duration-200" />
              <div className="font-osd text-2xl font-bold text-white tracking-wider">
                PHONE SONGBOOK
              </div>
              <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                What family members see when they scan the QR: digital songbook binder + tactile
                classic number keypad below!
              </p>
            </div>
          </Link>
        </div>

        <div
          style={{ animationDelay: '280ms' }}
          className="animate-fade-up glass-panel border border-cyan-400/30 rounded-2xl p-5 flex flex-col sm:flex-row items-center justify-center gap-6"
        >
          <div className="bg-white rounded-xl p-2.5 animate-qr-halo">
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
