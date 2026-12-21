// Full screen for the game, where the browser has it (Android; not Safari on
// the iPhone). It needs a touch to start, so the first touch asks for it and
// then tries to lock the screen sideways, which makes the quarter-turn
// drawing of kip.css unnecessary.

export function wantsFullscreen(doc = globalThis.document) {
  const el = doc && doc.documentElement;
  return !!(el && typeof el.requestFullscreen === 'function' && doc.fullscreenEnabled !== false);
}

export function installFullscreen(win = globalThis) {
  const doc = win.document;
  if (!wantsFullscreen(doc)) return () => {};
  const coarse = !!(win.matchMedia && win.matchMedia('(pointer: coarse)').matches);
  if (!coarse) return () => {}; // a desktop browser stays as it is
  const onTouch = () => {
    if (doc.fullscreenElement) return;
    const active = doc.activeElement && doc.activeElement.tagName;
    if (active === 'INPUT' || active === 'TEXTAREA') return; // typing a name
    Promise.resolve(doc.documentElement.requestFullscreen({ navigationUI: 'hide' }))
      .then(() => {
        const o = win.screen && win.screen.orientation;
        return o && typeof o.lock === 'function' ? o.lock('landscape') : null;
      })
      .catch(() => {});
  };
  doc.addEventListener('pointerup', onTouch);
  return () => doc.removeEventListener('pointerup', onTouch);
}
