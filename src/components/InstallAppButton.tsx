import { useState } from 'react';
import { CheckCircle2, Download, Lock, Monitor, Share, Smartphone, X } from 'lucide-react';
import { usePwaInstall } from '../lib/pwa';

interface InstallAppButtonProps {
  variant?: 'hero' | 'header' | 'icon';
  httpsPort?: number;
}

export function InstallAppButton({
  variant = 'header',
  httpsPort = 3457,
}: InstallAppButtonProps) {
  const { isInstalled, canDirectPrompt, platform, isSecure, triggerInstall } = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) {
    if (variant !== 'hero') return null;
    return (
      <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-950/85 border border-emerald-400/60 text-emerald-200 text-xs font-osd font-bold tracking-wider">
        <CheckCircle2 className="w-4 h-4 text-lime-400" />
        WEB APP INSTALLED
      </div>
    );
  }

  const handleClick = async () => {
    if (canDirectPrompt) {
      const outcome = await triggerInstall();
      if (outcome !== 'manual') return;
    }
    setGuideOpen(true);
  };

  const openSecureHttpsInstaller = () => {
    const url = new URL(window.location.href);
    url.protocol = 'https:';
    url.port = String(httpsPort);
    window.location.href = url.toString();
  };

  return (
    <>
      {variant === 'hero' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-yellow-300 via-yellow-400 to-amber-400 hover:from-yellow-200 hover:to-amber-300 text-slate-950 font-osd font-extrabold text-sm tracking-wider shadow-[0_0_26px_rgba(250,204,21,0.38)] hover:-translate-y-0.5 active:scale-95 transition-all cursor-pointer"
        >
          <Download className="w-4 h-4" />
          DOWNLOAD WEB APP
        </button>
      ) : variant === 'icon' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          title="Download / Install Web App"
          aria-label="Download Web App"
          className="px-2 py-1.5 rounded-lg bg-slate-950 border border-yellow-400/50 hover:border-yellow-300 text-yellow-300 active:scale-95 transition-all shrink-0 flex items-center gap-1 text-xs font-osd font-bold"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="px-3 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-yellow-400/60 hover:-translate-y-0.5 active:scale-95 transition-all duration-200 text-xs font-osd font-bold tracking-wider flex items-center gap-1.5 text-yellow-200 cursor-pointer"
        >
          <Download className="w-4 h-4 text-yellow-300" />
          DOWNLOAD APP
        </button>
      )}

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="max-w-md w-full glass-panel border-2 border-yellow-400/80 rounded-2xl p-5 text-left text-white space-y-4 shadow-[0_0_50px_rgba(250,204,21,0.28)] animate-fade-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-osd text-xl font-extrabold text-gold-shimmer tracking-wider flex items-center gap-2">
                  <Download className="w-5 h-5 text-yellow-300 shrink-0" />
                  INSTALL VIDEOKE WEB APP
                </div>
                <p className="text-xs text-slate-300 mt-1">
                  Run Platinum Fam Videoke as a fullscreen desktop or phone app with offline
                  app-shell &amp; songbook caching.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isSecure && (
              <div className="rounded-xl bg-amber-950/85 border border-amber-400/70 p-3 space-y-2 text-xs text-amber-100">
                <div className="font-osd font-bold text-yellow-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  LOCAL WI-FI HTTPS REQUIRED TO INSTALL
                </div>
                <p>
                  Browsers only enable Web App installation on <code className="text-yellow-200">localhost</code> or{' '}
                  <code className="text-yellow-200">https://</code>. Switch to the built-in HTTPS port first:
                </p>
                <button
                  type="button"
                  onClick={openSecureHttpsInstaller}
                  className="w-full py-2 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 font-osd font-extrabold tracking-wider"
                >
                  SWITCH TO HTTPS &amp; INSTALL
                </button>
              </div>
            )}

            {platform === 'ios' ? (
              <div className="rounded-xl bg-slate-900/90 border border-cyan-400/40 p-3.5 space-y-2 text-xs text-slate-200">
                <div className="font-osd font-bold text-cyan-300 tracking-wider flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4" />
                  IPHONE / IPAD (SAFARI)
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-300">
                  <li>
                    Tap the <strong className="text-white">Share</strong> button{' '}
                    <Share className="w-3.5 h-3.5 inline text-cyan-300" /> in Safari&apos;s toolbar.
                  </li>
                  <li>
                    Scroll down and tap <strong className="text-yellow-300">Add to Home Screen</strong>.
                  </li>
                  <li>
                    Tap <strong className="text-lime-300">Add</strong> to launch Videoke as a standalone app!
                  </li>
                </ol>
              </div>
            ) : platform === 'android' ? (
              <div className="rounded-xl bg-slate-900/90 border border-lime-400/40 p-3.5 space-y-2 text-xs text-slate-200">
                <div className="font-osd font-bold text-lime-300 tracking-wider flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4" />
                  ANDROID (CHROME / EDGE)
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-300">
                  <li>
                    Tap the browser menu <strong className="text-white">⋮</strong> in the top-right corner.
                  </li>
                  <li>
                    Select <strong className="text-yellow-300">Install app</strong> or{' '}
                    <strong className="text-yellow-300">Add to Home screen</strong>.
                  </li>
                  <li>
                    Confirm <strong className="text-lime-300">Install</strong> to add Videoke to your apps!
                  </li>
                </ol>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-900/90 border border-cyan-400/40 p-3.5 space-y-2 text-xs text-slate-200">
                <div className="font-osd font-bold text-cyan-300 tracking-wider flex items-center gap-1.5">
                  <Monitor className="w-4 h-4" />
                  WINDOWS / MAC / DESKTOP (CHROME &amp; EDGE)
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-300">
                  <li>
                    Click the <strong className="text-yellow-300">Install Platinum Fam Videoke</strong>{' '}
                    icon in the right side of your browser&apos;s address bar.
                  </li>
                  <li>
                    Or open browser menu <strong className="text-white">⋮ / ⋯</strong> →{' '}
                    <strong className="text-white">Cast, save, and share</strong> (or{' '}
                    <strong className="text-white">Apps</strong>) →{' '}
                    <strong className="text-lime-300">Install page as app</strong>.
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-osd font-bold text-xs tracking-wider"
            >
              GOT IT
            </button>
          </div>
        </div>
      )}
    </>
  );
}
