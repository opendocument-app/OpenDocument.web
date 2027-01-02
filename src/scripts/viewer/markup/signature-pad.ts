/*
  The pad a signature is drawn on, and what to do with it then.
*/
import { html, type Translate } from './html';

export const signaturePad = (t: Translate) => html`
<!-- The signature pad. White in both themes, as the page it goes on is. -->
<dialog
  data-viewer-sign
  aria-label="${t('viewer.drawSignature')}"
  class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-outline-variant bg-surface p-4 text-on-surface shadow-xl backdrop:bg-black/40"
>
  <p class="text-sm font-medium">${t('viewer.drawSignature')}</p>
  <canvas data-viewer-sign-pad class="mt-3 h-44 w-full touch-none rounded-xl border border-outline bg-white"></canvas>
  <label class="mt-3 flex items-center gap-2 text-xs text-on-surface-variant">
    <input data-viewer-sign-keep type="checkbox" />
    ${t('viewer.keepSignature')}
  </label>
  <p class="mt-2 text-xs text-on-surface-variant">${t('viewer.signatureNote')}</p>
  <div class="mt-4 flex justify-end gap-2 text-sm font-medium">
    <button data-viewer-sign-clear type="button" class="mr-auto rounded-full px-3 py-1.5 transition-colors hover:bg-surface-container">${t('viewer.clear')}</button>
    <button data-viewer-sign-cancel type="button" class="rounded-full px-3 py-1.5 transition-colors hover:bg-surface-container">${t('viewer.cancel')}</button>
    <button data-viewer-sign-done disabled type="button" class="rounded-full bg-primary px-4 py-1.5 text-on-primary transition-opacity hover:opacity-90 disabled:opacity-40">${t('viewer.done')}</button>
  </div>
</dialog>

<!-- While the signature tool is armed. It lets go once the signature is
     placed, and this goes with it. -->
<p
  data-viewer-sign-toast
  hidden
  role="status"
  class="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md bg-on-surface px-4 py-2.5 text-sm text-surface shadow-lg"
>${t('viewer.signatureToast')}</p>
`;
