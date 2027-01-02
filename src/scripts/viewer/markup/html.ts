/*
  Markup as text, for a page that is built and for one that is made in the
  browser. `html` escapes what is put into it, unless it is markup itself.
*/

/** `t('viewer.opening', { name })` */
export type Translate = (key: string, vars?: Record<string, string | number>) => string;

export class Html {
  constructor(private readonly text: string) {}
  toString() {
    return this.text;
  }
}

type Value = Html | string | number | false | null | undefined | readonly Html[];

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ESCAPES[c]);

function put(value: Value): string {
  if (value === false || value === null || value === undefined) return '';
  if (value instanceof Html) return value.toString();
  if (typeof value === 'object') return value.join('\n');
  return escape(String(value));
}

/** The comments stay in the source. */
export function html({ raw }: TemplateStringsArray, ...values: Value[]): Html {
  const marks = raw.join('\0').replace(/<!--.*?-->/gs, '').replace(/\s*\n\s*/g, '\n').split('\0');
  return new Html(marks.map((mark, i) => mark + put(values[i])).join('').trim());
}

/** An attribute that is not there without a value. */
export const attribute = (name: string, value: string | undefined) =>
  value === undefined ? undefined : html`${new Html(name)}="${value}"`;

export const classes = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');
