import { useEffect, useState } from 'react';

/**
 * Registers the offline shell. Only production builds have a stable `sw.js`
 * next to `index.html`; in `vite dev` the module is served from memory and a
 * worker would only cache half-built chunks, so it stays off there.
 */
export function registerServiceWorker() {
  if (!import.meta.env.PROD) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  const base = import.meta.env.BASE_URL || '/';
  const register = () => {
    /* The build id in the URL makes every deploy a new worker, so the previous
       shell cache is dropped instead of being reused with old asset names. */
    navigator.serviceWorker.register(`${base}sw.js?v=${__BUILD_ID__}`, { scope: base }).catch(() => {
      /* offline support is optional; a failed registration never blocks the app */
    });
  };

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

/** True while the browser reports a connection. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    setOnline(navigator.onLine);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return online;
}
