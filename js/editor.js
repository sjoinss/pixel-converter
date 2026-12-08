// ③ 칸 고치기: 펜 / 지우개(원래 색) / 스포이드 / 채우기, 되돌리기 30번, 색 수 줄이기
import { $, h, clamp, toast, segmented, colorName } from './util.js';
import { S } from './state.js';
import { cloneArt, reduceColors, compact } from './engine.js';
import { ColorPicker } from './colorui.js';
import { attachZoom } from './zoom.js';

const MAX_UNDO = 30;
let undo = [], redo = [];
let tool = 'pen';
let selHex = null;
let cs = 16; // 칸 크기(px)
let cursor = { x: 0, y: 0 };
let showCursor = false;
let lastArtVer = -1;
const cv = $('#ed-cv');
let addPicker;
let setTool = () => {};

export function init() {
  const setToolA = segmented($('#tool-seg'), tool, (v) => pickTool(v));
  // 모바일 하단 바: 도구 + 되돌리기/다시하기
  const mt = $('#m-ed-tools');
  const mtools = [['pen', '✎', '펜'], ['eraser', '⌫', '지우개'], ['picker', '◉', '스포이드'], ['fill', '▨', '채우기']].map(([v, ic, nm]) => {
    const b = h('button', { type: 'button', class: 'btn btn-tool', 'data-v': v, 'aria-pressed': String(v === tool), style: { minWidth: '64px' } }, h('span', { 'aria-hidden': 'true' }, ic), nm);
    b.addEventListener('click', () => pickTool(v));
    mt.append(b); return b;
  });
  const mu = h('button', { type: 'button', class: 'btn', 'aria-label': '되돌리기', id: 'm-ed-undo' }, '↶');
  const mr = h('button', { type: 'button', class: 'btn', 'aria-label': '다시하기', id: 'm-ed-redo' }, '↷');
  mu.addEventListener('click', doUndo); mr.addEventListener('click', doRedo);
  mt.append(mu, mr);
  function pickTool(v) {
    tool = v; setToolA(v);
    mtools.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    info(toolName() + ' 도구를 골랐어요.');
  }
  setTool = pickTool;
  $('#ed-target').addEventListener('input', () => { $('#ed-target-out').textContent = $('#ed-target').value + '색'; });
  $('#ed-undo').addEventListener('click', doUndo);
  $('#ed-redo').addEventListener('click', doRedo);
  $('#ed-zin').addEventListener('click', () => zoom(1));
  $('#ed-zout').addEventListener('click', () => zoom(-1));
  $('#ed-reset').addEventListener('click', () => {
    if (!S.result) return;
    snapshot();
    S.art = cloneArt(S.result); S.artEdited = false; S.artVer++;
    lastArtVer = S.artVer;
    selHex = S.art.pal[0];
    render(); toast('처음 상태(변환 결과)로 되돌렸어요. 되돌리기로 다시 가져올 수 있어요.');
  });
  $('#ed-reduce').addEventListener('click', () => {
    const a = S.art; if (!a) return;
    const n = compact(a).pal.length;
    const t = clamp(Math.round(+$('#ed-target').value || n), 1, 64);
    if (t >= n) { toast(`지금 ${n}색이에요. 슬라이더를 그보다 작게 옮겨 주세요.`, 'warn'); return; }
    snapshot();
    S.art = reduceColors(a, t); changed();
    if (!S.art.pal.includes(selHex)) selHex = S.art.pal[0];
    render(); toast(`비슷한 색끼리 합쳐서 ${n}색 → ${S.art.pal.length}색이 됐어요.`);
  });
  addPicker = ColorPicker(() => {});
  addPicker.set('#2F45C5');
  $('#ed-picker').append(addPicker.el);
  $('#ed-addcol').addEventListener('click', () => {
    const hx = addPicker.get();
    if (!S.art.pal.includes(hx)) { S.art.pal.push(hx); }
    selHex = hx; renderPal(); toast(`${colorName(hx)} ${hx}을(를) 칠할 색에 추가했어요.`);
  });

  const zs = attachZoom($('#ed-wrap'), cv, { get: () => cs, set: (n) => { cs = n; render(); }, min: 4, max: 64 });
  let touch = null;
  cv.addEventListener('pointerdown', (e) => {
    const c = cellAt(e); if (!c) return;
    showCursor = false;
    // 터치는 탭으로만 고친다 (끌면 화면 이동)
    if (e.pointerType === 'touch') { touch = { x: e.clientX, y: e.clientY, c }; return; }
    cv.setPointerCapture(e.pointerId);
    if (tool === 'pen' || tool === 'eraser') { snapshot(); stroke = true; }
    if (tool === 'fill') snapshot();
    apply(c.x, c.y, true);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!stroke || !cv.hasPointerCapture(e.pointerId)) return;
    const c = cellAt(e); if (c) apply(c.x, c.y, false);
  });
  const end = (e) => {
    if (touch && !zs.multi && e.type === 'pointerup' && Math.hypot(e.clientX - touch.x, e.clientY - touch.y) < 10) {
      if (tool !== 'picker') snapshot();
      apply(touch.c.x, touch.c.y, true);
      if (tool === 'pen' || tool === 'eraser') finishStroke();
    }
    touch = null;
    if (stroke) { stroke = false; finishStroke(); }
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('keydown', (e) => {
    const a = S.art; if (!a) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) {
      e.preventDefault(); showCursor = true;
      cursor.x = clamp(cursor.x + d[0], 0, a.w - 1); cursor.y = clamp(cursor.y + d[1], 0, a.h - 1);
      draw(); scrollToCell(cursor.x, cursor.y);
      const hx = a.pal[a.idx[cursor.y * a.w + cursor.x]];
      info(`${cursor.x + 1}열 ${cursor.y + 1}행: ${colorName(hx)} ${hx}`);
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault(); showCursor = true;
      if (tool !== 'picker') snapshot();
      apply(cursor.x, cursor.y, true); finishStroke();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
  });
  cv.addEventListener('focus', () => { showCursor = true; draw(); });
  cv.addEventListener('blur', () => { showCursor = false; draw(); });
}
let stroke = false;
let strokeCount = 0;

