import { useEffect, useState } from 'react';

interface ScenicBackdropProps {
  localBackgrounds: string[];
  customBackdropUrls: string[];
  seedKey?: string;
}

const BUILTIN_SCENES = [
  'boracay-sunset',
  'manila-night',
  'golden-ocean',
  'tagaytay-dawn',
  'fiesta-sky',
  'platinum-stage',
] as const;

type BuiltinScene = (typeof BUILTIN_SCENES)[number];

function BuiltinSceneVisual({ scene }: { scene: BuiltinScene }) {
  if (scene === 'boracay-sunset') {
    return (
      <div className="absolute inset-0 overflow-hidden bg-gradient-to-b from-[#17124d] via-[#9a3412] via-60% to-[#0b1f44]">
        {/* Glowing Tropical Sun */}
        <div
          className="absolute left-1/2 -translate-x-1/2 bottom-[36%] w-72 h-72 rounded-full blur-md opacity-90 animate-pulse"
          style={{
            background:
              'radial-gradient(circle, #fef08a 0%, #fb923c 45%, rgba(234,88,12,0) 72%)',
          }}
        />
        {/* Shimmering Ocean */}
        <div className="absolute inset-x-0 bottom-0 h-[40%] bg-gradient-to-b from-[#ea580c]/45 via-[#1e3a8a]/85 to-[#020617]" />
        <div
          className="absolute left-1/2 -translate-x-1/2 bottom-0 w-96 h-[38%] opacity-45 blur-xl"
          style={{
            background: 'linear-gradient(to bottom, #fde047, rgba(251,146,60,0.1))',
          }}
        />
        {/* Stylized Palm Silhouettes */}
        <svg
          viewBox="0 0 1200 600"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-0 w-full h-[55%] opacity-75"
        >
          <path d="M0,600 L0,460 Q220,420 420,480 T880,470 L1200,440 L1200,600 Z" fill="#030712" />
          <path d="M110,500 Q130,310 175,210" stroke="#030712" strokeWidth="18" fill="none" />
          <path d="M175,210 Q90,175 40,225 M175,210 Q130,140 85,150 M175,210 Q235,160 285,205 M175,210 Q220,210 260,260" stroke="#030712" strokeWidth="11" strokeLinecap="round" fill="none" />
          <path d="M1080,510 Q1055,330 1015,235" stroke="#030712" strokeWidth="16" fill="none" />
          <path d="M1015,235 Q945,195 895,245 M1015,235 Q990,165 940,175 M1015,235 Q1080,185 1135,230" stroke="#030712" strokeWidth="10" strokeLinecap="round" fill="none" />
        </svg>
      </div>
    );
  }

  if (scene === 'manila-night') {
    return (
      <div className="absolute inset-0 overflow-hidden bg-gradient-to-b from-[#04071d] via-[#171147] via-55% to-[#0b041c]">
        {/* Distant Neon Horizon Glow */}
        <div
          className="absolute inset-x-0 bottom-[34%] h-48 blur-3xl opacity-55"
          style={{
            background:
              'linear-gradient(90deg, rgba(236,72,153,0.5), rgba(56,189,248,0.55), rgba(250,204,21,0.45))',
          }}
        />
        {/* Retro Skyline Silhouette */}
        <svg
          viewBox="0 0 1200 400"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-[34%] w-full h-44 opacity-85"
        >
          <path
            d="M0,400 L0,250 L60,250 L60,180 L110,180 L110,270 L170,270 L170,130 L230,130 L230,240 L290,240 L290,160 L355,160 L355,220 L420,220 L420,90 L485,90 L485,230 L560,230 L560,150 L625,150 L625,210 L700,210 L700,110 L765,110 L765,245 L840,245 L840,170 L910,170 L910,230 L980,230 L980,140 L1050,140 L1050,220 L1120,220 L1120,185 L1200,185 L1200,400 Z"
            fill="#070a1f"
          />
        </svg>
        {/* Classic Neon Highway Floor */}
        <div
          className="absolute inset-x-0 bottom-0 h-[36%] opacity-45"
          style={{
            backgroundImage:
              'linear-gradient(to bottom, rgba(56,189,248,0.3) 1px, transparent 1px), linear-gradient(to right, rgba(236,72,153,0.28) 1px, transparent 1px)',
            backgroundSize: '64px 36px',
            transform: 'perspective(400px) rotateX(58deg)',
            transformOrigin: 'top center',
          }}
        />
      </div>
    );
  }

  if (scene === 'golden-ocean') {
    return (
      <div className="absolute inset-0 overflow-hidden bg-gradient-to-b from-[#0c4a6e] via-[#0284c7] via-48% to-[#082f49]">
        <div
          className="absolute right-[18%] top-[16%] w-64 h-64 rounded-full blur-2xl opacity-70"
          style={{
            background: 'radial-gradient(circle, #fef9c3 0%, #f59e0b 45%, transparent 72%)',
          }}
        />
        <div className="absolute inset-x-0 bottom-0 h-[44%] bg-gradient-to-b from-[#0369a1]/70 via-[#0c4a6e]/90 to-[#020617]" />
        <div
          className="absolute inset-x-0 bottom-[26%] h-24 opacity-35 blur-md animate-pulse"
          style={{
            background:
              'repeating-linear-gradient(90deg, rgba(254,240,138,0.5) 0px, rgba(254,240,138,0.5) 40px, transparent 40px, transparent 110px)',
          }}
        />
      </div>
    );
  }

  if (scene === 'tagaytay-dawn') {
    return (
      <div className="absolute inset-0 overflow-hidden bg-gradient-to-b from-[#1e1b4b] via-[#6d28d9] via-45% to-[#0f172a]">
        <div
          className="absolute left-1/2 -translate-x-1/2 top-[22%] w-[520px] h-56 rounded-full blur-3xl opacity-55"
          style={{ background: 'radial-gradient(circle, #fbcfe8 0%, #f97316 55%, transparent 75%)' }}
        />
        <svg viewBox="0 0 1200 600" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
          <path d="M0,600 L0,360 Q240,220 520,340 T1200,310 L1200,600 Z" fill="#1e1b4b" opacity="0.78" />
          <path d="M0,600 L0,430 Q320,310 640,420 T1200,390 L1200,600 Z" fill="#0f172a" opacity="0.9" />
          <path d="M0,600 L0,490 Q400,420 820,500 T1200,470 L1200,600 Z" fill="#020617" />
        </svg>
      </div>
    );
  }

  if (scene === 'fiesta-sky') {
    return (
      <div className="absolute inset-0 overflow-hidden bg-gradient-to-b from-[#060924] via-[#172554] to-[#020617]">
        {/* Warm Floating Fiesta Lantern Glows */}
        <div className="absolute left-[14%] top-[24%] w-24 h-24 rounded-full bg-amber-400/30 blur-2xl animate-pulse" />
        <div className="absolute left-[38%] top-[15%] w-32 h-32 rounded-full bg-rose-400/25 blur-2xl animate-pulse [animation-delay:700ms]" />
        <div className="absolute right-[22%] top-[28%] w-28 h-28 rounded-full bg-yellow-300/30 blur-2xl animate-pulse [animation-delay:1400ms]" />
        <div className="absolute right-[10%] top-[52%] w-36 h-36 rounded-full bg-cyan-400/20 blur-3xl animate-pulse [animation-delay:1100ms]" />
        <div
          className="absolute inset-0 opacity-65"
          style={{
            backgroundImage:
              'radial-gradient(2px 2px at 10% 20%, #fff, transparent), radial-gradient(2px 2px at 26% 14%, #fde047, transparent), radial-gradient(3px 3px at 44% 28%, #fff, transparent), radial-gradient(2px 2px at 64% 16%, #bae6fd, transparent), radial-gradient(2px 2px at 80% 34%, #fef08a, transparent), radial-gradient(2px 2px at 90% 12%, #fff, transparent), radial-gradient(2px 2px at 18% 48%, #f9a8d4, transparent), radial-gradient(2px 2px at 74% 46%, #fff, transparent)',
          }}
        />
      </div>
    );
  }

  // platinum-stage
  return (
    <div className="absolute inset-0 overflow-hidden bg-gradient-to-b from-[#040c2c] via-[#0e2269] to-[#020617]">
      {/* Sweeping Concert Stage Spotlight Cones */}
      <div
        className="absolute -top-12 left-[18%] w-64 h-[130%] opacity-25 blur-xl rotate-[18deg] animate-pulse"
        style={{ background: 'linear-gradient(to bottom, #38bdf8, transparent 80%)' }}
      />
      <div
        className="absolute -top-12 right-[18%] w-64 h-[130%] opacity-25 blur-xl -rotate-[18deg] animate-pulse [animation-delay:900ms]"
        style={{ background: 'linear-gradient(to bottom, #facc15, transparent 80%)' }}
      />
      <div
        className="absolute -top-10 left-1/2 -translate-x-1/2 w-80 h-[120%] opacity-20 blur-2xl"
        style={{ background: 'linear-gradient(to bottom, #c084fc, transparent 78%)' }}
      />
    </div>
  );
}

