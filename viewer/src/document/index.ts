/* One open document: it opens, is edited, and is saved through a `Platform`. */
export { controlsOf, type Controls } from '../common/controls';
export { createDocumentView, type DocumentHost, type DocumentView, type DocumentViewOptions } from './document-view';
export type * from './engine';
export * from './host';
export { blankRequest, fileRequest, originOf, sampleRequest, type OpenRequest } from './open-request';
export { createPanel, type Panel } from './panel';
