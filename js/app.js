// 픽셀 변환기 — 화면 흐름 / ① 올리기·자르기 / ② 변환·이펙트·저장
import { $, $$, h, clamp, toast, segmented, tabs, download, canvasBlob, safeName, busy, nextFrame, makeCanvas, reducedMotion, load, save } from './util.js';
import { S, on, emit, saveFx, DEFAULT_CONV, ensureArt } from './state.js';
import { loadImageFile, sampleImage, rotate, cropRect, rowsFor, cropPreview, convert, artToCanvas, cloneArt, LoadError, RATIOS } from './engine.js';
import { ColorListEditor, PaletteStore, DEFAULT_PALETTES, FX_PALETTES } from './colorui.js';
import { FX, FX_BY, MAX_ON, XR_NAMES, YR_NAMES, usesY, drawFx, fxGrid, FPS, anyOn, onKeys } from './effects.js';
import { GifWriter, PaletteMapper } from './gif.js';
import * as Editor from './editor.js';
import * as Pattern from './pattern.js';
import * as Game from './game.js';

// ================= 단계 이동 =================
const stepBtns = $$('.steps button');
function canGo(n) {
  if (n === 1) return true;
  if (n === 2) return !!S.src;
  return !!S.result;
}
function refreshNav() {
  stepBtns.forEach((b) => {
    const n = +b.dataset.step;
    b.disabled = !canGo(n);
    if (n === S.step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.classList.toggle('done', n < S.step && canGo(n));
    const t = b.querySelector('.t').textContent;
    b.setAttribute('aria-label', `${n}단계 ${t}${n === S.step ? ' (지금 단계)' : ''}${b.disabled ? ' (아직 갈 수 없어요)' : ''}`);
  });
}
export function go(n, opts = {}) {
  n = +n;
  if (!canGo(n)) {
    toast(n === 2 ? '먼저 사진을 올려 주세요.' : '먼저 변환을 마쳐 주세요.', 'warn');
    return;
  }
  const prev = S.step;
  S.step = n;
  $$('.screen').forEach((s) => { s.hidden = s.id !== 's' + n; });
  refreshNav();
  if (n === 2) enter2();
  if (n !== 2) stopFx();
  if (n >= 3) ensureArt(cloneArt);
  if (n === 3) Editor.enter();
  if (n === 4) Pattern.enter();
  if (n === 5) Game.enter(opts.sub);
  if (prev !== n && !opts.noFocus) {
    window.scrollTo({ top: 0 });
    $('#main').focus({ preventScroll: true });
  }
  try { history.replaceState(null, '', '#step' + n); } catch {}
}
stepBtns.forEach((b) => b.addEventListener('click', () => go(b.dataset.step)));
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]');
  if (g) go(g.dataset.go);
});
on('go', (d) => go(d.step, d));
on('art-reset', ({ hadEdits }) => { if (hadEdits) toast('변환 설정이 바뀌어서 칸 고치기를 새 그림으로 다시 시작해요.', 'warn'); });

// ================= 칸 수 조절 (①, ② 공용) =================
const PRESETS = [16, 32, 48, 64, 128, 256];
const colsFromV = (v) => Math.round(8 * Math.pow(32, v / 100));
const vFromCols = (c) => clamp((100 * Math.log(c / 8)) / Math.log(32), 0, 100);
const colsUIs = [];
function makeColsField(container, idp) {
  const out = h('output', { for: idp + 'r' });
  const range = h('input', { type: 'range', id: idp + 'r', min: '0', max: '100', step: '0.1', 'aria-describedby': idp + 'h' });
  const presets = h('div', { class: 'presets', role: 'group', 'aria-label': '칸 수 빠르게 고르기' },
    PRESETS.map((p) => h('button', { type: 'button', class: 'btn btn-sm', 'data-c': p, 'aria-pressed': 'false' }, String(p))));
  const help = h('p', { class: 'help', id: idp + 'h' });
  container.append(h('label', { class: 'lbl', for: idp + 'r' }, '칸 수(가로)', out), range, presets, help);
  const update = () => {
    const c = S.conv.cols;
    range.value = vFromCols(c);
    range.setAttribute('aria-valuetext', `가로 ${c}칸`);
    const rows = rowsFor(c, S.crop.ratio);
    out.textContent = `${c} × ${rows}칸`;
    $$('button', presets).forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.c === c)));
    help.textContent = c >= 128 ? '칸이 많으면 원본과 거의 비슷해 보여요. 도안·게임은 칸이 적을수록 쉬워요.' : '8~256칸. 칸이 적을수록 더 픽셀다워져요.';
  };
  range.addEventListener('input', () => setCols(colsFromV(+range.value)));
  presets.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) setCols(+b.dataset.c); });
  colsUIs.push(update);
  update();
}
function setCols(c) {
  S.conv.cols = clamp(c, 8, 256);
  colsUIs.forEach((u) => u());
  scheduleConvert();
}
makeColsField($('#cols-field-1'), 'c1');
makeColsField($('#cols-field-2'), 'c2');

