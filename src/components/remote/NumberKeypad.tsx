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

  const hasNotFound = !feedback && !matchedSong && digits.length >= 5;
  const isErrorState = feedback?.type === 'err' || hasNotFound;
  const isReadyState = Boolean(matchedSong) && !submitting;

  return (
    <div className="bg-gradient-to-b from-slate-900 via-[#101829] to-[#070b15] border-t-2 border-yellow-400/80 px-3 pt-2.5 pb-3 shadow-[0_-12px_34px_rgba(0,0,0,0.85)] shrink-0 select-none">
      {/* Classic Retro Videoke Backlit LCD Display Strip */}
      <div
        key={isErrorState ? `err-${digits}-${feedback?.text ?? ''}` : 'lcd'}
        className={`lcd-screen rounded-xl border-2 px-3 py-2 mb-2.5 flex items-center justify-between gap-2.5 min-h-[56px] transition-all duration-200 ${
          isErrorState
            ? 'border-rose-500/80 shadow-[0_0_16px_rgba(244,63,94,0.25)] animate-shake'
            : matchedSong || feedback?.type === 'ok'
              ? 'border-lime-400/85 shadow-[0_0_18px_rgba(132,204,22,0.24)]'
              : 'border-emerald-500/60'
        }`}
      >
        {/* 5 Individual Animated Digit Slots */}
        <div className="flex items-center gap-1 shrink-0 font-lcd text-2xl sm:text-3xl font-extrabold">
          {[0, 1, 2, 3, 4].map((idx) => {
            const ch = digits[idx];
            const isCursor = idx === digits.length && !feedback;
            return (
              <span
                key={ch ? `slot-${idx}-${ch}` : `empty-${idx}`}
                className={`w-5 sm:w-6 text-center rounded ${
                  ch
                    ? 'text-lime-300 animate-digit-pop drop-shadow-[0_0_8px_rgba(132,204,22,0.65)]'
                    : isCursor
                      ? 'text-emerald-400/90 animate-lcd-cursor'
                      : 'text-emerald-800/70'
                }`}
              >
                {ch ?? '_'}
              </span>
            );
          })}
        </div>

        <div className="flex-1 min-w-0 text-right">
          {feedback ? (
            <div
              key={feedback.text}
              className={`animate-fade-in text-xs sm:text-sm font-osd font-bold leading-tight truncate ${
                feedback.type === 'ok' ? 'text-lime-300' : 'text-rose-400'
              }`}
            >
              {feedback.text}
            </div>
          ) : matchedSong ? (
            <div key={matchedSong.code} className="animate-fade-in">
              <div className="text-xs sm:text-sm font-bold text-yellow-300 truncate leading-tight">
                {matchedSong.title}
              </div>
              <div className="text-[11px] text-emerald-200/85 truncate leading-tight">
                {matchedSong.artist}
              </div>
            </div>
          ) : hasNotFound ? (
            <div className="animate-fade-in text-xs font-osd font-bold text-rose-400 tracking-wider">
              SONG NUMBER NOT FOUND
            </div>
          ) : (
            <div className="text-[11px] font-osd text-emerald-300/75 tracking-wider uppercase leading-tight">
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
            className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-slate-700 to-slate-800 border border-slate-500/80 text-white font-lcd text-2xl font-extrabold active:from-yellow-300 active:to-amber-500 active:text-slate-950 active:border-yellow-200"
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
          className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-rose-700 to-rose-900 border border-rose-500/75 text-rose-100 font-osd text-sm font-bold tracking-wider flex items-center justify-center gap-1"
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
            className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-slate-700 to-slate-800 border border-slate-500/80 text-white font-lcd text-2xl font-extrabold active:from-yellow-300 active:to-amber-500 active:text-slate-950 active:border-yellow-200"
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
          className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-amber-600 to-amber-800 border border-amber-400/75 text-amber-50 font-osd text-sm font-bold tracking-wider flex items-center justify-center gap-1"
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
            className="keypad-btn h-12 rounded-xl bg-gradient-to-b from-slate-700 to-slate-800 border border-slate-500/80 text-white font-lcd text-2xl font-extrabold active:from-yellow-300 active:to-amber-500 active:text-slate-950 active:border-yellow-200"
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
          className={`keypad-btn row-span-2 rounded-xl bg-gradient-to-b from-lime-400 via-emerald-500 to-emerald-700 border border-lime-200/85 text-slate-950 font-osd font-extrabold text-sm tracking-wider flex flex-col items-center justify-center gap-1 disabled:opacity-45 disabled:grayscale ${
            isReadyState ? 'animate-reserve-ready' : ''
          }`}
        >
          <CornerDownLeft className="w-6 h-6 stroke-[2.6]" />
          <span>{submitting ? 'SENDING' : 'RESERVE'}</span>
        </button>

        {/* Row 4 */}
        <button
          type="button"
          onClick={() => pressDigit('0')}
          className="keypad-btn col-span-3 h-12 rounded-xl bg-gradient-to-b from-slate-700 to-slate-800 border border-slate-500/80 text-white font-lcd text-2xl font-extrabold active:from-yellow-300 active:to-amber-500 active:text-slate-950 active:border-yellow-200"
        >
          0
        </button>
      </div>
    </div>
  );
}
