// The lyrics view's calm mode, without the DOM: buttons show on any mouse move and go after `delayMs` of stillness,
// never while the pointer rests on them or the keyboard is on them.

/** Only keyboard focus holds the buttons: a mouse click also focuses a button, and must not stop the calm mode. */
export function holdsFocus(target: { matches(selector: string): boolean }): boolean {
  return target.matches(':focus-visible');
}

export type CalmLook = 'off' | 'shown' | 'hidden';
/** `fold`: the width goes too, for a row of buttons. `fade`: the button goes and comes back in place. */
export type CalmWay = 'fold' | 'fade';
const FADE = 'opacity 200ms ease';
const FOLD = 'opacity 200ms ease, max-inline-size 250ms ease, padding-inline 250ms ease, margin-inline 250ms ease';

/**
 * Inline style of a calm-mode button. A hidden one folds to no width, so the buttons left slide to the edge; 'off'
 * clears every property, giving Deezer's buttons back exactly as they were.
 */
export function calmStyle(look: CalmLook, way: CalmWay = 'fold'): Record<'transition' | 'opacity' | 'pointerEvents' | 'maxInlineSize' | 'minInlineSize'
  | 'paddingInline' | 'marginInline' | 'overflow', string> {
  if (look === 'off') {
    return { transition: '', opacity: '', pointerEvents: '', maxInlineSize: '', minInlineSize: '', paddingInline: '', marginInline: '', overflow: '' };
  }
  const hidden = look === 'hidden';
  if (way === 'fade') return { ...calmStyle('off'), transition: FADE, opacity: hidden ? '0' : '', pointerEvents: hidden ? 'none' : '' };
  return {
    transition: FOLD,
    opacity: hidden ? '0' : '',
    pointerEvents: hidden ? 'none' : '',
    // A length both ways, so the width animates (auto would jump); wider than any header item.
    maxInlineSize: hidden ? '0px' : '160px',
    minInlineSize: hidden ? '0px' : '',
    paddingInline: hidden ? '0px' : '',
    marginInline: hidden ? '0px' : '',
    overflow: hidden ? 'hidden' : '',
  };
}

export function createCalmTimer(opts: {
  delayMs: number;
  now(): number;
  schedule(fn: () => void, ms: number): () => void;
  onChange(calm: boolean): void;
}) {
  let calm: boolean | null = null;
  let open = false;
  let pointerIn = false;
  let focusIn = false;
  let cancel: (() => void) | null = null;

  const set = (next: boolean) => {
    if (calm === next) return;
    calm = next;
    opts.onChange(next);
  };
  const stopTimer = () => {
    cancel?.();
    cancel = null;
  };
  /** Shows the buttons, then counts down again unless something holds them. */
  const wake = () => {
    if (!open) return;
    set(false);
    stopTimer();
    if (pointerIn || focusIn) return;
    cancel = opts.schedule(() => {
      cancel = null;
      set(true);
    }, opts.delayMs);
  };

  return {
    opened() {
      open = true;
      calm = null;
      wake();
    },
    closed() {
      open = false;
      stopTimer();
    },
    moved: wake,
    /** The pointer left the window: it no longer rests on the buttons, wherever it left from. */
    left() {
      pointerIn = false;
      if (open && !focusIn && calm === false) wake();
    },
    pointerInHeader(inside: boolean) {
      pointerIn = inside;
      wake();
    },
    focusInHeader(inside: boolean) {
      focusIn = inside;
      wake();
    },
  };
}
