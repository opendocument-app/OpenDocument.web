import type { ViewContext } from '../tools/view-context';
import type { Platform } from './host';
import type { Session } from './session';

/** What the parts of an open document share. */
export interface DocumentContext extends ViewContext<Session> {
  platform: Platform;
}
