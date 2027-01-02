/* One open document: it opens, is edited, and is saved through a `Platform`. */
export type * from './engine';
export { createDocumentView, type Command, type DocumentHost, type DocumentView } from './document-view';
export * from './host';
export { blankRequest, fileRequest, originOf, sampleRequest, type OpenRequest } from './open-request';
export { createPanel, type Panel } from './panel';