const toolName = () => ({ pen: '펜', eraser: '지우개', picker: '스포이드', fill: '채우기' })[tool];
function info(t) { $('#ed-info').textContent = t; }

export function enter() {
  const a = S.art;
  if (!a) return;
  if (lastArtVer !== S.artVer) {
    undo = []; redo = [];
    lastArtVer = S.artVer;
    selHex = a.pal[0];
    const fitK = Math.min(($('#ed-wrap').parentElement.clientWidth - 18) / a.w, (window.innerWidth <= 760 ? 282 : 542) / a.h);
    cs = clamp(Math.floor(fitK), 6, 40);
    cursor = { x: 0, y: 0 };
    $('#ed-target').value = Math.max(1, compact(a).pal.length - 2);
    $('#ed-target').max = Math.max(2, compact(a).pal.length);
  }
  render();
}

function snapshot() {
  undo.push({ pal: S.art.pal.slice(), idx: S.art.idx.slice() });
  if (undo.length > MAX_UNDO) undo.shift();
  redo = [];
  strokeCount = 0;
}
function restore(st) { S.art.pal = st.pal; S.art.idx = st.idx; changed(); render(); }
function doUndo() {
  if (!undo.length) return;
  redo.push({ pal: S.art.pal.slice(), idx: S.art.idx.slice() });
  restore(undo.pop()); toast('한 번 되돌렸어요.');
}
function doRedo() {
  if (!redo.length) return;
  undo.push({ pal: S.art.pal.slice(), idx: S.art.idx.slice() });
  restore(redo.pop()); toast('다시 했어요.');
}
function changed() { S.artEdited = true; S.artVer++; lastArtVer = S.artVer; }
function finishStroke() {
  if (strokeCount === 0 && (tool === 'pen' || tool === 'eraser')) undo.pop(); // 아무것도 안 바뀜
  else if (strokeCount > 0) { changed(); renderMeta(); }
  strokeCount = 0;
}

function palIndex(hx) {
  let i = S.art.pal.indexOf(hx);
  if (i < 0) { S.art.pal.push(hx); i = S.art.pal.length - 1; }
  return i;
}
function apply(x, y, first) {
  const a = S.art, i = y * a.w + x;
  cursor = { x, y };
  if (tool === 'picker') {
    if (!first) return;
    selHex = a.pal[a.idx[i]]; renderPal();
    info(`스포이드: ${colorName(selHex)} ${selHex}을(를) 골랐어요.`);
    return;
  }
  if (tool === 'fill') {
    if (!first) return;
    const target = a.idx[i], to = palIndex(selHex);
    if (target === to) { undo.pop(); info('이미 같은 색이에요.'); return; }
    const st = [i]; const seen = new Uint8Array(a.idx.length); seen[i] = 1; let n = 0;
    while (st.length) {
      const p = st.pop(); a.idx[p] = to; n++;
      const px = p % a.w, py = (p / a.w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = px + dx, ny = py + dy; if (nx < 0 || ny < 0 || nx >= a.w || ny >= a.h) continue;
        const q = ny * a.w + nx; if (!seen[q] && a.idx[q] === target) { seen[q] = 1; st.push(q); }
      }
    }
    strokeCount = n; changed(); render(); info(`이어진 ${n}칸을 채웠어요.`);
    return;
  }
  const hx = tool === 'eraser' ? S.result.pal[S.result.idx[i]] : selHex;
  const to = palIndex(hx);
  if (a.idx[i] === to) return;
  a.idx[i] = to; strokeCount++;
  drawCell(x, y); if (showCursor) draw();
}

