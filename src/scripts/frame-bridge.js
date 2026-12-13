// @ts-check
/*
  Runs inside the rendered document, appended by the viewer after the
  renderer's own scripts, and is the only thing in the frame that knows there
  is a page around it. The frame is sandboxed with `allow-scripts` and without
  `allow-same-origin`, so it has an opaque origin: the page cannot reach into
  it, and nothing in it - a `javascript:` link in a dropped document included -
  can reach the page. What crosses is `postMessage`, in both directions, and
  this script is one end of it. `viewer.ts` is the other.

  Plain javascript rather than typescript because it is inlined verbatim: the
  viewer imports it as a string and writes it into the markup before mounting.
  Nothing here may spell a closing script tag, which would end the inline
  block early.

  The page's own callbacks do not pass through here. The viewer renders with
  `hostMessageHandler: 'odrHost.post'`, and the renderer's `host-bridge.js`
  sends every `odr.on*` callback to that function as one JSON string. The
  viewer writes `odrHost` into the head, so it exists before the renderer's
  scripts run, and no callback is lost before this script runs.
*/
(function () {
  'use strict';

  /** @type {any} */
  var odr = /** @type {any} */ (window).odr || {};
  var editing = odr.editing || null;
  var annotation = odr.annotation || null;
  var root = document.documentElement;

  /* The row and column edits of a sheet, in the names `odr.editing` takes. */
  var STRUCTURE = ['insertRows', 'deleteRows', 'insertColumns', 'deleteColumns'];

  /** Whether the page takes a gesture of `odr.editing`, by its name.
      @param {string} gesture */
  function supports(gesture) {
    return editing ? editing.supports(gesture) === true : false;
  }

  /** @param {Record<string, unknown>} message */
  function post(message) {
    message.odrViewer = true;
    // `*`: the frame has no origin to name, and nothing here is a secret.
    window.parent.postMessage(message, '*');
  }

  /*
    An archive lists each entry as a link to its path in the archive, and the
    entry's ↓ link carries `download`. In a `srcdoc` frame that path resolves
    against the page, so the viewer reads the entry out of the archive instead.
    The `href` is the path as the archive spells it, not a url, or a `data:`
    url for an entry the listing carries inline; `download` names that one.
  */
  document.addEventListener('click', function (event) {
    var target = /** @type {Element | null} */ (event.target);
    var link = target && target.closest ? target.closest('.odr-files a[href]') : null;
    if (!link) return;
    event.preventDefault();
    post({
      type: 'entry',
      path: link.getAttribute('href') || '',
      save: link.hasAttribute('download'),
      name: link.getAttribute('download') || '',
    });
  });

  /* The focus goes to the entry the viewer came back from. */
  /** @param {string} path */
  function focusEntry(path) {
    var links = document.querySelectorAll('.odr-files a[href]:not([download])');
    for (var i = 0; i < links.length; i++) {
      var link = /** @type {HTMLElement} */ (links[i]);
      if (link.getAttribute('href') !== path) continue;
      link.focus({ preventScroll: true });
      link.scrollIntoView({ block: 'nearest' });
      return;
    }
  }

  // A press in the document closes what the page has open over it, such as the palette.
  document.addEventListener('pointerdown', function () { post({ type: 'press' }); }, true);

  /*
    Escape leaves whatever mode the pen turned on, unless something in the
    frame - a sheet's cell editor, say - took the key for itself first.
  */
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !event.defaultPrevented) post({ type: 'escape' });
  });

  /*
    Ctrl+F and Cmd+F open the search strip of the viewer, not the find of the
    browser. The page lays out only the parts near the viewport, so the find
    of the browser does not reach the rest, but `odr.search` does.
  */
  document.addEventListener('keydown', function (event) {
    if (typeof odr.search !== 'function') return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      post({ type: 'find' });
    }
  });

  /* A step goes to the next or the previous hit of the same text, and searches
     first if the text changed. The count comes back as `searchChange`. */
  /** @param {string} text @param {number} step */
  function search(text, step) {
    if (typeof odr.search !== 'function') return;
    if (!text) odr.resetSearch();
    else if (step > 0) odr.searchNext(text);
    else if (step < 0) odr.searchPrevious(text);
    else odr.search(text);
  }

  /*
    The page picks what is read and highlights it; the viewer has the voice.
    It starts at the selection, or else at the top of the view, and reads a
    presentation to its end rather than a slide at a time.
  */
  /** @param {string} call */
  function read(call) {
    if (!odr.readAloud) return;
    if (call === 'start') odr.readAloud.start('selection', { continuous: true });
    else if (call === 'next') odr.readAloud.next();
    else if (call === 'previous') odr.readAloud.previous();
    else if (call === 'stop') odr.readAloud.stop();
  }

  /* The zoom is the renderer's where its viewport script is present, and a
     bare `body{zoom}` where a view carries none. Then this script reports the
     zoom in the form `host-bridge.js` uses. */
  /** @param {number} value */
  function setZoom(value) {
    if (typeof odr.setZoom === 'function') {
      odr.setZoom(value);
      return;
    }
    document.body.style.zoom = String(value);
    root.style.setProperty('--odr-zoom', String(value));
    var host = /** @type {any} */ (window).odrHost;
    if (host) host.post(JSON.stringify({ type: 'zoomChange', detail: { zoom: value, followsFit: false } }));
  }
  function resetZoom() {
    if (typeof odr.resetZoom === 'function') {
      odr.resetZoom();
      return;
    }
    setZoom(1);
  }

  /*
    A tool button does one of three things, and only the frame can tell which,
    because only the frame can see the selection. The annotator's `press`
    decides: with text selected, the tool marks that selection once, and then
    no tool stays armed. Without a selection, a press arms the tool, and a
    second press disarms it. An armed tool marks every selection as it is
    made. The pen sends `null`, so it disarms outright.

    A new colour for a tool goes to `recolor`, which acts as the document
    editor's highlight colour does: it marks a selection once, and it
    recolours the tool if the tool is armed. Otherwise the page only keeps the
    colour.
  */
  /** @param {number[] | null} rgb */
  function setTool(
    /** @type {string | null} */ tool,
    rgb,
    /** @type {number} */ width,
    /** @type {boolean} */ recolor
  ) {
    if (!annotation) return;
    /** @type {{color?: number[], width?: number}} */
    var style = {};
    if (rgb) style.color = rgb;
    if (width) style.width = width;
    if (recolor) annotation.recolor(tool, style);
    else if (tool) annotation.press(tool, style);
    else annotation.setTool(null);
  }

  /*
    Core takes the slide the caret is in, or else the current one. A move needs
    the number of that slide here, because core counts where it goes from the
    start and the buttons go one up or down.
  */
  function slides() {
    return Array.prototype.slice.call(document.querySelectorAll('.odr-pages > [data-odr-page]'));
  }
  function currentSlide() {
    var all = slides();
    var selection = window.getSelection();
    if (selection && selection.rangeCount) {
      var node = selection.getRangeAt(0).startContainer;
      var element = node.nodeType === 1 ? /** @type {Element} */ (node) : node.parentElement;
      var page = element && element.closest('[data-odr-page]');
      var at = page ? all.indexOf(page) : -1;
      if (at >= 0) return at;
    }
    var current = typeof odr.getPage === 'function' ? Number(odr.getPage()) : 0;
    return Math.max(0, Math.min(all.length - 1, current || 0));
  }

  /** @param {string} call @param {number} layout @param {number} step */
  function slideCall(call, layout, step) {
    if (!editing) return;
    if (call === 'insertSlide') editing.insertSlide({ layout: layout });
    else if (call === 'insertTextBox') editing.insertTextBox({});
    else if (call === 'removeSlide') editing.removeSlide({});
    else if (call === 'moveSlide') {
      var at = currentSlide();
      var to = at + step;
      // Past either end is no move, and no refusal either.
      if (to >= 0 && to < slides().length) editing.moveSlide({ page: at, index: to });
    }
  }

  /* The sheet calls act on the sheet shown. */
  /** @param {string} call @param {number} step */
  function sheetCall(call, step) {
    if (!editing) return;
    if (call === 'insertSheet') editing.insertSheet({});
    else if (call === 'removeSheet') editing.removeSheet({});
    else if (call === 'moveSheet') {
      var to = Number(odr.getPage()) + step;
      if (to >= 0 && to < editing.sheetNames().length) editing.moveSheet({ index: to });
    }
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var m = event.data;
    if (!m || m.odrViewer !== true) return;
    switch (m.type) {
      case 'setZoom':
        setZoom(m.value);
        break;
      case 'resetZoom':
        resetZoom();
        break;
      case 'edit':
        if (editing) m.on ? editing.enable() : editing.disable();
        // A sheet computes its formula cells in the page. The module loads
        // now, so that the first edit does not wait for it.
        if (editing && m.on && typeof editing.loadFormulas === 'function') editing.loadFormulas();
        break;
      case 'search':
        search(String(m.text || ''), Number(m.step) || 0);
        break;
      case 'read':
        read(m.call);
        break;
      case 'readProgress':
        if (odr.readAloud) odr.readAloud.progress(m.id, m.begin, m.end);
        break;
      case 'readDone':
        if (odr.readAloud) odr.readAloud.done(m.id);
        break;
      case 'undo':
        if (annotation) {
          annotation.undo();
        } else if (editing) {
          editing.undo();
        }
        break;
      case 'redo':
        if (annotation) annotation.redo();
        else if (editing) editing.redo();
        break;
      case 'format':
        if (editing) editing.format(m.style);
        break;
      case 'toggle':
        if (editing) editing.toggle(m.property);
        break;
      case 'structure':
        // Only the four row and column calls. The page refuses a call that
        // the open document does not have, so a text document says why.
        if (editing && STRUCTURE.indexOf(m.call) >= 0) editing[m.call](m.where || undefined);
        break;
      case 'slide':
        slideCall(String(m.call), Number(m.layout) || 0, Number(m.step) || 0);
        break;
      case 'sheet':
        sheetCall(String(m.call), Number(m.step) || 0);
        break;
      case 'getColors':
        // The colours the document states, for the palette.
        post({
          type: 'colors',
          colors: editing && typeof editing.documentColors === 'function' ? editing.documentColors() : [],
        });
        break;
      case 'getSheets':
        if (editing) post({ type: 'sheets', names: editing.sheetNames() });
        break;
      case 'focusEntry':
        focusEntry(String(m.path || ''));
        break;
      case 'setPage':
        if (typeof odr.setPage === 'function') odr.setPage(Number(m.page) || 0);
        break;
      case 'getOperations':
        post({ type: 'operations', id: m.id, payload: editing ? editing.getOperations() : null });
        break;
      case 'committed':
        if (editing) editing.committed();
        break;
      case 'tool':
        setTool(m.tool || null, m.color, m.width, m.recolor === true);
        break;
      case 'getAnnotations':
        post({
          type: 'annotations',
          id: m.id,
          payload: annotation ? annotation.getAnnotations() : null,
        });
        break;
    }
  });

  post({
    type: 'ready',
    editable: editing ? editing.isEditable() === true : false,
    sheet: !!odr.sheet,
    // Not a txt or a csv, which state no style.
    formats: supports('format'),
    // A csv is one sheet and stays one.
    sheetEdits: supports('insertSheet'),
    annotatable: !!annotation,
    // The layouts a new slide starts from.
    slideLayouts: editing && typeof editing.slideLayouts === 'function' ? editing.slideLayouts() : [],
    textBoxes: supports('insertTextBox'),
    // The sheet or slide shown.
    page: typeof odr.getPage === 'function' ? odr.getPage() : 0,
    searchable: typeof odr.search === 'function',
    readable: !!odr.readAloud,
    // The canvas the renderer painted on the body, for the frame to wear on
    // the overscroll; see the viewer.
    background: getComputedStyle(document.body).backgroundColor,
    zoom: typeof odr.getZoom === 'function' ? odr.getZoom() : 1,
  });
})();
