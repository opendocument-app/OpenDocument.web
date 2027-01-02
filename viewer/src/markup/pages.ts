/* A whole window of the viewer. */
import { appHome } from './app-home';
import { chrome } from './chrome';
import { html, type Html, type Translate } from './html';
import { overview } from './overview';
import { panel } from './panel';
import { sheetTabs } from './sheet-tabs';

const BAR = 'shrink-0 border-b border-outline-variant bg-surface-container px-3 py-2.5 sm:px-4';

/** Divides what the app puts first in the bar from the document. */
const divider = html`<span data-viewer-open hidden class="hidden h-5 w-px shrink-0 bg-outline-variant sm:block"></span>`;

interface Props {
  /** What the app puts first in the bar. */
  lead?: Html;
  /** What the app puts last in it. */
  end?: Html;
}

/** One document at a time, for `mountViewer`. `samples`: see `panel`. */
export const viewerPage = (t: Translate, { lead, samples }: Pick<Props, 'lead'> & { samples?: string } = {}) => html`
<!-- dvh, not vh: mobile browser chrome collapses as you scroll, and vh is the
     tall measurement, so the bar would sit under the address bar. -->
<div data-viewer-page class="flex h-[100dvh] flex-col">
  ${chrome(t, { class: BAR, lead: lead && html`${lead}${divider}` })}
  <!-- min-h-0, or the flex item refuses to shrink below the frame's content
       and the bar is pushed off the top. -->
  <main id="main" class="min-h-0 flex-1">
    ${panel(t, { class: 'flex h-full p-4 sm:p-6', zoneClass: 'h-full w-full', samples })}
    <!-- Shown once something rendered; the frame takes what the bar left. -->
    <div data-viewer-result hidden class="h-full">${overview(t)}</div>
  </main>
  ${sheetTabs(t)}
</div>
`;

/** Several documents, for `startShell`. This is the pane of the start screen;
    every document gets a copy of it, without what is `data-shell-only`. */
export const shellPage = (t: Translate, { lead, end }: Props = {}) => html`
<main id="main" data-shell class="h-[100dvh]">
  <div data-pane="left">
    <div data-pane-head>
      ${chrome(t, {
        class: BAR,
        lead: html`${lead}${lead && divider}<div data-shell-tabs class="flex min-w-0 flex-1 empty:hidden"></div>`,
        // `ml-auto` pushes it to the right while no document is open. With a
        // document open, the document half takes the room.
        end: end && html`<div data-shell-end class="ml-auto flex shrink-0 items-center gap-2">${end}</div>`,
      })}
    </div>
    <div data-pane-main class="min-h-0 min-w-0">
      ${appHome(t)}
      <div data-viewer-result hidden class="h-full">${overview(t)}</div>
    </div>
    <div data-pane-foot class="min-w-0">${sheetTabs(t)}</div>
  </div>
</main>
`;