// ================= ① 올리기·자르기 =================
const fileInput = $('#file');
const drop = $('#drop');
function show1(which) {
  ['empty', 'loading', 'error', 'crop'].forEach((k) => { $('#s1-' + k).hidden = k !== which; });
  $('#s1-actions').hidden = which !== 'crop';
}
drop.addEventListener('click', () => fileInput.click());
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  const files = [...(e.dataTransfer?.files || [])];
  if (files.length > 1) toast('한 번에 한 장만 쓸 수 있어요. 첫 번째 파일을 열게요.', 'warn');
  if (files[0]) openFile(files[0]);
});
// 화면 어디에 놓아도 받기 (① 단계일 때)
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  if (S.step === 1 && e.target !== drop && !drop.contains(e.target) && e.dataTransfer?.files?.[0]) openFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => { if (fileInput.files[0]) openFile(fileInput.files[0]); fileInput.value = ''; });
$('#retry-btn').addEventListener('click', () => { show1('empty'); fileInput.click(); });
$('#change-file').addEventListener('click', () => fileInput.click());
$('#sample-btn').addEventListener('click', () => setSource({ ...sampleImage(), name: '샘플' }));

async function openFile(file) {
  show1('loading');
  $('#loading-msg').textContent = `「${file.name}」을(를) 읽는 중이에요…`;
  await nextFrame();
  try {
    const r = await loadImageFile(file);
    setSource({ ...r, name: file.name });
    if (r.scaled) toast(`큰 사진(${r.origW}×${r.origH})이라 처리하기 좋은 크기로 줄였어요.`, 'ok');
  } catch (err) {
    $('#err-msg').textContent = err instanceof LoadError ? err.message : '알 수 없는 문제로 열지 못했어요. 다른 파일로 다시 시도해 주세요.';
    show1('error');
    $('#retry-btn').focus();
  }
}
function setSource(src) {
  S.src = src;
  S.crop = { ...S.crop, rot: 0, cx: 0.5, cy: 0.5, zoom: 1 };
  S.rotated = src.canvas;
  show1('crop');
  refreshNav();
  drawCrop();
  scheduleConvert();
  $('#crop-cv').focus();
}

