/* The workers of the viewer. Each is named for the address of the renderer, as a
   worker reads its own name before any message. */
export function createWorker(what: 'engine' | 'checkpoint', engineUrl: string) {
  const { href: name } = new URL(engineUrl, location.href);
  return what === 'engine'
    ? new Worker(new URL('./engine-worker.ts', import.meta.url), { type: 'module', name })
    : new Worker(new URL('./checkpoint-worker.ts', import.meta.url), { type: 'module', name });
}
