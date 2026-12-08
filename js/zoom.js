// 판 확대·축소: 두 손가락 벌리기/모으기, 한 손가락 끌어 이동, Ctrl+휠
// get(): 지금 칸 크기(px), set(n): 칸 크기 바꾸고 다시 그리기
export function attachZoom(wrap, cv, { get, set, min, max }) {
  const pts = new Map();
  let pinch = null, pan = null;
  const state = { multi: false };
  const clampN = (n) => Math.max(min, Math.min(max, Math.round(n)));

  /** 화면의 (clientX, clientY) 지점을 고정한 채 칸 크기를 바꾼다 */
  function zoomAt(newSize, clientX, clientY, base) {
    const old = base ? base.size : get();
    newSize = clampN(newSize);
    if (newSize === get()) return;
    const wr = wrap.getBoundingClientRect();
    const sl = base ? base.sl : wrap.scrollLeft, st = base ? base.st : wrap.scrollTop;
    const ox = cv.offsetLeft, oy = cv.offsetTop;
    const px = base ? base.mx : clientX, py = base ? base.my : clientY;
    const cx = (px - wr.left + sl - ox) / old, cy = (py - wr.top + st - oy) / old;
    set(newSize);
    wrap.scrollLeft = cx * newSize + cv.offsetLeft - (clientX - wr.left);
    wrap.scrollTop = cy * newSize + cv.offsetTop - (clientY - wr.top);
  }
  const mid = () => { const a = [...pts.values()]; return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 }; };
  const dist = () => { const a = [...pts.values()]; return Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1; };

  cv.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    if (pts.size === 0) state.multi = false;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      state.multi = true; pan = null;
      const m = mid();
      pinch = { d: dist(), size: get(), sl: wrap.scrollLeft, st: wrap.scrollTop, mx: m.x, my: m.y };
    } else if (pts.size === 1) {
      pan = { x: e.clientX, y: e.clientY, sl: wrap.scrollLeft, st: wrap.scrollTop, moved: false };
    }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size >= 2) {
      const m = mid();
      zoomAt(pinch.size * (dist() / pinch.d), m.x, m.y, pinch);
    } else if (pan) {
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
      if (Math.hypot(dx, dy) > 10) pan.moved = true;
      if (pan.moved) { wrap.scrollLeft = pan.sl - dx; wrap.scrollTop = pan.st - dy; }
    }
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 0) pan = null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  wrap.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const s = get();
    zoomAt(s + (e.deltaY < 0 ? Math.max(1, s * 0.15) : -Math.max(1, s * 0.15)), e.clientX, e.clientY);
  }, { passive: false });
  return state;
}
