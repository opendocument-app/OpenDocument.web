/*
  The strip that reads a document aloud. The page walks its text and
  highlights the word, and `read-aloud.ts` speaks it. The strip is open exactly
  while there is a reading, so closing it is the stop.
*/
import type { Utterance } from '@opendocument/odr-core/page';
import { createReader } from './read-aloud';
import { t } from '../common/strings';
import { keepFocus, selectOption, type Controls } from '../common/controls';
import type { DocumentFrame } from '../page/frame';

export interface ReadingHost {
  /** The voices of the browser are there, or changed. */
  onVoices(): void;
  onFailed(): void;
}

export function createReading({ need }: Controls, frame: DocumentFrame, host: ReadingHost, signal: AbortSignal) {
  const openBtn = need<HTMLButtonElement>('read-open');
  const strip = need('read');
  const previousBtn = need<HTMLButtonElement>('read-previous');
  const toggleBtn = need<HTMLButtonElement>('read-toggle');
  const nextBtn = need<HTMLButtonElement>('read-next');
  const closeBtn = need<HTMLButtonElement>('read-close');
  const pauseIcon = need('read-pause');
  const playIcon = need('read-play');
  const voice = need<HTMLSelectElement>('read-voice');

  const reader = createReader(
    {
      progress: (id, begin, end) => frame.call('readAloud.progress', id, begin, end),
      done: (id) => frame.call('readAloud.done', id),
      onVoices() {
        paintVoices();
        host.onVoices();
      },
      onPause: paint,
      onEnd(failed) {
        stop();
        if (failed) host.onFailed();
      },
    },
    signal,
  );

  function start() {
    strip.hidden = false;
    openBtn.ariaExpanded = 'true';
    reader.unlock();
    // From the selection, or else the top of the view, and a presentation to
    // its end rather than a slide at a time.
    frame.call('readAloud.start', 'selection', { continuous: true });
    paint();
  }

  function stop() {
    if (strip.hidden) return;
    strip.hidden = true;
    openBtn.ariaExpanded = 'false';
    reader.stop();
    frame.call('readAloud.stop');
  }

  function paint() {
    const paused = reader.isPaused();
    pauseIcon.hidden = paused;
    playIcon.hidden = !paused;
    toggleBtn.title = toggleBtn.ariaLabel = paused ? t('viewer.goOnReading') : t('viewer.pause');
  }

  /* The document seldom states its language, so the voice is a choice. The
     first option leaves it to the language of the document or the browser. */
  function paintVoices() {
    const picked = voice.value;
    voice.replaceChildren(
      new Option(t('viewer.defaultVoice'), ''),
      ...reader.voices().map((v) => new Option(`${v.lang} – ${v.name}`, v.voiceURI)),
    );
    selectOption(voice, picked);
  }

  keepFocus(openBtn, previousBtn, toggleBtn, nextBtn, closeBtn);
  openBtn.addEventListener('click', () => (strip.hidden ? start() : stop()));
  closeBtn.addEventListener('click', stop);
  previousBtn.addEventListener('click', () => frame.call('readAloud.previous'));
  nextBtn.addEventListener('click', () => frame.call('readAloud.next'));
  toggleBtn.addEventListener('click', () => reader.toggle());
  voice.addEventListener('change', () => reader.pick(voice.value));

  return {
    stop,
    isOpen: () => !strip.hidden,
    /** What the page wants spoken. It can still come after the strip closed. */
    take(utterance: Utterance | null) {
      if (!strip.hidden) reader.take(utterance);
    },
    hasVoices: () => reader.voices().length > 0,
    /** Call it once the host can take `onVoices`. */
    readVoices: reader.readVoices,
  };
}
