import { useCallback, useEffect, useState } from 'react';
import { fetchGuestTrialSeconds } from './api/transcribe';

const USED_KEY = 'ehs.guest-trial-used';

function wasUsed(): boolean {
  try {
    return localStorage.getItem(USED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * One free clip per browser for signed-out visitors. The server enforces the real
 * limits; this only decides whether to offer the trial.
 */
export function useGuestTrial(isGuest: boolean) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!isGuest || wasUsed()) return;
    const controller = new AbortController();
    void fetchGuestTrialSeconds(controller.signal).then((value) => {
      if (!controller.signal.aborted) setSeconds(value);
    });
    return () => controller.abort();
  }, [isGuest]);

  const markUsed = useCallback(() => {
    try {
      localStorage.setItem(USED_KEY, '1');
    } catch {}
    setSeconds(0);
  }, []);

  return { seconds: isGuest ? seconds : 0, markUsed };
}
