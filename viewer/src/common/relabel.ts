import { t, type Strings, type Vars } from './strings';

/*
  Puts a page that was built in English into another language. Markup built from
  a plain string is found by its English words; markup built from a string with
  values in it carries `data-t`, a JSON object of attribute (or `text`, or
  `html`) to `[key, values]`. Add the strings of the language first.
*/
export function relabel(english: Strings, own: Strings) {
  const swap = new Map<string, string>();
  for (const [section, strings] of Object.entries(english)) {
    for (const [key, text] of Object.entries(strings)) {
      const word = own[section]?.[key];
      if (word && !swap.has(text)) swap.set(text, word);
    }
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    const own = swap.get(text.trim());
    if (own) node.nodeValue = text.replace(text.trim(), own);
  }
  for (const attribute of ['title', 'aria-label', 'placeholder']) {
    for (const el of document.body.querySelectorAll(`[${attribute}]`)) {
      const own = swap.get(el.getAttribute(attribute) ?? '');
      if (own) el.setAttribute(attribute, own);
    }
  }
  for (const el of document.body.querySelectorAll<HTMLElement>('[data-t]')) {
    let wanted: Record<string, [string, Vars?]>;
    try {
      wanted = JSON.parse(el.dataset.t ?? '{}');
    } catch {
      continue;
    }
    for (const [attribute, [key, vars]] of Object.entries(wanted)) {
      const text = t(key, vars);
      if (attribute === 'text') el.textContent = text;
      // The strings are the app's own, not the user's.
      else if (attribute === 'html') el.innerHTML = text;
      else el.setAttribute(attribute, text);
    }
  }
}
