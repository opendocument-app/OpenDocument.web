/*
  The voice of `odr.readAloud`. The page in the frame decides what is read
  next and highlights where the voice is; this speaks it with the
  `speechSynthesis` of the browser and reports back.

  Only voices that run on the device are used. Chrome and Edge also list
  voices that send the text to a server, and the site says that a document
  stays on the device, so every utterance names its voice: without one the
  browser could pick one of those.
*/

/** What the page sends: a block of text to speak, after the ones before it or,
    with `flush`, in place of them. */
interface Utterance {
  id: string;
  text: string;
  lang: string | null;
  flush?: boolean;
}

export interface ReaderOptions {
  /** To the page: the voice is at `begin` to `end` of this block. */
  progress(id: string, begin: number, end: number): void;
  /** To the page: the voice has finished this block. */
  done(id: string): void;
  /** The list of voices changed. */
  onVoices(): void;
  /** The reading paused or went on. */
  onPause(): void;
  /** The page has nothing more to read, or the voice failed. */
  onEnd(failed: boolean): void;
}

export function createReader({ progress, done, onVoices, onPause, onEnd }: ReaderOptions, signal: AbortSignal) {
  const synth: SpeechSynthesis | undefined = window.speechSynthesis;
  let voices: SpeechSynthesisVoice[] = [];
  /** The voice picked in the strip; null follows the document's language. */
  let picked: SpeechSynthesisVoice | null = null;
  /** What the page sent and the voice has not finished, the current one first.
      `at` is where the voice is in it, for a pause to go on from. */
  let queue: { utterance: Utterance; at: number }[] = [];
  let paused = false;
  /** The utterances the browser holds. A cancelled one still fires its events,
      and Chrome drops the events of one that nothing refers to. */
  let live = new Set<SpeechSynthesisUtterance>();

  // Chrome fills the list late, and says so.
  function readVoices() {
    voices = (synth?.getVoices() ?? [])
      .filter((v) => v.localService)
      .sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
    if (picked && !voices.includes(picked)) {
      picked = voices.find((v) => v.voiceURI === picked?.voiceURI) ?? null;
    }
    onVoices();
  }

  function voiceFor(lang: string | null) {
    if (picked) return picked;
    const wanted = (lang || navigator.language).toLowerCase();
    const base = wanted.split('-')[0];
    const tag = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-');
    const near = voices.filter((v) => tag(v).split('-')[0] === base);
    const exact = near.filter((v) => tag(v) === wanted);
    const isDefault = (v: SpeechSynthesisVoice) => v.default;
    return exact.find(isDefault) ?? near.find(isDefault) ?? exact[0] ?? near[0] ?? voices.find(isDefault) ?? voices[0];
  }

  function silence() {
    live = new Set();
    synth?.cancel();
  }

  function speak(entry: (typeof queue)[number]) {
    const { id, text, lang } = entry.utterance;
    const voice = voiceFor(lang);
    if (!synth || !voice) return fail();
    const from = entry.at;
    const speech = new SpeechSynthesisUtterance(text.slice(from));
    speech.voice = voice;
    speech.lang = voice.lang;
    live.add(speech);
    speech.onboundary = (e) => {
      if (!live.has(speech) || e.name !== 'word') return;
      const begin = from + e.charIndex;
      // Safari states no length.
      const length = e.charLength || /^\S*/.exec(text.slice(begin))![0].length;
      entry.at = begin;
      progress(id, begin, begin + length);
    };
    speech.onend = () => {
      if (!live.delete(speech)) return;
      queue = queue.filter((e) => e !== entry);
      done(id);
    };
    // The documents share one voice: another one that starts to read ends this one.
    speech.onerror = (e) => {
      if (!live.has(speech)) return;
      if (e.error !== 'interrupted' && e.error !== 'canceled') return fail();
      queue = [];
      live = new Set();
      onEnd(false);
    };
    synth.speak(speech);
  }

  function fail() {
    stop();
    onEnd(true);
  }

  function stop() {
    queue = [];
    paused = false;
    silence();
  }

  function resume() {
    paused = false;
    silence();
    for (const entry of [...queue]) speak(entry);
    onPause();
  }

  synth?.addEventListener?.('voiceschanged', readVoices, { signal });

  return {
    /** Call it once the page can take `onVoices`. */
    readVoices,
    /** Call it in the click that starts the reading: Safari speaks later only
        after something was spoken in a gesture. */
    unlock() {
      synth?.speak(new SpeechSynthesisUtterance(''));
    },
    /** `onReadAloud` of the page; null means there is nothing more. */
    take(utterance: Utterance | null) {
      if (!utterance) {
        stop();
        onEnd(false);
        return;
      }
      const entry = { utterance, at: 0 };
      if (utterance.flush) {
        queue = [entry];
        resume();
        return;
      }
      queue.push(entry);
      if (!paused) speak(entry);
    },
    /*
      A pause cancels, and going on speaks the rest of the block again from the
      last word, because `speechSynthesis.pause` ends the utterance on Android.
    */
    toggle() {
      if (!paused) {
        paused = true;
        silence();
        onPause();
      } else {
        resume();
      }
    },
    pick(uri: string) {
      picked = voices.find((v) => v.voiceURI === uri) ?? null;
      if (queue.length && !paused) resume();
    },
    stop,
    voices: () => voices,
    isPaused: () => paused,
  };
}
