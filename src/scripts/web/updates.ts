/*
  The service worker keeps one version of the app in its cache: this page, its
  scripts and the renderer, together. A new version installs next to the old
  one and waits. The notice lets the user restart into it now. If the user
  does not, the new version starts the next time the app opens. A restart
  reloads the page, so an open document closes, and the button says so. Changes
  that were never saved stop the first click, as they stop opening another file.
*/
import type { Shell } from './shell';
import { find } from './find';

export async function startWorker(shell: () => Shell | null) {
  if (!('serviceWorker' in navigator)) return;
  let registration: ServiceWorkerRegistration;
  try {
    registration = await navigator.serviceWorker.register('/web-sw.js', { scope: '/web' });
  } catch {
    // The app still works online without the worker.
    return;
  }

  const notice = find('[data-web-update]');
  const nowBtn = find<HTMLButtonElement>('[data-web-update-now]');
  const laterBtn = find<HTMLButtonElement>('[data-web-update-later]');
  if (!notice || !nowBtn || !laterBtn) return;

  // The first worker of a page takes control without a new version, so only
  // a worker that comes while another one is in control is an update.
  const showIfWaiting = () => {
    if (registration.waiting && navigator.serviceWorker.controller) notice.hidden = false;
  };
  showIfWaiting();
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') showIfWaiting();
    });
  });

  let restarting = false;
  nowBtn.addEventListener('click', async () => {
    if (await shell()?.wouldDiscard()) return;
    restarting = true;
    registration.waiting?.postMessage({ type: 'skipWaiting' });
  });
  laterBtn.addEventListener('click', () => {
    notice.hidden = true;
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (restarting) window.location.reload();
  });

  // The browser looks for a new worker when the page loads. An app window
  // can stay open for days, so it looks again every hour as well.
  window.setInterval(() => void registration.update().catch(() => {}), 60 * 60 * 1000);
}