// 자르기 캔버스
const cropCv = $('#crop-cv');
let cropView = null; // { k, rect }
function drawCrop() {
  if (!S.rotated) return;
  const R = S.rotated;
  const wrapW = cropCv.parentElement.clientWidth - 16 || 600;
  const maxH = window.innerHeight * 0.62;
  const k = Math.min(wrapW / R.width, maxH / R.height, 1.5);
  const dpr = window.devicePixelRatio || 1;
  cropCv.width = Math.round(R.width * k * dpr);
  cropCv.height = Math.round(R.height * k * dpr);
  cropCv.style.width = Math.round(R.width * k) + 'px';
  cropCv.style.height = Math.round(R.height * k) + 'px';
  const c = cropCv.getContext('2d');
  const K = k * dpr;
  c.drawImage(R, 0, 0, cropCv.width, cropCv.height);
  const rc = cropRect(R.width, R.height, S.crop);
  c.fillStyle = 'rgba(29,36,51,.55)';
  c.beginPath();
  c.rect(0, 0, cropCv.width, cropCv.height);
  c.rect(rc.x * K, rc.y * K, rc.w * K, rc.h * K);
  c.fill('evenodd');
  c.strokeStyle = '#fff'; c.lineWidth = 3 * dpr;
  c.strokeRect(rc.x * K, rc.y * K, rc.w * K, rc.h * K);
  c.setLineDash([6 * dpr, 6 * dpr]); c.strokeStyle = '#1D2433'; c.lineWidth = 1.5 * dpr;
  c.strokeRect(rc.x * K, rc.y * K, rc.w * K, rc.h * K);
  c.setLineDash([]);
  cropView = { k, rc };
  $('#crop-info').textContent = `비율 ${S.crop.ratio} · 크기 ${Math.round(S.crop.zoom * 100)}% · ${S.crop.rot}° 돌림 · 원본 ${S.src.origW}×${S.src.origH}px`;
  $('#zoom').value = Math.round(S.crop.zoom * 100);
  $('#zoom-out').textContent = Math.round(S.crop.zoom * 100) + '%';
}
let dragStart = null;
cropCv.addEventListener('pointerdown', (e) => {
  if (!cropView) return;
  cropCv.setPointerCapture(e.pointerId);
  dragStart = { x: e.clientX, y: e.clientY, cx: S.crop.cx, cy: S.crop.cy };
});
cropCv.addEventListener('pointermove', (e) => {
  if (!dragStart || !cropCv.hasPointerCapture(e.pointerId)) return;
  const R = S.rotated;
  moveCrop(dragStart.cx + (e.clientX - dragStart.x) / cropView.k / R.width, dragStart.cy + (e.clientY - dragStart.y) / cropView.k / R.height);
});
cropCv.addEventListener('pointerup', () => { dragStart = null; });
cropCv.addEventListener('keydown', (e) => {
  const st = e.shiftKey ? 0.1 : 0.02;
  const d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
  if (d) { e.preventDefault(); moveCrop(S.crop.cx + d[0], S.crop.cy + d[1]); }
  if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoom(S.crop.zoom + 0.05); }
  if (e.key === '-') { e.preventDefault(); setZoom(S.crop.zoom - 0.05); }
});
function clampCenter() {
  const R = S.rotated;
  const rc = cropRect(R.width, R.height, { ...S.crop, cx: 0.5, cy: 0.5 });
  const hw = rc.w / 2 / R.width, hh = rc.h / 2 / R.height;
  S.crop.cx = clamp(S.crop.cx, hw, 1 - hw);
  S.crop.cy = clamp(S.crop.cy, hh, 1 - hh);
}
function moveCrop(cx, cy) { S.crop.cx = cx; S.crop.cy = cy; clampCenter(); drawCrop(); scheduleConvert(); }
function setZoom(z) { S.crop.zoom = clamp(z, 0.2, 1); clampCenter(); drawCrop(); scheduleConvert(); }
$('#zoom').addEventListener('input', (e) => setZoom(+e.target.value / 100));
segmented($('#ratio-seg'), S.crop.ratio, (v) => { S.crop.ratio = v; clampCenter(); drawCrop(); colsUIs.forEach((u) => u()); scheduleConvert(); });
$('#rotate-btn').addEventListener('click', () => {
  S.crop.rot = (S.crop.rot + 90) % 360;
  S.rotated = rotate(S.src.canvas, S.crop.rot);
  S.crop.cx = 0.5; S.crop.cy = 0.5;
  drawCrop(); scheduleConvert();
  toast(`${S.crop.rot}° 돌렸어요.`);
});
window.addEventListener('resize', () => { if (S.step === 1 && S.src) drawCrop(); });

// ================= ② 변환 =================
let convTimer = 0;
function scheduleConvert() {
  if (!S.src) return;
  clearTimeout(convTimer);
  convTimer = setTimeout(runConvert, 40);
}
let origPreview = null;
function runConvert() {
  const R = S.rotated;
  const rc = cropRect(R.width, R.height, S.crop);
  const rows = rowsFor(S.conv.cols, S.crop.ratio);
  try {
    S.result = convert(R, rc, rows, S.conv);
  } catch (err) {
    console.error(err);
    toast('변환하다 문제가 생겼어요. 설정을 조금 바꿔 다시 시도해 주세요.', 'err');
    return;
  }
  origPreview = cropPreview(R, rc, 1024);
  S.resultVer++;
  refreshNav();
  emit('result');
  if (S.step === 2) renderPreview();
}