function cellAt(e) {
  const r = cv.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) / r.width) * S.art.w);
  const y = Math.floor(((e.clientY - r.top) / r.height) * S.art.h);
  if (x < 0 || y < 0 || x >= S.art.w || y >= S.art.h) return null;
  return { x, y };
}
function zoom(d) {
  const steps = [4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 56, 64];
  let i = steps.findIndex((s) => s >= cs); if (i < 0) i = steps.length - 1;
  cs = steps[clamp(i + d, 0, steps.length - 1)];
  render(); info(`칸 크기 ${cs}px`);
}
function scrollToCell(x, y) {
  const w = $('#ed-wrap');
  const px = x * cs + cv.offsetLeft, py = y * cs + cv.offsetTop;
  if (px < w.scrollLeft || px + cs > w.scrollLeft + w.clientWidth) w.scrollLeft = px - w.clientWidth / 2;
  if (py < w.scrollTop || py + cs > w.scrollTop + w.clientHeight) w.scrollTop = py - w.clientHeight / 2;
}

function render() {
  const a = S.art;
  cv.width = a.w * cs; cv.height = a.h * cs;
  draw(); renderPal(); renderMeta();
}
function drawCell(x, y) {
  const a = S.art, c = cv.getContext('2d');
  c.fillStyle = a.pal[a.idx[y * a.w + x]];
  c.fillRect(x * cs, y * cs, cs, cs);
  if (cs >= 8) { c.strokeStyle = 'rgba(29,36,51,.3)'; c.lineWidth = 1; c.strokeRect(x * cs + 0.5, y * cs + 0.5, cs - 1, cs - 1); }
}
function draw() {
  const a = S.art, c = cv.getContext('2d');
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    c.fillStyle = a.pal[a.idx[y * a.w + x]];
    c.fillRect(x * cs, y * cs, cs, cs);
  }
  if (cs >= 8) {
    c.strokeStyle = 'rgba(29,36,51,.3)'; c.lineWidth = 1; c.beginPath();
    for (let x = 0; x <= a.w; x++) { c.moveTo(x * cs + 0.5, 0); c.lineTo(x * cs + 0.5, a.h * cs); }
    for (let y = 0; y <= a.h; y++) { c.moveTo(0, y * cs + 0.5); c.lineTo(a.w * cs, y * cs + 0.5); }
    c.stroke();
  }
  if (showCursor) {
    c.lineWidth = 3; c.strokeStyle = '#fff'; c.strokeRect(cursor.x * cs + 1.5, cursor.y * cs + 1.5, cs - 3, cs - 3);
    c.lineWidth = 1.5; c.strokeStyle = '#2F45C5'; c.strokeRect(cursor.x * cs + 0.75, cursor.y * cs + 0.75, cs - 1.5, cs - 1.5);
  }
}
function renderPal() {
  const a = S.art, box = $('#ed-pal'), mbox = $('#m-ed-pal');
  box.textContent = ''; mbox.textContent = '';
  a.pal.forEach((hx, i) => {
    const on = hx === selHex, nm = colorName(hx);
    const pick = () => { selHex = hx; if (tool === 'picker' || tool === 'eraser') setTool('pen'); renderPal(); info(`${i + 1}번 ${nm} ${hx}을(를) 골랐어요.`); };
    const b = h('button', { type: 'button', class: 'col-btn', 'aria-pressed': String(on), 'aria-label': `${i + 1}번 ${nm} ${hx}` },
      h('span', { class: 'chip', 'aria-hidden': 'true', style: { background: hx } }), nm);
    b.addEventListener('click', pick);
    box.append(b);
    const m = h('button', { type: 'button', class: 'm-sw', 'aria-pressed': String(on), 'aria-label': `${i + 1}번 ${nm} ${hx}`, style: { background: hx } });
    m.addEventListener('click', pick);
    mbox.append(m);
  });
}
function renderMeta() {
  const a = S.art, r = S.result;
  let n = 0;
  for (let i = 0; i < a.idx.length; i++) if (a.pal[a.idx[i]] !== r.pal[r.idx[i]]) n++;
  const colors = compact(a).pal.length;
  $('#ed-count').textContent = `${n}칸 고침`;
  $('#ed-changed').textContent = `고친 칸 ${n}개 · 지금 ${colors}색 · ${a.w}×${a.h}칸 · 되돌리기 ${undo.length}번 가능`;
  $('#ed-reset').disabled = n === 0;
  for (const id of ['#ed-undo', '#m-ed-undo']) $(id).disabled = !undo.length;
  for (const id of ['#ed-redo', '#m-ed-redo']) $(id).disabled = !redo.length;
  const tg = $('#ed-target');
  tg.max = Math.max(2, colors);
  if (+tg.value > colors) tg.value = Math.max(1, colors - 1);
  $('#ed-target-out').textContent = tg.value + '색';
  $('#ed-reduce').disabled = colors <= 1;
}
