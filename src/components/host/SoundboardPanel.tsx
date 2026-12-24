import { Sparkles } from 'lucide-react';
import type { SoundboardClip } from '../../../shared/types';
import type { KaraokeTransport } from '../../lib/socket';

interface SoundboardPanelProps {
  socket: KaraokeTransport;
}

const CLIPS: Array<{
  id: SoundboardClip;
  emoji: string;
  label: string;
  sub: string;
  cls: string;
}> = [
  {
    id: 'applause',
    emoji: '👏',
    label: 'PALAKPAK!',
    sub: 'Crowd Applause [F1]',
    cls: 'from-amber-600/30 to-amber-900/30 border-amber-400/50 hover:from-amber-600/50 text-amber-200',
  },
  {
    id: 'cheer',
    emoji: '🎉',
    label: 'HIYAW / CHEER!',
    sub: 'Party Whistle + Crowd [F2]',
    cls: 'from-emerald-600/30 to-emerald-900/30 border-emerald-400/50 hover:from-emerald-600/50 text-emerald-200',
  },
  {
    id: 'drumroll',
    emoji: '🥁',
    label: 'DRUMROLL',
    sub: 'Suspense + Crash [F3]',
    cls: 'from-indigo-600/30 to-indigo-900/30 border-indigo-400/50 hover:from-indigo-600/50 text-indigo-200',
  },
  {
    id: 'airhorn',
    emoji: '📣',
    label: 'FIESTA AIRHORN',
    sub: 'Triple Party Horn [F4]',
    cls: 'from-rose-600/30 to-rose-900/30 border-rose-400/50 hover:from-rose-600/50 text-rose-200',
  },
];

export function SoundboardPanel({ socket }: SoundboardPanelProps) {
  return (
    <div
      style={{ animationDelay: '70ms' }}
      className="animate-fade-up glass-panel border border-slate-800 rounded-2xl p-4"
    >
      <div className="flex items-center gap-2 font-osd text-sm font-bold text-yellow-300 tracking-wider uppercase mb-3">
        <Sparkles className="w-4 h-4" />
        PARTY SOUNDBOARD SFX (PLAYS LIVE ON TV)
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {CLIPS.map((c) => (
          <button
            key={c.id}
            onClick={() => socket.emit('host:sfx', { clip: c.id })}
            className={`group px-4 py-3 rounded-xl bg-gradient-to-b border text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0 active:scale-95 ${c.cls}`}
          >
            <div className="text-xl leading-none mb-1 inline-block group-hover:scale-115 transition-transform duration-200">
              {c.emoji}
            </div>
            <div className="font-osd font-bold text-sm tracking-wider">{c.label}</div>
            <div className="text-[11px] opacity-75">{c.sub}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
