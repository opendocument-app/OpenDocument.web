/* Lets what was just shown actually paint before the engine, which works
   synchronously, blocks the thread. */
export const afterPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    // A background tab fires no animation frames at all, so this is not a
    // belt-and-braces fallback: without it, a document opened just before
    // switching tabs strands the panel on "Opening…" until you come back.
    setTimeout(resolve, 50);
  });