const pvRes = $('#pv-res'), pvFx = $('#pv-fx'), pvOver = $('#pv-orig-over'), pvSide = $('#pv-orig-side');
function renderPreview() {
  const r = S.result;
  if (!r) return;
  const scale = Math.max(1, Math.floor(1024 / r.w));
  const cv = artToCanvas(r, 1);
  pvRes.width = r.w; pvRes.height = r.h;
  pvRes.getContext('2d').drawImage(cv, 0, 0);
  const ar = r.w / r.h;
  $('#pv').style.setProperty('--ar', ar);
  for (const c of [pvOver, pvSide]) {
    c.width = origPreview.width; c.height = origPreview.height;
    c.getContext('2d').drawImage(origPreview, 0, 0);
  }
  $('#pv-info').textContent = `${r.w} × ${r.h}칸 · ${r.pal.length}색`;
  pvRes.setAttribute('aria-label', `변환 결과: 가로 ${r.w}칸, 세로 ${r.h}칸, ${r.pal.length}색${anyOn(S.fx) ? ', 이펙트 켜짐' : ''}`);
  $('#png-size').textContent = `저장 크기: ${r.w * pngScale} × ${r.h * pngScale}px`;
  updateGifInfo();
  setupFxCanvas();
  void scale;
}

// 비교 보기
let cmpMode = load('pixel.ui.compare', 'result');
segmented($('#cmp-seg'), cmpMode, (v) => { cmpMode = v; save('pixel.ui.compare', v); applyCmp(); });
function applyCmp() {
  const pv = $('#pv');
  pv.className = 'pv mode-' + cmpMode;
  $('#res-cap').textContent = cmpMode === 'slider' ? '왼쪽 원본 · 오른쪽 결과 (손잡이를 끌어 보세요)' : '결과';
}
$('#cmp-range').addEventListener('input', (e) => {
  $('#pv-frame').style.setProperty('--cmp', e.target.value + '%');
  e.target.setAttribute('aria-valuetext', `원본 ${e.target.value}%, 결과 ${100 - e.target.value}%`);
});
applyCmp();

// 방식 / 색 / 밝기 등
const gradStore = new PaletteStore('pixel.palettes.main', DEFAULT_PALETTES);
const gradEditor = ColorListEditor({
  title: '그라데이션 색 (어두운 → 밝은)', min: 1, max: 10, colors: S.conv.grad, store: gradStore,
  note: '밝기에 따라 왼쪽 색부터 차례로 칠해요. 1색이면 종이 흰색이 자동으로 붙어요.',
  onChange: (c) => { S.conv.grad = c; scheduleConvert(); },
});
$('#grad-wrap').append(gradEditor.el);
const setMode = segmented($('#mode-seg'), S.conv.mode, (v) => { S.conv.mode = v; syncConvUI(); scheduleConvert(); });
const setDither = segmented($('#dither-seg'), S.conv.dither, (v) => { S.conv.dither = v; scheduleConvert(); });
function bindRange(id, key, fmt = (v) => v) {
  const el = $('#' + id), out = $('#' + id + '-out');
  const sync = () => { el.value = S.conv[key]; out.textContent = fmt(S.conv[key]); el.setAttribute('aria-valuetext', String(fmt(S.conv[key]))); };
  el.addEventListener('input', () => { S.conv[key] = +el.value; sync(); scheduleConvert(); });
  sync();
  return sync;
}
const syncs = [
  bindRange('ncol', 'colors', (v) => v + '색'),
  bindRange('bright', 'bright', (v) => (v > 0 ? '+' : '') + v),
  bindRange('contrast', 'contrast', (v) => (v > 0 ? '+' : '') + v),
];
function syncConvUI() {
  $('#grad-wrap').hidden = S.conv.mode !== 'gray';
  $('#ncol-wrap').hidden = S.conv.mode !== 'color';
  setMode(S.conv.mode); setDither(S.conv.dither);
  syncs.forEach((f) => f());
  colsUIs.forEach((u) => u());
}
$('#conv-reset').addEventListener('click', () => {
  S.conv = { ...DEFAULT_CONV, grad: DEFAULT_CONV.grad.slice() };
  gradEditor.setColors(S.conv.grad);
  syncConvUI(); scheduleConvert();
  toast('변환 설정을 처음으로 되돌렸어요.');
});
syncConvUI();

