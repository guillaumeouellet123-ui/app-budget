import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { App } from './App';
import './styles.css';

/** Service worker : mode hors ligne et mises à jour contrôlées (bandeau « Nouvelle version »). */
function Root() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading) { reloading = true; location.reload(); } });
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').then(reg => {
      if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) setWaiting(nw); });
      });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
  }, []);
  return <App updateReady={!!waiting} applyUpdate={() => waiting?.postMessage('SKIP_WAITING')} />;
}

render(<Root />, document.getElementById('root')!);
