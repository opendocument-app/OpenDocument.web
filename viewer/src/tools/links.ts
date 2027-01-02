/* The links out of a document. */

/* The href comes from the file, and a script in it can post whatever it likes. */
const SCHEMES = /^(https?|mailto|tel):/i;

/** Opens it in a tab of its own, which learns nothing of this page. */
export function openLink(href: string) {
  if (!SCHEMES.test(href)) return;
  const link = document.createElement('a');
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
}
