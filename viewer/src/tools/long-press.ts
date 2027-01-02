const LONG_PRESS_MS = 500;

/*
  A long press on a button does something else than a click, for a touch
  screen, where a small arrow beside it is hard to hit. The click that ends the
  press is then not a tap on the button. A long touch may also bring the
  context menu, which goes the same way, as does a right click.

  `act` opens something modal; call the answer when that is gone.
*/
export function onLongPress(button: HTMLElement, act: () => void, isOpen: () => boolean): () => void {
  let timer = 0;
  // a pointer is down on the button, and the click it ends with is its own
  let down = false;
  // that click comes after `act`, and is not a tap on the button
  let pressed = false;

  function press() {
    window.clearTimeout(timer);
    pressed = down;
    act();
  }

  button.addEventListener('pointerdown', (e) => {
    pressed = false;
    if (e.button !== 0) return;
    down = true;
    timer = window.setTimeout(press, LONG_PRESS_MS);
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel'] as const) {
    button.addEventListener(type, () => {
      window.clearTimeout(timer);
      // the click comes after pointerup, and still belongs to the press
      if (type !== 'pointerup') down = false;
    });
  }
  button.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!isOpen()) press();
  });
  button.addEventListener(
    'click',
    (e) => {
      down = false;
      if (!pressed) return;
      pressed = false;
      e.stopImmediatePropagation();
    },
    { capture: true },
  );
  // by then the press is over, whether a click ended it or not
  return () => {
    pressed = false;
    down = false;
  };
}
