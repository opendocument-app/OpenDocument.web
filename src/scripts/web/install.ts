/* The app as an installed one: the button that installs it, and the way out of
   its window. */
import { t } from '@opendocument/viewer/strings';
import { find } from './find';

/** True when the page runs as the installed app, not in a browser tab. */
function standalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as any).standalone === true
  );
}

/*
  The logo links to the website. In the installed app, a link out of the scope
  of the app would open the website in the app window, so it opens in the
  browser instead.
*/
export function keepHomeOutside() {
  const home = find<HTMLAnchorElement>('[data-web-home]');
  if (!home || !standalone()) return;
  home.target = '_blank';
  home.rel = 'noopener';
  home.title = t('web.openSiteInBrowser');
}

/*
  The install button shows only on a computer, because on a phone the store
  apps come first. The manifest says the same to Chrome on Android with
  `prefer_related_applications`.

  Chrome and Edge send `beforeinstallprompt` when the app can be installed,
  and the button opens their dialog. Safari 17 and later on macOS can add the
  page to the Dock, but it sends no event, so the button there opens a hint.
  Firefox can do neither, so it shows no button.
*/
export function offerInstall() {
  if (standalone() || document.documentElement.dataset.platform !== 'desktop') return;
  const installBtn = find<HTMLButtonElement>('[data-web-install]');
  const dockBtn = find<HTMLButtonElement>('[data-web-dock]');
  if (!installBtn || !dockBtn) return;

  let prompt: any = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    // Without this, the browser shows its own banner as well as our button.
    e.preventDefault();
    prompt = e;
    installBtn.hidden = false;
  });
  installBtn.addEventListener('click', async () => {
    if (!prompt) return;
    prompt.prompt();
    await prompt.userChoice;
    // An event can show its dialog only once. If the user said no, the browser
    // sends a new event later, and the button comes back with it.
    prompt = null;
    installBtn.hidden = true;
  });
  window.addEventListener('appinstalled', () => {
    prompt = null;
    installBtn.hidden = true;
  });

  const ua = navigator.userAgent;
  const safari = /Safari\//.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(ua);
  const version = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0);
  if (safari && version >= 17) dockBtn.hidden = false;
}
