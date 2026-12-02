/**
 * Moving an entry between months with pointer events (mouse, pen and touch).
 *  - mouse: press anywhere on a card and move
 *  - touch / pen: press and hold ~0.4s on a card (a short buzz confirms it), or use the grip handle right away
 *  - keyboard: Alt + arrows, handled in the board component
 * Needs `.card[data-id][data-mi]` elements and `.month[data-mi]` drop targets in the DOM.
 */
type Drag = {
  card: HTMLElement; id: string; fromMI: number; sx: number; sy: number; x: number; y: number;
  started: boolean; pid: number; pointer: string; viaGrip: boolean; target: HTMLElement | null;
  ghost?: HTMLElement; ox: number; oy: number;
};
const HOLD_MS = 400;

export function setupDrag(onMove: (id: string, fromMI: number, toMI: number) => void): () => void {
  let drag: Drag | null = null;
  let hold: number | undefined;

  const hit = () => {
    if (!drag) return;
    const el = document.elementFromPoint(drag.x, drag.y);
    const m = (el && (el.closest('.month') as HTMLElement | null)) || null;
    if (drag.target !== m) {
      drag.target?.classList.remove('drop');
      drag.target = m;
      if (m && Number(m.dataset.mi) !== drag.fromMI) m.classList.add('drop');
    }
  };
  const ghostAt = () => { if (drag?.ghost) drag.ghost.style.transform = `translate(${drag.x - drag.ox}px, ${drag.y - drag.oy}px) rotate(1.2deg)`; };
  const autoScroll = () => {
    if (!drag?.started) return;
    const edge = 70, H = window.innerHeight;
    const bar = document.querySelector('.totals')?.getBoundingClientRect().height ?? 0;
    let dy = 0;
    if (drag.y < edge + 56) dy = -Math.ceil((edge + 56 - drag.y) / 4);
    else if (drag.y > H - bar - edge) dy = Math.ceil((drag.y - (H - bar - edge)) / 4);
    if (dy) { window.scrollBy({ top: dy, behavior: 'instant' as ScrollBehavior }); hit(); }
    requestAnimationFrame(autoScroll);
  };
  const start = () => {
    if (!drag || drag.started) return;
    window.clearTimeout(hold);
    drag.started = true;
    const r = drag.card.getBoundingClientRect();
    drag.ox = drag.sx - r.left; drag.oy = drag.sy - r.top;
    const g = drag.card.cloneNode(true) as HTMLElement;
    g.classList.add('dragghost'); g.removeAttribute('tabindex'); g.setAttribute('aria-hidden', 'true'); g.style.width = r.width + 'px';
    document.body.appendChild(g); drag.ghost = g;
    drag.card.classList.add('dragging'); document.body.classList.add('is-dragging');
    if (drag.pointer !== 'mouse') navigator.vibrate?.(12);
    ghostAt(); hit();
    requestAnimationFrame(autoScroll);
  };
  const end = (drop: boolean) => {
    window.clearTimeout(hold);
    const d = drag; drag = null;
    if (!d || !d.started) return;
    swallowClick = true; setTimeout(() => { swallowClick = false; }, 0);
    d.ghost?.remove(); d.card.classList.remove('dragging'); document.body.classList.remove('is-dragging');
    d.target?.classList.remove('drop');
    if (drop && d.target && Number(d.target.dataset.mi) !== d.fromMI) onMove(d.id, d.fromMI, Number(d.target.dataset.mi));
  };
  let swallowClick = false;

  const down = (e: PointerEvent) => {
    const t = e.target as Element | null;
    const card = t?.closest?.('.card') as HTMLElement | null;
    if (!card || card.classList.contains('dragghost') || e.button > 0) return;
    if (t!.closest('.tick, .eye, button:not(.grip)')) return;
    const viaGrip = !!t!.closest('.grip');
    drag = { card, id: card.dataset.id!, fromMI: Number(card.dataset.mi), sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, started: false, pid: e.pointerId, pointer: e.pointerType, viaGrip, target: null, ox: 0, oy: 0 };
    if (viaGrip) e.preventDefault();
    else if (e.pointerType !== 'mouse') hold = window.setTimeout(start, HOLD_MS);
  };
  const move = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pid) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.started) {
      const dist = Math.hypot(drag.x - drag.sx, drag.y - drag.sy);
      if (drag.pointer !== 'mouse' && !drag.viaGrip) { if (dist > 9) { window.clearTimeout(hold); drag = null; } return; } // the finger is scrolling
      if (dist < 6) return;
      start();
    }
    e.preventDefault(); ghostAt(); hit();
  };
  const up = (e: PointerEvent) => { if (drag && e.pointerId === drag.pid) end(true); };
  const cancel = (e: PointerEvent) => { if (drag && e.pointerId === drag.pid) end(false); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && drag?.started) end(false); };
  const touchmove = (e: TouchEvent) => { if (drag?.started && e.cancelable) e.preventDefault(); }; // once lifted, the page must not scroll under the finger
  const ctx = (e: Event) => { if (drag && drag.pointer !== 'mouse') e.preventDefault(); };
  const click = (e: MouseEvent) => { if (swallowClick) { e.stopPropagation(); e.preventDefault(); } };

  document.addEventListener('pointerdown', down);
  document.addEventListener('pointermove', move, { passive: false });
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', cancel);
  document.addEventListener('keydown', key);
  document.addEventListener('touchmove', touchmove, { passive: false });
  document.addEventListener('contextmenu', ctx);
  document.addEventListener('click', click, true);
  return () => {
    end(false);
    document.removeEventListener('pointerdown', down); document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', cancel);
    document.removeEventListener('keydown', key); document.removeEventListener('touchmove', touchmove);
    document.removeEventListener('contextmenu', ctx); document.removeEventListener('click', click, true);
  };
}