const s2tabs = tabs($('#s2-tabs'), (v) => save('pixel.ui.tab2', v));
s2tabs.select(load('pixel.ui.tab2', 'conv'));

function enter2() {
  if (!S.result) runConvert();
  renderPreview();
  applyCmp();
  startFx();
}

// ================= 이펙트 =================
const fxStores = {};
let fxSel = 'snow';
const fxTabsEl = $('#fx-tabs'), fxPanels = $('#fx-panels');
const fxSwitches = {};
FX.forEach((f) => {
  fxStores[f.key] = new PaletteStore('pixel.palettes.fx.' + f.key, FX_PALETTES[f.key]);
  const tab = h('button', { role: 'tab', id: 'fxt-' + f.key, 'aria-controls': 'fxp-' + f.key, 'data-v': f.key }, f.name, h('span', { class: 'tab-dot', 'aria-hidden': 'true' }));
  fxTabsEl.append(tab);
  const st = S.fx[f.key];
  const panel = h('div', { role: 'tabpanel', id: 'fxp-' + f.key, 'aria-labelledby': 'fxt-' + f.key, hidden: true });
  const sw = h('button', { type: 'button', role: 'switch', class: 'switch', 'aria-checked': String(st.on), 'aria-describedby': 'fxmax-' + f.key },
    h('span', { class: 'track', 'aria-hidden': 'true' }), h('span', {}, `${f.name} 켜기`));
  const maxMsg = h('p', { class: 'help', id: 'fxmax-' + f.key });
  fxSwitches[f.key] = { sw, maxMsg, tab };
  sw.addEventListener('click', () => {
    if (!st.on && onKeys(S.fx).length >= MAX_ON) return;
    st.on = !st.on; saveFx(); syncFxUI(); startFx();
    toast(`${f.name} 이펙트를 ${st.on ? '켰어요' : '껐어요'}.`);
  });
  panel.append(h('div', { class: 'switch-row' }, sw), maxMsg);

  const grid = h('div', { class: 'fx-grid' });
  const slider = (key, label, min, max, fmt = (v) => v) => {
    const id = `fx-${f.key}-${key}`;
    const out = h('output', { for: id }, fmt(st[key]));
    const inp = h('input', { type: 'range', id, min, max, step: '1', value: st[key], 'aria-valuetext': String(fmt(st[key])) });
    inp.addEventListener('input', () => { st[key] = +inp.value; out.textContent = fmt(st[key]); inp.setAttribute('aria-valuetext', String(fmt(st[key]))); saveFx(); });
    grid.append(h('div', { class: 'field' }, h('label', { class: 'lbl', for: id }, label, out), inp));
  };
  slider('amount', '양', 1, 10);
  slider('speed', '속도', 1, 10);
  slider('size', '크기', 1, 3);
  slider('wind', '바람', -5, 5, (v) => (v === 0 ? '없음' : v < 0 ? `왼쪽 ${-v}` : `오른쪽 ${v}`));
  slider('sway', '흔들림', 0, 10);
  panel.append(grid);
  const segField = (key, title, names) => {
    const hid = `fx-${f.key}-${key}-h`;
    const seg = h('div', { class: 'seg', role: 'group', 'aria-labelledby': hid }, Object.entries(names).map(([v, n]) => h('button', { type: 'button', 'data-v': v }, n)));
    panel.append(h('div', { class: 'field' }, h('h4', { id: hid }, title), seg));
    segmented(seg, st[key], (v) => { st[key] = v; saveFx(); });
  };
  segField('xr', '가로 위치', XR_NAMES);
  if (usesY(f.key)) segField('yr', '세로 위치', YR_NAMES);
  const ed = ColorListEditor({
    title: `${f.name} 색`, min: 1, max: 8, colors: st.colors, store: fxStores[f.key],
    note: '입자마다 이 목록에서 한 색을 골라 써요.',
    onChange: (c) => { st.colors = c; saveFx(); },
  });
  panel.append(ed.el);
  fxPanels.append(panel);
});
tabs(fxTabsEl, (v) => { fxSel = v; save('pixel.ui.fxtab', v); }).select(load('pixel.ui.fxtab', 'snow'));

