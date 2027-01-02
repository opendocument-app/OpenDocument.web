/* The strip of tools, and what its tools open. */
import { commentForm } from './comment-form';
import { html, type Translate } from './html';
import { signaturePad } from './signature-pad';
import { toolStrip } from './tool-strip';

export const editStrip = (t: Translate) => html`
${toolStrip(t)}
${commentForm(t)}
${signaturePad(t)}

<!-- The palette of the colour tools, under the arrow that opened it: the
     colours picked last, the colours on the page, the apps' forty, and the
     browser's picker. The viewer fills it. -->
<div
  data-viewer-palette
  hidden
  role="dialog"
  aria-label="${t('viewer.colors')}"
  class="fixed z-50 w-[17.5rem] rounded-xl border border-outline-variant bg-surface p-3 shadow-lg"
>
</div>
`;
