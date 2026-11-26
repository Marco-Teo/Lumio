'use client';
import { useEffect } from 'react';

// No persisted browser cache: refresh only while visible, on return and explicit local changes.
export function useVisibleRefresh(refresh: () => void, eventName?: string) {
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = window.setInterval(update, 30_000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    if (eventName) window.addEventListener(eventName, update);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
      if (eventName) window.removeEventListener(eventName, update);
    };
  }, [refresh, eventName]);
}