export function ScenicBackdrop({
  localBackgrounds,
  customBackdropUrls,
  seedKey = '',
}: ScenicBackdropProps) {
  const customMedia = [...localBackgrounds, ...customBackdropUrls].filter(Boolean);
  const hasCustom = customMedia.length > 0;

  const [index, setIndex] = useState(() => {
    let hash = 0;
    for (let i = 0; i < seedKey.length; i++) hash = (hash * 31 + seedKey.charCodeAt(i)) >>> 0;
    return hash % (hasCustom ? customMedia.length : BUILTIN_SCENES.length);
  });

  // Rotate scene gently on new song
  useEffect(() => {
    setIndex((prev) => (prev + 1) % (hasCustom ? customMedia.length : BUILTIN_SCENES.length));
  }, [seedKey, hasCustom, customMedia.length]);

  // Smooth periodic rotation every 34 seconds during long ballads
  useEffect(() => {
    const count = hasCustom ? customMedia.length : BUILTIN_SCENES.length;
    if (count <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % count);
    }, 34000);
    return () => clearInterval(timer);
  }, [hasCustom, customMedia.length]);

  const currentMedia = hasCustom ? customMedia[index % customMedia.length] : null;
  const isVideo = currentMedia ? /\.(mp4|webm|mov)(\?.*)?$/i.test(currentMedia) : false;

  return (
    <div className="fixed inset-0 z-10 overflow-hidden select-none pointer-events-none bg-[#040817]">
      {currentMedia ? (
        isVideo ? (
          <video
            key={currentMedia}
            src={currentMedia}
            autoPlay
            loop
            muted
            playsInline
            className="w-full h-full object-cover brightness-[0.82]"
          />
        ) : (
          <img
            key={currentMedia}
            src={currentMedia}
            alt="Scenic videoke background"
            className="w-full h-full object-cover brightness-[0.82] transition-opacity duration-1000"
          />
        )
      ) : (
        <BuiltinSceneVisual scene={BUILTIN_SCENES[index % BUILTIN_SCENES.length]} />
      )}

      {/* Lower-third subtle legibility gradient & classic CRT scanline texture */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/75" />
      <div className="absolute inset-0 tv-scanlines opacity-80" />
    </div>
  );
}
