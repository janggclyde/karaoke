import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export type InstallPlatform = 'ios' | 'android' | 'desktop';

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let installedFlag = false;
const subscribers = new Set<() => void>();

function notifySubscribers(): void {
  for (const fn of subscribers) fn();
}

export function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (installedFlag) return true;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
      nav.standalone
  );
}

export function detectInstallPlatform(): InstallPlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

let pwaListenersAttached = false;

export function initPwaSupport(): void {
  if (typeof window === 'undefined' || pwaListenersAttached) return;
  pwaListenersAttached = true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    installedFlag = true;
    deferredInstallPrompt = null;
    notifySubscribers();
  });

  const mql = window.matchMedia?.('(display-mode: standalone)');
  mql?.addEventListener?.('change', () => {
    notifySubscribers();
  });

  // Register Service Worker in production builds (or HTTPS / localhost) so browser enables Web App install
  if ('serviceWorker' in navigator && window.isSecureContext && import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    });
  }
}

export function usePwaInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    initPwaSupport();
    const rerender = () => setTick((n) => n + 1);
    subscribers.add(rerender);
    return () => {
      subscribers.delete(rerender);
    };
  }, []);

  const isInstalled = detectStandaloneMode();
  const canDirectPrompt = Boolean(deferredInstallPrompt) && !isInstalled;
  const platform = detectInstallPlatform();
  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;

  const triggerInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'manual'> => {
    if (!deferredInstallPrompt) return 'manual';
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        installedFlag = true;
        deferredInstallPrompt = null;
      }
      notifySubscribers();
      return choice.outcome;
    } catch {
      return 'manual';
    }
  }, []);

  return {
    isInstalled,
    canDirectPrompt,
    platform,
    isSecure,
    triggerInstall,
  };
}
