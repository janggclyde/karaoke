import { useEffect, useState } from 'react';
import { Crown, Disc3, Music2, Smartphone, Sparkles, Trophy } from 'lucide-react';
import type { KaraokeState, Song } from '../../../shared/types';
import {
  applyCatalogOverlay,
  loadStaticBaseCatalog,
  pickMarqueeSongs,
  readLocalOverlay,
} from '../../lib/catalogStore';
import { isCloudMode } from '../../lib/cloudEngine';
import { QrCodeImg } from '../QrCodeImg';

interface TvIdleScreenProps {
  state: KaraokeState;
  roomCode?: string;
}

export function TvIdleScreen({ state, roomCode }: TvIdleScreenProps) {
  const [marqueeSongs, setMarqueeSongs] = useState<Song[]>([]);
  const [bgIndex, setBgIndex] = useState(0);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    if (isCloudMode()) {
      loadStaticBaseCatalog()
        .then((base) => {
          const { songs } = applyCatalogOverlay(base, readLocalOverlay());
          setMarqueeSongs(pickMarqueeSongs(songs, 30));
        })
        .catch(() => {});
    } else {
      fetch('/api/songs/marquee')
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { songs?: Song[] } | null) => {
          if (d?.songs) setMarqueeSongs(d.songs);
        })
        .catch(() => {});
    }
  }, [state.totalSongs]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (state.backgrounds.length <= 1) return;
    const id = window.setInterval(() => {
      setBgIndex((i) => (i + 1) % state.backgrounds.length);
    }, 18000);
    return () => clearInterval(id);
  }, [state.backgrounds.length]);

  const currentBg = state.backgrounds[bgIndex];
  const isBgVideo = currentBg ? /\.(mp4|webm)$/i.test(currentBg) : false;

  return (
    <div className="fixed inset-0 overflow-hidden select-none animate-fade-in">
      {/* Classic Scenic Backdrop (custom backgrounds/ media or animated Filipino sunset) */}
      {currentBg ? (
        isBgVideo ? (
          <video
            key={currentBg}
            src={currentBg}
            autoPlay
            loop
            muted
            playsInline
            className="absolute inset-0 w-full h-full object-cover brightness-75 transition-opacity duration-1000"
          />
        ) : (
          <img
            key={currentBg}
            src={currentBg}
            alt="Scenic videoke backdrop"
            className="absolute inset-0 w-full h-full object-cover brightness-75 animate-fade-in"
          />
        )
      ) : (
        <div className="absolute inset-0 classic-scenic-bg">
          {/* Ambient floating bokeh fiesta orbs */}
          <div className="absolute left-[12%] top-[18%] w-48 h-48 rounded-full bg-amber-400/20 blur-3xl animate-float-slow" />
          <div className="absolute right-[16%] top-[22%] w-56 h-56 rounded-full bg-cyan-400/15 blur-3xl animate-float-slow [animation-delay:1.8s]" />
          <div className="absolute left-[42%] top-[12%] w-40 h-40 rounded-full bg-fuchsia-400/15 blur-3xl animate-float-slow [animation-delay:3.2s]" />

          {/* Classic stylized tropical horizon & ocean shimmer */}
          <div className="absolute inset-x-0 bottom-0 h-[42%] bg-gradient-to-t from-[#030b24] via-[#091c4a]/85 to-transparent" />
          <div
            className="absolute left-1/2 -translate-x-1/2 bottom-[35%] w-80 h-80 rounded-full opacity-60 blur-2xl animate-pulse"
            style={{
              background:
                'radial-gradient(circle, #fde047 0%, #fb923c 45%, rgba(234,88,12,0) 75%)',
            }}
          />
          {/* Retro twinkling stars in upper sky */}
          <div
            className="absolute inset-x-0 top-0 h-[48%] opacity-55"
            style={{
              backgroundImage:
                'radial-gradient(2px 2px at 12% 24%, #fff, transparent), radial-gradient(2px 2px at 28% 12%, #fef08a, transparent), radial-gradient(2.5px 2.5px at 45% 32%, #fff, transparent), radial-gradient(2px 2px at 67% 18%, #bae6fd, transparent), radial-gradient(2px 2px at 84% 28%, #fff, transparent), radial-gradient(2.5px 2.5px at 92% 10%, #fde047, transparent)',
            }}
          />
        </div>
      )}

      {/* Subtle dark vignette & classic CRT scanline sheen */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/25 to-black/80" />
      <div className="absolute inset-0 tv-scanlines" />

      {/* Main Content Layout */}
      <div className="relative z-10 h-full flex flex-col justify-between px-8 pt-6 pb-4">
        {/* Top Retro Brand Strip */}
        <div className="flex items-center justify-between gap-4 animate-fade-up">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-yellow-300 via-amber-400 to-orange-600 p-[2px] shadow-[0_0_28px_rgba(250,204,21,0.5)]">
              <div className="w-full h-full rounded-[14px] bg-slate-950 flex items-center justify-center">
                <Disc3 className="w-8 h-8 text-yellow-300 animate-[spin_6s_linear_infinite]" />
              </div>
            </div>
            <div>
              <div className="font-osd text-3xl md:text-4xl font-extrabold tracking-wider text-gold-shimmer">
                PLATINUM FAM VIDEOKE
              </div>
              <div className="font-osd text-sm md:text-base tracking-widest text-lime-300 osd-shadow uppercase flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-yellow-300" />
                <span>
                  {state.totalSongs.toLocaleString()} SONGS READY • CLASSIC FILIPINO KARAOKE
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {state.idleBgmEnabled && (
              <div className="px-3.5 py-1.5 rounded-full bg-emerald-950/85 border border-emerald-400/60 text-emerald-200 font-osd text-sm tracking-wider flex items-center gap-2 shadow-lg animate-fade-in">
                <span className="flex items-end gap-[2px] h-3.5 w-3.5">
                  <span className="w-1 bg-emerald-400 rounded-full eq-bar-1" />
                  <span className="w-1 bg-lime-300 rounded-full eq-bar-2" />
                  <span className="w-1 bg-emerald-400 rounded-full eq-bar-3" />
                </span>
                <Music2 className="w-4 h-4" />
                LOUNGE BGM
              </div>
            )}
            <div className="font-lcd text-2xl font-bold text-cyan-200 osd-shadow glass-panel px-4 py-1.5 rounded-xl border border-cyan-400/35">
              {clock}
            </div>
          </div>
        </div>

        {/* Middle Hero Grid: Left Instructions + Hall of Fame | Right Prominent QR */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center my-auto py-4">
          {/* Left Side: Classic Attract Prompt + Tonight's Hall of Fame */}
          <div className="lg:col-span-7 flex flex-col gap-5">
            <div className="glass-panel border-2 border-yellow-400/75 rounded-3xl p-6 shadow-[0_0_45px_rgba(0,0,0,0.7)] animate-fade-up [animation-delay:80ms]">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-lime-500/20 border border-lime-400/60 text-lime-300 font-osd text-sm tracking-widest uppercase mb-3">
                <span className="w-2 h-2 rounded-full bg-lime-400 animate-ping" />
                FREE PLAY • READY TO SING
              </div>
              <h1 className="font-osd text-4xl md:text-5xl font-bold text-white osd-shadow-lg leading-tight">
                ENTER <span className="text-yellow-300">5-DIGIT</span> SONG NUMBER
              </h1>
              <p className="text-lg md:text-xl text-slate-200 mt-2 font-medium osd-shadow">
                Scan the QR code with your phone to search the{' '}
                <span className="text-cyan-300 font-bold">
                  {state.totalSongs.toLocaleString()}-song
                </span>{' '}
                songbook and punch in numbers on the keypad!
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs md:text-sm font-osd tracking-wider">
                <span className="px-2.5 py-1 rounded-lg bg-blue-950/90 border border-blue-400/50 text-blue-200">
                  10xxx OPM CLASSICS
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-rose-950/90 border border-rose-400/50 text-rose-200">
                  20xxx OPM ROCK
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-950/90 border border-amber-400/50 text-amber-200">
                  30xxx ENGLISH CLASSICS
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-purple-950/90 border border-purple-400/50 text-purple-200">
                  40xxx POP &amp; DUETS
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-indigo-950/90 border border-indigo-400/50 text-indigo-200">
                  50xxx 80s &amp; 90s
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-950/90 border border-emerald-400/50 text-emerald-200">
                  90xxx LOCAL VIDEOS
                </span>
              </div>
            </div>

            {/* Tonight's Hall of Fame Leaderboard */}
            <div className="glass-panel border border-amber-400/50 rounded-3xl p-5 animate-fade-up [animation-delay:160ms]">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 font-osd text-xl font-bold text-yellow-300 osd-shadow tracking-wider">
                  <Trophy className="w-5 h-5 text-yellow-400 animate-bounce" />
                  TONIGHT&apos;S HALL OF FAME
                </div>
                <span className="text-xs font-osd text-amber-200/75 tracking-widest uppercase">
                  TOP SINGERS
                </span>
              </div>

              {state.hallOfFame.length === 0 ? (
                <div className="text-slate-300/90 font-osd text-base py-4 text-center border border-dashed border-slate-700/80 rounded-2xl bg-white/[0.02]">
                  No scores yet tonight — grab the mic and set the first high score! 🎤
                </div>
              ) : (
                <div className="space-y-2">
                  {state.hallOfFame.slice(0, 5).map((entry, idx) => (
                    <div
                      key={entry.id}
                      style={{ animationDelay: `${idx * 65}ms` }}
                      className={`animate-fade-in flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl border transition-colors ${
                        idx === 0
                          ? 'bg-gradient-to-r from-yellow-500/18 via-amber-500/10 to-transparent border-yellow-400/50 shadow-[0_0_20px_rgba(250,204,21,0.12)]'
                          : 'bg-white/[0.04] border-white/10'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center font-osd font-bold text-sm shrink-0 shadow ${
                            idx === 0
                              ? 'bg-gradient-to-br from-yellow-300 to-amber-500 text-black'
                              : idx === 1
                                ? 'bg-slate-300 text-black'
                                : idx === 2
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {idx === 0 ? <Crown className="w-4 h-4" /> : idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {entry.singerName}{' '}
                            <span className="text-slate-300/80 font-normal text-sm">
                              — {entry.songTitle}
                            </span>
                          </div>
                          <div className="text-xs text-cyan-300/80 font-lcd">
                            #{entry.songCode} • {entry.songArtist}
                          </div>
                        </div>
                      </div>
                      <div className="font-osd text-2xl font-bold text-lime-300 osd-shadow shrink-0">
                        {entry.score}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Side: Prominent Scannable QR Code Card with Animated Halo & Scanner Brackets */}
          <div className="lg:col-span-5 flex justify-center animate-fade-up [animation-delay:220ms]">
            <div className="glass-panel border-2 border-cyan-400/85 rounded-3xl p-6 animate-qr-halo max-w-sm w-full text-center relative">
              <div className="inline-flex items-center gap-2 text-cyan-300 font-osd text-base font-bold tracking-widest uppercase mb-3">
                <Smartphone className="w-5 h-5 animate-pulse" />
                SCAN FOR SONGBOOK &amp; KEYPAD
              </div>

              {/* QR Frame with Corner Viewfinder Accents */}
              <div className="relative inline-block p-2.5 mx-auto">
                <span className="absolute top-0 left-0 w-5 h-5 border-t-[3px] border-l-[3px] border-yellow-300 rounded-tl-lg" />
                <span className="absolute top-0 right-0 w-5 h-5 border-t-[3px] border-r-[3px] border-yellow-300 rounded-tr-lg" />
                <span className="absolute bottom-0 left-0 w-5 h-5 border-b-[3px] border-l-[3px] border-yellow-300 rounded-bl-lg" />
                <span className="absolute bottom-0 right-0 w-5 h-5 border-b-[3px] border-r-[3px] border-yellow-300 rounded-br-lg" />

                <div className="bg-white rounded-2xl p-3.5 shadow-[0_10px_30px_rgba(0,0,0,0.5)]">
                  <QrCodeImg
                    value={state.remoteUrl}
                    alt="Scan QR to open karaoke songbook"
                    className="w-56 h-56 md:w-64 md:h-64 block"
                  />
                </div>
              </div>

              <div className="mt-3.5">
                {roomCode ? (
                  <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-yellow-400/20 border border-yellow-400/65 font-osd text-sm font-bold text-yellow-300 tracking-widest mb-2">
                    ROOM CODE: <span className="font-lcd text-white text-base">{roomCode}</span>
                  </div>
                ) : null}
                <div className="text-xs font-osd tracking-widest text-slate-400 uppercase">
                  {roomCode ? 'SCAN FROM ANY PHONE OR VISIT' : 'CONNECT TO HOME WI-FI & VISIT'}
                </div>
                <div className="mt-1 font-lcd text-sm md:text-base font-bold text-yellow-300 bg-black/75 border border-yellow-400/35 rounded-xl px-3 py-1.5 break-all">
                  {state.remoteUrl}
                </div>
              </div>

              <div className="mt-3 text-xs text-slate-400 font-osd tracking-wider">
                HOST TIP: PRESS <span className="text-white font-bold">[H]</span> FOR CONTROLS •{' '}
                <span className="text-white font-bold">[F]</span> FULLSCREEN
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Classic Scrolling Songbook Marquee */}
        <div className="bg-gradient-to-r from-blue-950/90 via-indigo-950/90 to-blue-950/90 backdrop-blur-md border-y-2 border-yellow-400/80 py-2.5 overflow-hidden rounded-xl shadow-2xl animate-fade-up [animation-delay:280ms]">
          {marqueeSongs.length > 0 ? (
            <div className="animate-marquee font-osd text-lg md:text-xl font-bold tracking-wide">
              {[...marqueeSongs, ...marqueeSongs].map((s, idx) => (
                <span key={`${s.id}-${idx}`} className="inline-flex items-center mx-6 whitespace-nowrap">
                  <span className="text-lime-300 font-lcd mr-2 osd-shadow">{s.code}</span>
                  <span className="text-yellow-200 osd-shadow">{s.title}</span>
                  <span className="text-cyan-300 ml-2 text-base font-normal">({s.artist})</span>
                  <span className="text-amber-400 ml-6">★</span>
                </span>
              ))}
            </div>
          ) : (
            <div className="text-center font-osd text-yellow-300 tracking-widest">
              ★ WELCOME TO PLATINUM FAM VIDEOKE • SCAN QR TO PICK YOUR FAVORITE SONG ★
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
