/*
  The slide show is the page's: it fits a slide to the frame and steps it. Here
  the frame gets the whole window, and the whole screen where the browser gives
  it. An iPhone does not, so the fixed frame and the button to leave it are
  there without it. The button is in the same box, as a full screen shows
  nothing else.
*/
import type { Controls } from '../common/controls';
import type { DocumentFrame } from '../page/frame';

const FILLS_WINDOW = ['!fixed', '!inset-0', '!h-auto', '!w-auto', 'z-50'];

export interface SlideShowHost {
  /** The slide it starts from, or null for the top one in view. */
  startSlide(): Promise<number | null>;
  onStart(): void;
}

export function createSlideShow({ need }: Controls, frame: DocumentFrame, host: SlideShowHost, signal: AbortSignal) {
  const box = need('slide-show');
  const stopBtn = need<HTMLButtonElement>('present-stop');
  let running = false;

  async function start() {
    const shown = frame.current();
    host.onStart();
    void box.requestFullscreen?.().catch(() => {});
    frame.focus();
    const slide = await host.startSlide().catch(() => null);
    if (frame.current() !== shown) return;
    if (slide === null) frame.call('presentation.start');
    else frame.call('presentation.start', slide);
  }

  /** What the page reports, which can end the show itself. */
  function show(on: boolean) {
    running = on;
    for (const c of FILLS_WINDOW) box.classList.toggle(c, on);
    stopBtn.hidden = !on;
    if (!on && document.fullscreenElement === box) void document.exitFullscreen().catch(() => {});
  }

  function stop() {
    if (running) frame.call('presentation.stop');
  }

  need('present').addEventListener('click', () => void start());
  stopBtn.addEventListener('click', stop);
  // Escape leaves the full screen of the browser, and the page does not see
  // the key.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) stop();
  }, { signal });

  return {
    show,
    /** Ends it at once, for a document that goes out of sight. */
    end() {
      stop();
      show(false);
    },
  };
}
