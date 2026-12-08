// 내 이펙트 만들기: 도트를 찍어 입자 모양을 만들고, 움직임을 고른다
import { h, segmented, makeCanvas } from './util.js';
import { MOTIONS, trimRows } from './effects.js';

const SIZES = [5, 7, 9];

/** opts: { onSave(def, editingKey), onCancel() } */
export function FxMaker(opts) {
  let N = 7;
  let grid = [];
  let editingKey = null;
  let motion = 'fall';
  let paintVal = null;

  const title = h('div', { class: 'fx-name', id: 'mk-title' }, '내 이펙트 만들기');
  const name = h('input', { type: 'text', id: 'mk-name', maxlength: '8', autocomplete: 'off', 'aria-describedby': 'mk-name-h' });
  const sizeSeg = h('div', { class: 'opts', role: 'group', 'aria-labelledby': 'mk-size-l' }, SIZES.map((n) => h('button', { type: 'button', class: 'btn', 'data-v': n }, `${n}×${n}`)));
  const board = h('div', { class: 'dot-board', role: 'group', 'aria-labelledby': 'mk-dot-l' });
  const count = h('span', { class: 'out', 'aria-live': 'polite' });
  const clearBtn = h('button', { type: 'button', class: 'btn' }, '모두 지우기');
  const flipBtn = h('button', { type: 'button', class: 'btn' }, '좌우 뒤집기');
  const motionSeg = h('div', { class: 'opts-2', role: 'group', 'aria-labelledby': 'mk-motion-l', style: { gap: '8px' } },
    Object.entries(MOTIONS).map(([v, n]) => h('button', { type: 'button', class: 'btn', 'data-v': v }, n)));
  const flipCb = h('input', { type: 'checkbox' });
  const mixCb = h('input', { type: 'checkbox' });
  const prev = h('canvas', { class: 'mk-prev', role: 'img', 'aria-label': '만든 모양 미리보기' });
  const err = h('p', { class: 'help', role: 'alert', style: { color: 'var(--error)' } });
  const saveBtn = h('button', { type: 'button', class: 'btn btn-primary grow' }, '추가하기');
  const cancelBtn = h('button', { type: 'button', class: 'btn' }, '취소');

  const el = h('section', { class: 'sec mk', 'aria-labelledby': 'mk-title', hidden: true },
    title,
    h('p', { class: 'help' }, '칸을 눌러(또는 끌어서) 도트를 찍으면 그 모양이 입자가 돼요. 색은 이펙트의 「입자 색」 목록에서 입자마다 무작위로 칠해져요.'),
    h('div', {}, h('label', { for: 'mk-name', class: 'lbl' }, '이름'), name, h('p', { class: 'help', id: 'mk-name-h' }, '8자까지. 비워 두면 「내 이펙트」로 정해져요.')),
    h('div', {}, h('div', { class: 'sec-title', id: 'mk-size-l', style: { marginBottom: '8px' } }, '판 크기'), sizeSeg),
    h('div', {}, h('div', { class: 'lbl-row' }, h('div', { class: 'sec-title', id: 'mk-dot-l' }, '도트 찍기'), count), board,
      h('div', { class: 'opts', style: { marginTop: '8px' } }, clearBtn, flipBtn)),
    h('div', { class: 'mk-prev-row' }, prev, h('p', { class: 'help' }, '실제 크기 미리보기 (입자 크기 1배일 때 1도트 = 1픽셀)')),
    h('div', {}, h('div', { class: 'sec-title', id: 'mk-motion-l', style: { marginBottom: '8px' } }, '움직임'), motionSeg),
    h('label', { class: 'check' }, flipCb, '팔랑거리기 (좌우로 뒤집히며 움직여요)'),
    h('label', { class: 'check' }, mixCb, '크기 섞기 (큰 것·보통·1~2픽셀 조각이 섞여요)'),
    err,
    h('div', { class: 'opts' }, cancelBtn, saveBtn));

  const setSize = segmented(sizeSeg, N, (v) => resize(+v));
  const setMotion = segmented(motionSeg, motion, (v) => { motion = v; });

  function resize(n) {
    const old = grid, oN = N;
    N = n; grid = Array.from({ length: N }, () => new Array(N).fill(false));
    // 가운데 맞춰 옮겨 담기
    const off = Math.floor((N - oN) / 2);
    old.forEach((row, y) => row.forEach((v, x) => { const ny = y + off, nx = x + off; if (v && ny >= 0 && nx >= 0 && ny < N && nx < N) grid[ny][nx] = true; }));
    setSize(N);
    renderBoard();
  }
  function cellBtn(x, y) {
    const b = h('button', { type: 'button', class: 'dot', 'data-x': x, 'data-y': y, 'aria-pressed': String(grid[y][x]), 'aria-label': `${y + 1}행 ${x + 1}열` });
    b.addEventListener('click', (e) => { if (e.detail === 0) { grid[y][x] = !grid[y][x]; update(); } }); // 키보드(스페이스·엔터)
    return b;
  }
  function renderBoard() {
    board.style.gridTemplateColumns = `repeat(${N}, 1fr)`;
    board.textContent = '';
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) board.append(cellBtn(x, y));
    update();
  }
  function update() {
    [...board.children].forEach((b) => b.setAttribute('aria-pressed', String(grid[+b.dataset.y][+b.dataset.x])));
    const n = grid.flat().filter(Boolean).length;
    count.textContent = `${n}칸 찍음`;
    const rows = trimRows(grid.map((r) => r.map((v) => (v ? '#' : '.')).join('')));
    const w = rows[0]?.length || 1, hh = rows.length || 1, k = 6;
    prev.width = (w + 2) * k; prev.height = (hh + 2) * k;
    const c = prev.getContext('2d');
    c.fillStyle = '#1D2433'; c.fillRect(0, 0, prev.width, prev.height);
    c.fillStyle = '#FFE08A';
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') c.fillRect((x + 1) * k, (y + 1) * k, k, k); }));
    if (n) err.textContent = '';
  }
  // 끌어서 찍기 (마우스·터치)
  const cellFrom = (e) => {
    const t = document.elementFromPoint(e.clientX, e.clientY);
    return t && t.classList.contains('dot') && board.contains(t) ? t : null;
  };
  board.addEventListener('pointerdown', (e) => {
    const t = cellFrom(e); if (!t) return;
    e.preventDefault();
    board.setPointerCapture(e.pointerId);
    const x = +t.dataset.x, y = +t.dataset.y;
    paintVal = !grid[y][x]; grid[y][x] = paintVal; update();
  });
  board.addEventListener('pointermove', (e) => {
    if (paintVal === null || !board.hasPointerCapture(e.pointerId)) return;
    const t = cellFrom(e); if (!t) return;
    const x = +t.dataset.x, y = +t.dataset.y;
    if (grid[y][x] !== paintVal) { grid[y][x] = paintVal; update(); }
  });
  const end = () => { paintVal = null; };
  board.addEventListener('pointerup', end);
  board.addEventListener('pointercancel', end);

  clearBtn.addEventListener('click', () => { grid.forEach((r) => r.fill(false)); update(); });
  flipBtn.addEventListener('click', () => { grid.forEach((r) => r.reverse()); update(); });
  cancelBtn.addEventListener('click', () => { close(); opts.onCancel && opts.onCancel(); });
  saveBtn.addEventListener('click', () => {
    const rows = trimRows(grid.map((r) => r.map((v) => (v ? '#' : '.')).join('')));
    if (!rows.length) { err.textContent = '✕ 도트를 한 칸 이상 찍어 주세요.'; board.querySelector('.dot')?.focus(); return; }
    const def = {
      key: editingKey || 'c' + Date.now().toString(36),
      name: name.value.trim().slice(0, 8) || '내 이펙트',
      motion, flip: flipCb.checked, mix: mixCb.checked, rows,
    };
    const k = editingKey;
    close();
    opts.onSave(def, k);
  });

  function open(def) {
    editingKey = def ? def.key : null;
    title.textContent = def ? `「${def.name}」 모양 고치기` : '내 이펙트 만들기';
    saveBtn.textContent = def ? '고친 모양 저장' : '추가하기';
    name.value = def ? def.name : '';
    motion = def ? def.motion : 'fall'; setMotion(motion);
    flipCb.checked = def ? !!def.flip : true;
    mixCb.checked = def ? !!def.mix : false;
    const rows = def ? def.rows : ['..#..', '.###.', '#####', '.###.', '..#..'];
    N = SIZES.find((s) => s >= Math.max(rows.length, rows[0].length)) || 9;
    grid = Array.from({ length: N }, () => new Array(N).fill(false));
    const oy = Math.floor((N - rows.length) / 2), ox = Math.floor((N - rows[0].length) / 2);
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') grid[y + oy][x + ox] = true; }));
    setSize(N);
    err.textContent = '';
    renderBoard();
    el.hidden = false;
    el.scrollIntoView({ block: 'nearest' });
    name.focus();
  }
  function close() { el.hidden = true; }
  return { el, open, close, isOpen: () => !el.hidden };
}

export { makeCanvas };
