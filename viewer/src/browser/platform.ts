/* What the viewer needs of a web page. */
import type { Platform } from '../document/host';
import { browserCheckpoints } from './checkpoints';
import { browserEngine } from './engine';
import { browserFiles } from './files';

export interface BrowserOptions {
  /** The address of core's `index.js`, with its other files beside it. */
  engineUrl: string;
  /**
   * Write a save back to the file it came from, where the browser gives the
   * page a handle. A page in a tab must not look like it changes files on the
   * disk, so only an installed app sets this.
   */
  saveInPlace?: boolean;
  /** Keeps unsaved changes in this browser, and offers them after a crash. */
  keepsChanges?: boolean;
}

/** One for a window, as the engine in it is. */
export const browserPlatform = ({ engineUrl, saveInPlace = false, keepsChanges = false }: BrowserOptions): Platform => ({
  loadEngine: browserEngine(engineUrl),
  files: browserFiles(saveInPlace),
  checkpoints: keepsChanges ? browserCheckpoints(engineUrl) : null,
});
