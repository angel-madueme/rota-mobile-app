import React from 'react';

/** Tracks hover / focus-visible / pressed for M3 state layers. */
export function useInteraction(disabled) {
  const [hover, setHover] = React.useState(false);
  const [focus, setFocus] = React.useState(false);
  const [pressed, setPressed] = React.useState(false);
  const handlers = disabled ? {} : {
    onPointerEnter: (e) => { if (e.pointerType === 'mouse') setHover(true); },
    onPointerLeave: () => { setHover(false); setPressed(false); },
    onPointerDown: () => setPressed(true),
    onPointerUp: () => setPressed(false),
    onFocus: (e) => { try { setFocus(e.target.matches(':focus-visible')); } catch (_) { setFocus(true); } },
    onBlur: () => setFocus(false),
  };
  return { hover, focus, pressed, handlers };
}

/** Absolutely-positioned M3 state layer. Parent must be position:relative + overflow:hidden. */
export function StateLayer({ color = 'currentColor', hover, focus, pressed, dragged }) {
  const o = dragged ? 0.16 : pressed ? 0.10 : focus ? 0.10 : hover ? 0.08 : 0;
  return (
    <span aria-hidden="true" style={{
      position: 'absolute', inset: 0, borderRadius: 'inherit', background: color, opacity: o, pointerEvents: 'none',
      transition: 'opacity var(--md-sys-motion-duration-short3) var(--md-sys-motion-easing-standard)',
    }} />
  );
}

/** Focus ring per Rota: 3dp secondary outline, 2dp offset. */
export function focusRing(focus, radius) {
  return focus ? { outline: '3px solid var(--md-sys-color-secondary)', outlineOffset: 2, borderRadius: radius } : { outline: 'none' };
}
