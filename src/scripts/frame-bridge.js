// @ts-check
/*
  Runs inside the rendered document, appended by the viewer after the
  renderer's own scripts. The frame is sandboxed with `allow-scripts` and
  without `allow-same-origin`, so it has an opaque origin: the page cannot
  reach into it, and nothing in it - a `javascript:` link in a dropped document
  included - can reach the page. What crosses is `postMessage`.

  The renderer speaks for itself there. The viewer renders with `hostOrigin`,
  so it calls `odr.*` and hears every `odr.on*` callback without this script.
  Only what the renderer does not tell a host is here: the keys and presses
  the viewer takes, the entries of an archive, whether the caret is in a table,
  the page of a pdf its buttons act on, a swipe that turns a page, the print,
  and the colour of the canvas.

  Plain javascript rather than typescript because it is inlined verbatim: the
  viewer imports it as a string and writes it into the markup before mounting.
  Nothing here may spell a closing script tag, which would end the inline
  block early.
*/
(function () {
  'use strict';

  /** @type {any} */
  var odr = /** @type {any} */ (window).odr || {};
  var root = document.documentElement;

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

  /*
    The page of a pdf that the page buttons act on. `odr.getPage` names the
    first one that reaches into the view, be it by a sliver. Here it is the one
    pressed or edited last while it is in view, until the reader scrolls on,
    and else the one that fills most of the view. Of several shown in full, it
    is the last at the end of the document, the first at its start, and the one
    in the middle between.
  */
  /** @type {Element | null} */
  var picked = null;
  function pages() {
    return Array.prototype.slice.call(document.getElementsByClassName('odr-page'));
  }
  /** @param {Element} page */
  function heightInView(page) {
    var box = page.getBoundingClientRect();
    return Math.max(0, Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0));
  }
  function targetPage() {
    var all = pages();
    if (picked && all.indexOf(picked) >= 0 && heightInView(picked) > 0) return all.indexOf(picked);
    var heights = all.map(heightInView);
    var most = Math.max.apply(null, heights);
    var atEnd = window.scrollY + window.innerHeight >= root.scrollHeight - 2;
    var middle = window.scrollY <= 2 ? 0 : atEnd ? window.innerHeight : window.innerHeight / 2;
    var found = 0;
    var nearest = Infinity;
    all.forEach(function (/** @type {Element} */ page, /** @type {number} */ i) {
      if (heights[i] < most - 1) return;
      var box = page.getBoundingClientRect();
      var away = Math.abs((box.top + box.bottom) / 2 - middle);
      if (away >= nearest) return;
      nearest = away;
      found = i;
    });
    return found;
  }
  if (odr.annotation) {
    document.addEventListener('pointerdown', function (event) {
      var target = /** @type {Element | null} */ (event.target);
      picked = target && target.closest ? target.closest('.odr-page') : null;
    }, true);
    ['wheel', 'touchmove', 'keydown'].forEach(function (type) {
      document.addEventListener(type, function () { picked = null; }, { capture: true, passive: true });
    });
  }

  /*
    A browser leaves backgrounds out of a print. Here they are the document's:
    a highlight, the fill of a cell, the slide behind white text. What only
    helps on the screen stays off the paper: the canvas around the pages, the
    hits of a search, the selection of a sheet, the block read aloud, the
    handles of a picture, and a slide show, which would cover every page.
  */
  var printStyle = document.createElement('style');
  printStyle.textContent = [
    '@media print{',
    '.odr-document{-webkit-print-color-adjust:exact;print-color-adjust:exact;',
    '--odr-sheet-wash:transparent!important;--odr-sheet-wash-pinned:transparent!important;',
    '--odr-sheet-wash-selected:transparent!important;--odr-sheet-focus:transparent!important;',
    '--odr-sheet-refused:transparent!important;--odr-sheet-stale:transparent!important;',
    '--odr-text-wash:transparent!important}',
    'html,body{background:none!important}',
    'html{overflow:visible!important}',
    'mark.highlight{background:none!important;color:inherit!important}',
    '.odr-presentation,.odr-highlight-layer,.odr-read-layer,.odr-frame-handles,.odr-sheet-editor{display:none!important}',
    // Rules of their own: a browser that does not know the selector drops them.
    '::highlight(odr-read-block){background-color:transparent}',
    '::highlight(odr-read-word){background-color:transparent}',
    '}',
  ].join('');
  document.head.appendChild(printStyle);

  /*
    Only this window can print the document alone: the viewer cannot reach in
    to call `print`, and its own would print the bar too. The renderer first
    loads every part, its fonts and its images, which `beforeprint` cannot
    wait for. It answers at the latest after its time limit, and what is there
    then is printed.
  */
  function print() {
    var ready = typeof odr.preparePrint === 'function' ? odr.preparePrint() : Promise.resolve();
    function now() {
      try {
        window.print();
      } finally {
        post({ type: 'printed' });
      }
    }
    ready.then(now, now);
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var m = event.data;
    if (!m || m.odrViewer !== true) return;
    if (m.type === 'focusEntry') focusEntry(String(m.path || ''));
    else if (m.type === 'print') print();
    else if (m.type === 'pickPage') picked = pages()[m.page] || null;
    else if (m.type === 'targetPage') post({ type: 'answer', id: m.id, value: targetPage() });
    else if (m.type === 'hasCaret') post({ type: 'answer', id: m.id, value: hasCaret() });
    else if (m.type === 'take') take(m.id);
    else if (m.type === 'closeCell') closeCell();
  });

  function hasCaret() {
    var selection = window.getSelection();
    return selection !== null && selection.rangeCount > 0;
  }

  /* The renderer takes what a cell's editor holds when it loses the focus. */
  function closeCell() {
    var editor = /** @type {HTMLElement | null} */ (document.querySelector('.odr-sheet-editor'));
    if (editor) editor.blur();
  }

  /*
    Hands the changes over and starts a new log, in one go: with two calls,
    what is typed between them would be in neither log.
  */
  /** @param {number} id */
  function take(id) {
    try {
      var log = odr.editing.getOperations();
      odr.editing.committed();
      post({ type: 'taken', id: id, value: log });
    } catch (error) {
      post({ type: 'answer', id: id, error: String(error) });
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

  /* Ctrl+P and Cmd+P print the document, as the button of the viewer does. The
     browser's own print would take the page around it. */
  document.addEventListener('keydown', function (event) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'p') {
      event.preventDefault();
      post({ type: 'print' });
    }
  });

  /*
    The usual zoom, of the document and not of the browser's page: Ctrl or
    Cmd with + - 0 go to the viewer, which steps as its buttons do, and with
    Alt they step the text size instead. `code`, because Alt changes `key` on
    a Mac. Ctrl with the wheel, which is also what a trackpad's pinch sends,
    zooms here, around the pointer. Safari on a Mac pinches with gesture
    events; on a touch screen they are the browser's own pinch, left as it is.
    The page reports each zoom to the viewer itself.
  */
  if (typeof odr.adjustZoom === 'function') {
    /** @type {Record<string, string>} */
    var zoomKeys = {
      Equal: 'in', NumpadAdd: 'in', BracketRight: 'in',
      Minus: 'out', NumpadSubtract: 'out', Slash: 'out',
      Digit0: 'fit', Numpad0: 'fit',
    };
    document.addEventListener('keydown', function (event) {
      if (!(event.ctrlKey || event.metaKey) || event.defaultPrevented) return;
      // AltGr is Ctrl with Alt on Windows, and types a character such as } or \
      if (event.getModifierState('AltGraph')) return;
      // `BracketRight` and `Slash` are where + and - sit on a German keyboard.
      var what = zoomKeys[event.code];
      if (!what) return;
      if ((event.code === 'BracketRight' || event.code === 'Slash') && event.key !== '+' && event.key !== '-') return;
      event.preventDefault();
      post({ type: 'zoomKey', what: what, text: event.altKey });
    });
    window.addEventListener(
      'wheel',
      function (event) {
        if (!event.ctrlKey) return;
        event.preventDefault();
        // A line of a mouse wheel is about 40 pixels of a trackpad. A notch,
        // some 100 pixels, is about the step of the buttons; a pinch sends
        // many small deltas.
        var delta = event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY;
        odr.adjustZoom(Math.exp(-Math.max(-60, Math.min(60, delta)) / 250), event);
      },
      { passive: false },
    );
    var gestureScale = 1;
    var touch = navigator.maxTouchPoints > 0;
    document.addEventListener('gesturestart', function (event) {
      if (touch) return;
      event.preventDefault();
      gestureScale = 1;
    });
    document.addEventListener('gesturechange', function (event) {
      if (touch) return;
      event.preventDefault();
      var scale = /** @type {any} */ (event).scale;
      if (!(scale > 0)) return;
      odr.adjustZoom(scale / gestureScale, event);
      gestureScale = scale;
    });
  }

  /*
    While one page shows at a time, a swipe sideways on a touch screen turns
    the page, as the arrow keys do. Not where the finger scrolled the page
    sideways, which a zoomed page needs; not over a selection; and not while
    the document is edited or a marking tool is armed, where a finger types,
    selects or draws.
  */
  if (typeof odr.setPage === 'function') {
    /** @type {{ x: number, y: number, at: number, scrollX: number } | null} */
    var swipe = null;
    document.addEventListener('touchstart', function (event) {
      var touch = event.touches[0];
      swipe = event.touches.length === 1
        ? { x: touch.clientX, y: touch.clientY, at: Date.now(), scrollX: window.scrollX }
        : null;
    }, { passive: true });
    document.addEventListener('touchmove', function (event) {
      if (event.touches.length > 1) swipe = null;
    }, { passive: true });
    document.addEventListener('touchend', function (event) {
      var start = swipe;
      swipe = null;
      if (!start || event.touches.length) return;
      if (document.body.getAttribute('data-odr-page-layout') !== 'single') return;
      if (odr.editing && odr.editing.isEnabled && odr.editing.isEnabled()) return;
      if (odr.annotation && odr.annotation.getTool && odr.annotation.getTool()) return;
      var selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      if (Math.abs(window.scrollX - start.scrollX) > 1 || root.scrollWidth > root.clientWidth + 1) return;
      var touch = event.changedTouches[0];
      var dx = touch.clientX - start.x;
      var dy = touch.clientY - start.y;
      if (Date.now() - start.at > 800 || Math.abs(dx) < 50 || Math.abs(dx) < 2 * Math.abs(dy)) return;
      odr.setPage(odr.getPage() + (dx < 0 ? 1 : -1));
    }, { passive: true });
  }

  /* The row and column buttons of a text act on the table the caret is in, so
     the viewer is told when it goes into one and out. */
  var inTable = false;
  function reportTable() {
    var selection = window.getSelection();
    var node = selection && selection.anchorNode;
    var element = node && (node.nodeType === 1 ? /** @type {Element} */ (node) : node.parentElement);
    var now = !!(element && element.closest('td'));
    if (now === inTable) return;
    inTable = now;
    post({ type: 'table', inside: now });
  }
  if (odr.editing && odr.editing.supports('insertTable')) {
    document.addEventListener('selectionchange', reportTable);
  }

  // The canvas the renderer painted on the body, for the frame to wear on the
  // overscroll; see the viewer.
  post({ type: 'background', color: getComputedStyle(document.body).backgroundColor });
})();
