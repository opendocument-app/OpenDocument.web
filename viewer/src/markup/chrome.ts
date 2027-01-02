/*
  Everything of an open document but the document: the bar, the strips under
  it, and the popups. The parts hide themselves until the document says they
  apply; see `../document-view.ts`.
*/
import { bar } from './bar';
import { editStrip } from './edit-strip';
import { findStrip } from './find-strip';
import { html, type Html, type Translate } from './html';
import { icon } from './icons';
import { readStrip } from './read-strip';
import { textSize } from './text-size';

interface Props {
  class?: string;
  end?: Html;
  lead?: Html;
  trailing?: Html;
}

export const chrome = (
  t: Translate,
  {
    class: className = 'border-b border-outline-variant bg-surface-container px-4 py-2.5',
    lead,
    trailing,
    end,
  }: Props = {},
) => html`
${bar(t, { class: className, lead, trailing, end })}
${readStrip(t)}
${findStrip(t)}
${editStrip(t)}

<!-- The way out of a slide show where the browser has no full screen for a
     page, as on an iPhone, which has no Escape key either. -->
<button
  data-viewer-present-stop
  hidden
  type="button"
  title="${t('viewer.endShowShortcut')}"
  aria-label="${t('viewer.endShow')}"
  class="fixed right-3 top-3 z-[60] flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white"
>
  ${icon('close', 'h-5 w-5')}
</button>

${textSize(t)}

<!-- What went wrong with an edit, and the one warning before edits nobody
     saved are thrown away. Above the notes, because it is news. -->
<p
  data-viewer-alert
  hidden
  class="shrink-0 border-b border-outline-variant px-4 py-2 text-xs leading-relaxed"
>
</p>

<!-- The formula cells the page could not compute after an edit; stays up
     while there are any. -->
<p
  data-viewer-stale
  hidden
  class="shrink-0 border-b border-outline-variant bg-surface-variant/40 px-4 py-2 text-xs leading-relaxed text-on-surface-variant"
>
</p>

<!-- Only ever shown for a sheet the cell budget cut; see sheet-notes.ts. -->
<p
  data-viewer-cut
  hidden
  class="shrink-0 border-b border-outline-variant bg-surface-variant/40 px-4 py-2 text-xs leading-relaxed text-on-surface-variant"
>
</p>
`;
