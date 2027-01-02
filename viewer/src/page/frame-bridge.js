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
  the viewer takes, a swipe that turns a page, the print, and the colour of the
  canvas.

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
    The renderer keeps what only helps on the screen off the paper, except for
    the handles of a picture. And a slide show keeps the page from scrolling,
    which would cut the print short.
  */
  var printStyle = document.createElement('style');
  printStyle.textContent =
    '@media print{html{overflow:visible!important}.odr-frame-handles{display:none!important}}';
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

  /*
    The editor of a cell takes its text as it loses the focus, and only then says
    why it cannot take a formula. A log that is read from an open one leaves the
    formula out without a word.
  */
  function closeCell() {
    var active = /** @type {HTMLElement | null} */ (document.activeElement);
    if (active && active.tagName === 'TEXTAREA') active.blur();
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var m = event.data;
    if (!m || m.odrViewer !== true) return;
    if (m.type === 'print') print();
    else if (m.type === 'closeCell') closeCell();
  });

  // A press in the document closes what the page has open over it, such as the palette.
  document.addEventListener('pointerdown', function () { post({ type: 'press' }); }, true);
  window.addEventListener('focus', function () { post({ type: 'focus' }); });

  /*
    Escape leaves whatever mode the pen turned on, unless something in the
    frame - a sheet's cell editor, say - took the key for itself first.
  */
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !event.defaultPrevented) post({ type: 'escape' });
  });

  /* Ctrl+Tab goes to the next document. A browser keeps that key for its own
     tabs, so only a desktop app gets it. */
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Tab' || !event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    post({ type: 'next', step: event.shiftKey ? -1 : 1 });
  }, true);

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
    a Mac. The wheel and the pinch are the renderer's, see `setPointerZoom`.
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
  }

  /*
    While one page shows at a time, a swipe sideways on a touch screen turns
    the page, as the arrow keys do. Not where the finger scrolled the page
    sideways, which a zoomed page needs; not while the document is edited; and
    not where the renderer needs the finger itself, as for a selection or a
    marking tool.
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
      if (!odr.getActivity().swipeable) return;
      if (Math.abs(window.scrollX - start.scrollX) > 1 || root.scrollWidth > root.clientWidth + 1) return;
      var touch = event.changedTouches[0];
      var dx = touch.clientX - start.x;
      var dy = touch.clientY - start.y;
      if (Date.now() - start.at > 800 || Math.abs(dx) < 50 || Math.abs(dx) < 2 * Math.abs(dy)) return;
      odr.setPage(odr.getPage() + (dx < 0 ? 1 : -1));
    }, { passive: true });
  }

  // The canvas the renderer painted on the body, for the frame to wear on the
  // overscroll; see the viewer.
  post({ type: 'background', color: getComputedStyle(document.body).backgroundColor });
})();