function syncFxUI() {
  const keys = onKeys(S.fx);
  const full = keys.length >= MAX_ON;
  FX.forEach((f) => {
    const { sw, maxMsg, tab } = fxSwitches[f.key];
    const onNow = S.fx[f.key].on;
    sw.setAttribute('aria-checked', String(onNow));
    sw.disabled = !onNow && full;
    maxMsg.textContent = !onNow && full ? `이펙트는 동시에 최대 ${MAX_ON}개까지 켤 수 있어요. 다른 이펙트를 먼저 꺼 주세요.` : '';
    tab.querySelector('.tab-dot').textContent = onNow ? '●' : '';
    tab.setAttribute('aria-label', `${f.name}${onNow ? ' (켜짐)' : ''}`);
  });
  $('#fx-on-list').textContent = keys.length ? `켜진 이펙트: ${keys.map((k) => FX_BY[k].name).join(', ')} (${keys.length}/${MAX_ON})` : `켜진 이펙트가 없어요 (최대 ${MAX_ON}개)`;
  const has = keys.length > 0;
  $('#fx-save-body').hidden = !has;
  $('#fx-save-why').textContent = has ? '움직이는 이펙트를 포함해서 저장해요.' : '이펙트를 하나 이상 켜면 이펙트와 함께 저장할 수 있어요. 「이펙트」 탭에서 켜 주세요.';
  const note = $('#fx-note');
  if (reducedMotion()) { note.hidden = false; note.textContent = '기기에서 「움직임 줄이기」를 켜 두어서 이펙트를 꺼 둔 채로 시작했어요. 「이펙트」 탭에서 켤 수 있어요.'; }
}
syncFxUI();

// 미리보기 애니메이션
let fxRaf = 0, fxT0 = 0;
function setupFxCanvas() {
  if (!S.result) return;
  const { u, W, H } = fxGrid(S.result.w, S.result.h);
  // 효과 격자는 결과 칸의 u배. 넘치는 부분은 잘린다
  pvFx.width = W; pvFx.height = H;
  pvFx.style.width = (W * u / S.result.w) * 100 + '%';
  pvFx.style.height = (H * u / S.result.h) * 100 + '%';
}
function fxFrame(now) {
  fxRaf = requestAnimationFrame(fxFrame);
  if (!S.result) return;
  const t = Math.floor(((now - fxT0) / 1000) * FPS) / FPS; // 뚝뚝 (steps)
  if (t === fxFrame.last) return;
  fxFrame.last = t;
  const c = pvFx.getContext('2d');
  c.clearRect(0, 0, pvFx.width, pvFx.height);
  drawFx(c, S.fx, pvFx.width, pvFx.height, t, 1);
}
function startFx() {
  cancelAnimationFrame(fxRaf);
  if (S.step !== 2 || !anyOn(S.fx)) { pvFx.getContext('2d').clearRect(0, 0, pvFx.width, pvFx.height); return; }
  fxT0 = performance.now();
  fxFrame.last = -1;
  fxRaf = requestAnimationFrame(fxFrame);
}
function stopFx() { cancelAnimationFrame(fxRaf); }
document.addEventListener('visibilitychange', () => { if (document.hidden) stopFx(); else if (S.step === 2) startFx(); });

