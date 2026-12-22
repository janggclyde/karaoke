import { Delete, CornerDownLeft, RotateCcw } from 'lucide-react';
import type { Song } from '../../../shared/types';

interface NumberKeypadProps {
  digits: string;
  matchedSong: Song | null;
  feedback: { type: 'ok' | 'err'; text: string } | null;
  submitting: boolean;
  onDigit: (digit: string) => void;
  onDelete: () => void;
  onClear: () => void;
  onReserve: () => void;
}

export function NumberKeypad({
  digits,
  matchedSong,
  feedback,
  submitting,
  onDigit,
  onDelete,
  onClear,
  onReserve,
}: NumberKeypadProps) {
  const pressDigit = (d: string) => {
    if (navigator.vibrate) navigator.vibrate(15);
    onDigit(d);
  };

  return (
    <div className="bg-gradient-to-b from-slate-900 via-[#111827] to-[#080d18] border-t-2 border-yellow-400/80 px-3 pt-2.5 pb-3 shadow-[0_-10px_30px_rgba(0,0,0,0.8)] shrink-0 select-none">
      {/* Classic Retro Videoke LCD Display Strip */}
      <div className="rounded-xl bg-[#051a10] border-2 border-emerald-500/60 px-3 py-2 mb-2.5 shadow-inner flex items-center justify-between gap-2 min-h-[54px]">
        <div className="font-lcd text-2xl sm:text-3xl font-extrabold tracking-[0.18em] text-lime-300 shrink-0 drop-shadow-[0_0_8px_rgba(132,204,22,0.5)]">
          {digits ? digits.padEnd(5, '_') : '_____'}
        </div>

        <div className="flex-1 min-w-0 text-right">
          {feedback ? (
            <div
              className={`text-xs sm:text-sm font-osd font-bold leading-tight truncate ${
                feedback.type === 'ok' ? 'text-lime-300' : 'text-rose-400'
              }`}
            >
              {feedback.text}
            </div>
          ) : matchedSong ? (
            <>
              <div className="text-xs sm:text-sm font-bold text-yellow-300 truncate leading-tight">
                {matchedSong.title}
              </div>
              <div className="text-[11px] text-emerald-200/80 truncate leading-tight">
                {matchedSong.artist}
              </div>
            </>
          ) : digits.length >= 5 ? (
            <div className="text-xs font-osd font-bold text-rose-400 tracking-wider">
              SONG NUMBER NOT FOUND
            </div>
          ) : (
            <div className="text-[11px] font-osd text-emerald-300/70 tracking-wider uppercase leading-tight">
              TYPE SONG NO. BELOW &amp; PRESS RESERVE
            </div>
          )}
        </div>
      </div>

      {/* Tactile Platinum Remote Keypad Grid */}
      <div className="grid grid-cols-4 gap-2">
        {/* Row 1 */}
        {['1', '2', '3'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => pressDigit(d)}
            className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-slate-700 to-slate-800 border border-slate-600 text-white font-lcd text-2xl font-extrabold active:from-yellow-400 active:to-amber-500 active:text-black"
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            if (navigator.vibrate) navigator.vibrate(20);
            onClear();
          }}
          className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-rose-700 to-rose-900 border border-rose-500/70 text-rose-100 font-osd text-sm font-bold tracking-wider flex items-center justify-center gap-1"
        >
          <RotateCcw className="w-4 h-4" />
          CLR
        </button>

        {/* Row 2 */}
        {['4', '5', '6'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => pressDigit(d)}
            className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-slate-700 to-slate-800 border border-slate-600 text-white font-lcd text-2xl font-extrabold active:from-yellow-400 active:to-amber-500 active:text-black"
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            if (navigator.vibrate) navigator.vibrate(15);
            onDelete();
          }}
          className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-amber-600 to-amber-800 border border-amber-400/70 text-amber-50 font-osd text-sm font-bold tracking-wider flex items-center justify-center gap-1"
        >
          <Delete className="w-4 h-4" />
          DEL
        </button>

        {/* Row 3 */}
        {['7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => pressDigit(d)}
            className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-slate-700 to-slate-800 border border-slate-600 text-white font-lcd text-2xl font-extrabold active:from-yellow-400 active:to-amber-500 active:text-black"
          >
            {d}
          </button>
        ))}

        {/* Tall Classic Green RESERVE Button spanning rows 3 & 4 */}
        <button
          type="button"
          disabled={submitting || !digits}
          onClick={() => {
            if (navigator.vibrate) navigator.vibrate([25, 30, 35]);
            onReserve();
          }}
          className="keypad-btn row-span-2 rounded-xl bg-gradient-to-b from-lime-400 via-emerald-500 to-emerald-700 border border-lime-200/80 text-slate-950 font-osd font-extrabold text-sm tracking-wider flex flex-col items-center justify-center gap-1 disabled:opacity-45 disabled:grayscale"
        >
          <CornerDownLeft className="w-6 h-6 stroke-[2.6]" />
          <span>RESERVE</span>
        </button>

        {/* Row 4 */}
        <button
          type="button"
          onClick={() => pressDigit('0')}
          className="keypad-btn col-span-3 h-12 rounded-xl bg-gradient-to-b from-slate-700 to-slate-800 border border-slate-600 text-white font-lcd text-2xl font-extrabold active:from-yellow-400 active:to-amber-500 active:text-black"
        >
          0
        </button>
      </div>
    </div>
  );
}
