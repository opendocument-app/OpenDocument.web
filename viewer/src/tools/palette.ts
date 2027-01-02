/*
  The palette under the arrow of a colour tool: the colours picked last, the
  colours the page states once it has listed them, the apps' forty, no colour
  where the tool can take it off, and the browser's picker.
*/
import { t } from '../common/strings';
import { keepFocus } from '../common/controls';
import { createPopup } from '../common/popup';
import { readStoredJson, store } from '../common/stored';

interface Swatch {
  hex: string;
  name: string;
}

const RECENT_KEY = 'odr-recent-colors';
const RECENT = 8;
const FROM_PAGE = 32;
const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c);

/* The apps' forty colours: eight hues, each from very light to very dark, laid
   out a hue to a column. Named as the apps read them out. */
const HUES: Record<string, string[]> = {
  Gray: ['#ffffff', '#bdbdbd', '#757575', '#424242', '#000000'],
  Red: ['#ffcdd2', '#ef9a9a', '#e53935', '#c62828', '#7f0000'],
  Orange: ['#ffe0b2', '#ffb74d', '#fb8c00', '#ef6c00', '#8a3800'],
  Yellow: ['#fff59d', '#ffee58', '#ffeb3b', '#c0a600', '#756500'],
  Green: ['#c5e1a5', '#a5d6a7', '#43a047', '#2e7d32', '#145218'],
  Blue: ['#b3e5fc', '#90caf9', '#1e88e5', '#1565c0', '#0d3773'],
  Purple: ['#e1bee7', '#ce93d8', '#8e24aa', '#6a1b9a', '#38006b'],
  Pink: ['#f8bbd0', '#f48fb1', '#d81b60', '#ad1457', '#6a0032'],
};
const SHADES = ['VeryLight', 'Light', 'Normal', 'Dark', 'VeryDark'];

function nameOf(hue: string, shade: string, hex: string) {
  if (hex === '#ffffff') return t('viewer.white');
  if (hex === '#000000') return t('viewer.black');
  const name = t(`viewer.shade${shade}`, { hue: t(`viewer.hue${hue}`) });
  return name[0].toUpperCase() + name.slice(1);
}

const fortyColours = (): Swatch[] =>
  SHADES.flatMap((shade, i) =>
    Object.entries(HUES).map(([hue, hexes]) => ({ hex: hexes[i], name: nameOf(hue, shade, hexes[i]) })),
  );

function recentColours(): string[] {
  const kept = readStoredJson(RECENT_KEY);
  return Array.isArray(kept) ? kept.filter(isHex) : [];
}

export function rememberColour(hex: string) {
  const colour = hex.toLowerCase();
  store(RECENT_KEY, JSON.stringify([colour, ...recentColours().filter((c) => c !== colour)].slice(0, RECENT)));
}

export interface PaletteChoice {
  /** What taking the colour off is called, where the tool can do that. */
  none?: string;
  /** `null` takes the colour off. */
  pick(hex: string | null): void;
  /** The picker of the browser. */
  other(): void;
}

export interface PaletteOptions {
  box: HTMLElement;
  /** Its arrows, and what else opens it. */
  openers: HTMLElement[];
  /** The colours the document has. */
  pageColours(): Promise<string[]>;
  signal: AbortSignal;
}

export function createPalette({ box, openers, pageColours, signal }: PaletteOptions) {
  const popup = createPopup({ box, openers: () => openers, closeOnScroll: true, signal });
  let openedBy: HTMLElement | null = null;

  function open(from: HTMLElement, choice: PaletteChoice, focus: boolean) {
    if (popup.isOpen() && openedBy === from) return popup.close();
    openedBy = from;
    const then = (act: () => void) => () => {
      popup.close();
      act();
    };
    const pick = (hex: string | null) => then(() => choice.pick(hex))();
    const recent = recentColours();
    box.replaceChildren(
      ...(recent.length ? [section('recent', t('viewer.recentColors'), recent.map(unnamed), pick)] : []),
      section('all', t('viewer.colors'), fortyColours(), pick),
      ...(choice.none ? [row(choice.none, () => pick(null))] : []),
      row(t('viewer.otherColor'), then(choice.other)),
    );
    popup.open(from, { focus });
    const shown = box.firstElementChild;
    pageColours().then((colours) => {
      // Not into a palette that was opened anew.
      if (box.firstElementChild === shown) addPageColours(colours, pick);
    }, () => {});
  }

  /* Between the recent ones and the forty. */
  function addPageColours(colours: string[], pick: (hex: string) => void) {
    const hexes = [...new Set(colours.map((c) => String(c).toLowerCase()))].filter(isHex).slice(0, FROM_PAGE);
    if (!popup.isOpen() || !hexes.length) return;
    box
      .querySelector('[data-palette-section="all"]')
      ?.before(section('page', t('viewer.pageColors'), hexes.map(unnamed), pick));
  }

  return { open, close: popup.close, isOpen: popup.isOpen };
}

const unnamed = (hex: string): Swatch => ({ hex, name: hex });

function section(id: string, title: string, swatches: Swatch[], pick: (hex: string) => void) {
  const box = document.createElement('div');
  box.dataset.paletteSection = id;
  const heading = document.createElement('p');
  heading.textContent = title;
  heading.className = 'mb-1.5 text-xs text-on-surface-variant';
  const grid = document.createElement('div');
  grid.className = 'mb-3 grid grid-cols-8 gap-1';
  for (const { hex, name } of swatches) {
    const swatch = button('h-7 w-7 rounded-full border border-outline-variant', () => pick(hex));
    swatch.style.background = hex;
    swatch.title = swatch.ariaLabel = name;
    grid.append(swatch);
  }
  box.append(heading, grid);
  return box;
}

function row(label: string, act: () => void) {
  const b = button(
    'block w-full rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-surface-container',
    act,
  );
  b.textContent = label;
  return b;
}

function button(className: string, act: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  keepFocus(b);
  b.addEventListener('click', act);
  return b;
}