// ================= 저장 =================
let pngScale = +load('pixel.ui.pngScale', 8);
segmented($('#png-scale'), pngScale, (v) => { pngScale = +v; save('pixel.ui.pngScale', pngScale); renderPreview(); });
const baseName = () => safeName(S.src?.name, 'pixel');
$('#save-png').addEventListener('click', async (e) => {
  if (!S.result) return;
  await busy(e.currentTarget, async () => {
    const cv = artToCanvas(S.result, pngScale);
    const name = `${baseName()}_${S.result.w}x${S.result.h}_x${pngScale}.png`;
    download(await canvasBlob(cv), name);
    toast(`PNG를 저장했어요 · ${name} (${cv.width}×${cv.height}px)`);
  });
});

let gifLen = +load('pixel.ui.gifLen', 3), gifW = +load('pixel.ui.gifW', 512);
segmented($('#gif-len'), gifLen, (v) => { gifLen = +v; save('pixel.ui.gifLen', gifLen); });
segmented($('#gif-size'), gifW, (v) => { gifW = +v; save('pixel.ui.gifW', gifW); updateGifInfo(); });
function gifScale() {
  const { m } = fxGrid(S.result.w, S.result.h); // 효과 픽셀이 정수 픽셀이 되도록 m의 배수
  return Math.max(m, Math.round(gifW / S.result.w / m) * m);
}
function updateGifInfo() {
  if (!S.result) return;
  const k = gifScale();
  $('#gif-size-info').textContent = `GIF 크기: ${S.result.w * k} × ${S.result.h * k}px`;
}
/** 이펙트 장면 한 장을 그린다 (k: 칸 하나의 픽셀 크기) */
function fxScene(base, k, t, loop) {
  const r = S.result;
  const cv = makeCanvas(r.w * k, r.h * k);
  const c = cv.getContext('2d');
  c.imageSmoothingEnabled = false;
  c.drawImage(base, 0, 0, cv.width, cv.height);
  const { u, W, H } = fxGrid(r.w, r.h);
  drawFx(c, S.fx, W, H, t, u * k, loop);
  return cv;
}
$('#save-fx-png').addEventListener('click', async (e) => {
  await busy(e.currentTarget, async () => {
    const k = gifScale();
    const t = fxFrame.last > 0 ? fxFrame.last : 1;
    const cv = fxScene(artToCanvas(S.result, 1), k, t);
    const name = `${baseName()}_이펙트.png`;
    download(await canvasBlob(cv), name);
    toast(`지금 장면을 PNG로 저장했어요 · ${name} (${cv.width}×${cv.height}px)`);
  });
});
$('#save-fx-gif').addEventListener('click', async (e) => {
  if (!anyOn(S.fx)) return;
  const prog = $('#gif-prog');
  await busy(e.currentTarget, async () => {
    prog.hidden = false; prog.value = 0;
    try {
      const k = gifScale();
      const base = artToCanvas(S.result, 1);
      const n = gifLen * FPS;
      const frames = [];
      const mapper = new PaletteMapper();
      for (let i = 0; i < n; i++) {
        const cv = fxScene(base, k, i / FPS, gifLen);
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        mapper.scan(d);
        frames.push(d);
        prog.value = (i / n) * 0.4;
        if (i % 4 === 0) await nextFrame();
      }
      const pal = mapper.seal();
      const w = S.result.w * k, hh = S.result.h * k;
      const gw = new GifWriter(w, hh, pal);
      const idx = new Uint8Array(w * hh);
      for (let i = 0; i < n; i++) {
        mapper.index(frames[i], idx);
        gw.addFrame(idx, { delay: Math.round(100 / FPS) });
        prog.value = 0.4 + (i / n) * 0.6;
        await nextFrame();
      }
      const blob = gw.finish();
      const name = `${baseName()}_이펙트_${gifLen}초.gif`;
      download(blob, name);
      toast(`움직이는 GIF를 저장했어요 · ${name} (${gifLen}초 · ${w}×${hh}px)`);
    } catch (err) {
      console.error(err);
      toast('GIF를 만들지 못했어요. 크기를 「작게」로 바꿔 다시 시도해 주세요.', 'err');
    } finally { prog.hidden = true; }
  });
});

// ================= 시작 =================
Editor.init({ go });
Pattern.init({ go, baseName });
Game.init({ go, baseName });
show1('empty');
go(1, { noFocus: true });
void RATIOS;
