import { useEffect, useState } from 'react';

/**
 * Battery-aware countdown clock:
 * - Only ticks while `enabled` is true (i.e. at least one live TTL countdown exists)
 * - Immediately pauses when the browser tab is hidden (`visibilitychange`)
 * - Snaps back to fresh `Date.now()` as soon as the user returns to the tab
 */
export function useSmartClock(enabled: boolean, intervalMs = 1000): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return;

    let timer: number | null = null;

    const start = () => {
      if (timer !== null || document.hidden) return;
      setNowMs(Date.now());
      timer = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    };

    const stop = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, intervalMs]);

  return nowMs;
}
