import type { Alert } from './alert';
import type { Controls } from '../common/controls';
import type { DocumentFrame } from '../page/frame';
import type { Shown } from './shown';

/** What the parts of a document view share. */
export interface ViewContext<Document extends Shown = Shown> {
  controls: Controls;
  frame: DocumentFrame;
  /** The open document. Another one is another session. */
  session(): Document;
  alert: Alert;
  /** Shows the state of the session on every control. */
  paint(): void;
  /** False for a document beside or behind the one in use: it must not take
      the focus. */
  isActive(): boolean;
  /** Ends what a part hears outside of the root. */
  signal: AbortSignal;
}
