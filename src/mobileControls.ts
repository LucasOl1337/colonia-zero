export function installMobileControls() {
  const view = window.visualViewport;
  function resize() {
    if (!view || view.scale !== 1) return;
    document.documentElement.style.setProperty('--view-height', `${view.height}px`);
    document.documentElement.style.setProperty('--view-top', `${view.offsetTop}px`);
    const el = document.activeElement;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      (el.closest('.db-topic') ?? el).scrollIntoView({ block: 'nearest' });
    }
  }
  view?.addEventListener('resize', resize);
  view?.addEventListener('scroll', resize);
  resize();
  document.addEventListener('focusin', () => requestAnimationFrame(resize));
  document.addEventListener('keydown', (e) => {
    if (
      e.key === 'Enter' &&
      !e.isComposing &&
      e.target instanceof HTMLInputElement &&
      ['number', 'text'].includes(e.target.type) &&
      !e.target.form
    ) {
      e.preventDefault();
      e.target.blur();
    }
  });
  // Alguns navegadores sintetizam click no fim de um arraste curto.
  let origin: { x: number; y: number } | undefined;
  let moved = false;
  document.addEventListener(
    'pointerdown',
    (e) => {
      moved = false;
      origin = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY } : undefined;
    },
    true,
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      if (origin && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 8) moved = true;
    },
    true,
  );
  document.addEventListener(
    'pointercancel',
    () => {
      if (origin) moved = true;
    },
    true,
  );
  document.addEventListener(
    'click',
    (e) => {
      if (moved && e.detail && e.target instanceof Element && e.target.closest('button,label,select,input')) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
}
