// 픽셀 변환기 — 화면 흐름 / ① 올리기·자르기 / ② 변환·이펙트·저장 (목업 Main/Flow 구조)
import { $, $$, h, clamp, toast, segmented, download, canvasBlob, safeName, busy, nextFrame, makeCanvas, reducedMotion, load, save } from './util.js';
import { S, on, emit, saveFx, DEFAULT_CONV, ensureArt, saveCustomDefs } from './state.js';
import { loadImageFile, sampleImage, rotate, cropRect, rowsFor, cropPreview, convert, artToCanvas, cloneArt, LoadError } from './engine.js';
import { ColorListEditor, PaletteStore, DEFAULT_PALETTES, FX_PALETTES } from './colorui.js';
import { FX, FX_BY, MAX_ON, XR_NAMES, YR_NAMES, usesY, drawFx, fxGrid, anyOn, onKeys, SHAPES, MAX_CUSTOM, MOTIONS, registerCustom, unregisterCustom, defaultSettings } from './effects.js';
import { FxMaker } from './fxmaker.js';
import { GifWriter, PaletteMapper } from './gif.js';
import * as Editor from './editor.js';
import * as Pattern from './pattern.js';
import * as Game from './game.js';

// 이펙트 움직임 속도(초당 프레임) — 미리보기와 GIF가 같은 값을 쓴다
let gifFps = +load('pixel.ui.gifFps', 15);
if (![10, 15, 20].includes(gifFps)) gifFps = 15;

const HEAD_NOTES = {
  1: '1단계 · 자를 부분과 칸 수를 정해요',
  2: '이미지는 올라가지 않고, 이 기기 안에서만 변환돼요.',
  3: '3단계 · 칸 하나하나 손으로 고쳐요',
  4: '4단계 · 번호 도안으로 만들어요',
  5: '5단계 · 변환한 그림으로 게임을 해요',
};

// ================= 단계 이동 =================
const stepBtns = $$('.steps button');
function canGo(n) {
  if (n === 1) return true;
  if (n === 2) return !!S.src;
  if (n === 5 && Game.hasGame()) return true;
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
  $('#head-note').textContent = S.step === 1 && !S.src ? HEAD_NOTES[2] : HEAD_NOTES[S.step];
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
  if (n === 1 && S.src) drawCrop();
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

// ================= 가로 칸 수 (①, ② 공용) =================
const PRESETS = [16, 32, 48, 64, 128, 256];
const colsFromV = (v) => Math.round(8 * Math.pow(32, v / 100));
const vFromCols = (c) => clamp((100 * Math.log(c / 8)) / Math.log(32), 0, 100);
const colsUIs = [];
function makeColsField(container, idp) {
  const num = h('input', { type: 'number', id: idp + 'n', min: '8', max: '256', step: '1', class: 'num-in' });
  const dec = h('button', { type: 'button', class: 'btn icon-btn', 'aria-label': '1칸 줄이기' }, '−');
  const inc = h('button', { type: 'button', class: 'btn icon-btn', 'aria-label': '1칸 늘리기' }, '+');
  const range = h('input', { type: 'range', min: '0', max: '100', step: '0.5', 'aria-label': '가로 칸 수 슬라이더' });
  const presets = h('div', { class: 'opts-3', role: 'group', 'aria-labelledby': idp + 'p', style: { gap: '8px' } },
    PRESETS.map((p) => h('button', { type: 'button', class: 'btn', 'data-c': p, 'aria-pressed': 'false' }, String(p))));
  const info = h('p', { class: 'help ink' });
  const capNote = h('p', { class: 'help' });
  container.append(
    h('div', { class: 'res-head' }, h('label', { for: idp + 'n', class: 'lbl' }, '가로 칸 수'), h('div', { class: 'stepper' }, dec, num, inc)),
    h('div', {}, range, h('div', { class: 'range-ends', 'aria-hidden': 'true' }, h('span', {}, '굵은 도트 · 8'), h('span', {}, '아주 섬세하게 · 256'))),
    h('div', {}, h('div', { class: 'small-lbl', id: idp + 'p', style: { margin: '4px 0 8px' } }, '빠른 선택 (가로 칸 수)'), presets),
    info,
    h('p', { class: 'help' }, '숫자를 직접 입력하거나 ± 버튼으로 1칸씩 바꿀 수 있어요. 슬라이더는 작은 값에서 더 촘촘하게 움직여요.'),
    capNote);
  const update = () => {
    const c = S.conv.cols;
    range.value = vFromCols(c);
    range.setAttribute('aria-valuetext', `가로 ${c}칸`);
    num.value = c;
    dec.disabled = c <= 8; inc.disabled = c >= 256;
    const rows = rowsFor(c, S.crop.ratio);
    let cellPx = '';
    if (S.src && S.rotated) { const rc = cropRect(S.rotated.width, S.rotated.height, S.crop); cellPx = ` · 1칸 = 원본 약 ${Math.max(1, Math.round((rc.w / S.src.canvas.width) * S.src.origW / c))}px`; }
    info.textContent = `세로 ${rows}칸 · 총 ${(c * rows).toLocaleString('ko-KR')}칸${cellPx}`;
    $$('button', presets).forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.c === c)));
    capNote.textContent = c >= 128 ? '칸이 많으면 원본과 거의 비슷해 보여요. 도안·게임은 칸이 적을수록 쉬워요.' : '';
  };
  range.addEventListener('input', () => setCols(colsFromV(+range.value)));
  num.addEventListener('change', () => setCols(Math.round(+num.value || S.conv.cols)));
  dec.addEventListener('click', () => setCols(S.conv.cols - 1));
  inc.addEventListener('click', () => setCols(S.conv.cols + 1));
  presets.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) setCols(+b.dataset.c); });
  colsUIs.push(update);
  update();
}
function setCols(c) {
  S.conv.cols = clamp(c, 8, 256);
  colsUIs.forEach((u) => u());
  if (S.step === 1 && S.src) drawCrop();
  scheduleConvert();
}
makeColsField($('#cols-field-1'), 'c1');
makeColsField($('#cols-field-2'), 'c2');

// ================= ① 올리기·자르기 =================
const fileInput = $('#file');
const drop = $('#drop');
function show1(which) {
  $('#s1-state').hidden = which === 'crop';
  $('#s1-crop').hidden = which !== 'crop';
  ['empty', 'loading', 'error'].forEach((k) => { $('#s1-' + k).hidden = k !== which; });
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
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  if (S.step === 1 && !drop.contains(e.target) && e.dataTransfer?.files?.[0]) openFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => { if (fileInput.files[0]) openFile(fileInput.files[0]); fileInput.value = ''; });
$('#retry-btn').addEventListener('click', () => { show1('empty'); fileInput.click(); });
$('#change-file').addEventListener('click', () => fileInput.click());
$('#m-change').addEventListener('click', () => fileInput.click());
$('#sample-btn').addEventListener('click', () => setSource({ ...sampleImage(), name: '샘플.png' }));

async function openFile(file) {
  if (S.step !== 1) go(1, { noFocus: true });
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
  $('#file-meta').textContent = `${src.name} · ${src.origW}×${src.origH}`;
  refreshNav();
  drawCrop();
  scheduleConvert();
  $('#crop-cv').focus();
}

const cropCv = $('#crop-cv');
let cropView = null;
function drawCrop() {
  if (!S.rotated || $('#s1-crop').hidden) return;
  const R = S.rotated;
  const wrapW = cropCv.parentElement.clientWidth - 16 || 600;
  const maxH = Math.max(240, window.innerHeight * 0.62);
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
  const x = rc.x * K, y = rc.y * K, w = rc.w * K, hh = rc.h * K;
  c.fillStyle = 'rgba(0,0,0,0.55)';
  c.beginPath(); c.rect(0, 0, cropCv.width, cropCv.height); c.rect(x, y, w, hh); c.fill('evenodd');
  c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = dpr; c.beginPath();
  for (const f of [1 / 3, 2 / 3]) { c.moveTo(x + w * f, y); c.lineTo(x + w * f, y + hh); c.moveTo(x, y + hh * f); c.lineTo(x + w, y + hh * f); }
  c.stroke();
  c.strokeStyle = '#FFFFFF'; c.lineWidth = 2 * dpr; c.strokeRect(x, y, w, hh);
  cropView = { k };
  const rows = rowsFor(S.conv.cols, S.crop.ratio);
  $('#crop-info').textContent = `사각형을 끌어서(또는 눌러서 방향키로) 옮겨요. 비율 ${S.crop.ratio} · 크기 ${Math.round(S.crop.zoom * 100)}% · ${S.crop.rot}° 돌림 → 가로 ${S.conv.cols} × 세로 ${rows}칸`;
  $('#zoom').value = Math.round(S.crop.zoom * 100);
  $('#zoom-out').textContent = Math.round(S.crop.zoom * 100) + '%';
  colsUIs.forEach((u) => u());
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
segmented($('#ratio-seg'), S.crop.ratio, (v) => { S.crop.ratio = v; clampCenter(); drawCrop(); scheduleConvert(); });
const rotBy = (d) => {
  S.crop.rot = (S.crop.rot + d + 360) % 360;
  S.rotated = rotate(S.src.canvas, S.crop.rot);
  S.crop.cx = 0.5; S.crop.cy = 0.5;
  drawCrop(); scheduleConvert();
  toast(`${d < 0 ? '왼쪽' : '오른쪽'}으로 돌렸어요 (${S.crop.rot}°).`);
};
$('#rot-l').addEventListener('click', () => rotBy(-90));
$('#rot-r').addEventListener('click', () => rotBy(90));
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
  pvRes.width = r.w; pvRes.height = r.h;
  pvRes.getContext('2d').drawImage(artToCanvas(r, 1), 0, 0);
  $('#pv').style.setProperty('--ar', r.w / r.h);
  for (const c of [pvOver, pvSide]) {
    c.width = origPreview.width; c.height = origPreview.height;
    c.getContext('2d').drawImage(origPreview, 0, 0);
  }
  $('#pv-info').textContent = `${r.w} × ${r.h}칸 · ${r.pal.length}색`;
  $('#orig-meta').textContent = `${S.src.name} · ${S.src.origW}×${S.src.origH}`;
  pvRes.setAttribute('aria-label', `픽셀로 변환한 결과 미리보기: 가로 ${r.w}칸, 세로 ${r.h}칸, ${r.pal.length}색${anyOn(S.fx) ? ', 이펙트 켜짐' : ''}`);
  setupFxCanvas();
  updateSaveUI();
}

// 보기 방식
let cmpMode = load('pixel.ui.compare', 'side');
if (!['side', 'slider'].includes(cmpMode)) cmpMode = 'side';
let showOrigM = false;
const setCmpD = segmented($('#cmp-seg'), cmpMode, (v) => { cmpMode = v; showOrigM = false; save('pixel.ui.compare', v); applyCmp(); });
// 모바일: 결과 / 원본 / 비교 슬라이더 (가운데 손잡이를 끌어 비교)
const setCmpM = segmented($('#m-view-seg'), 'result', (v) => {
  if (v === 'slider') { cmpMode = 'slider'; showOrigM = false; }
  else { cmpMode = 'side'; showOrigM = v === 'orig'; }
  save('pixel.ui.compare', cmpMode); applyCmp();
});
function applyCmp() {
  $('#pv').className = 'pv mode-' + cmpMode + (showOrigM ? ' show-orig' : '');
  $('#res-title').textContent = cmpMode === 'slider' ? '원본 ↔ 픽셀 결과' : '픽셀 결과';
  setCmpD(cmpMode);
  setCmpM(cmpMode === 'slider' ? 'slider' : showOrigM ? 'orig' : 'result');
}
// 모바일 저장 바: 접기/펼치기 (기본 접힘)
const foldBtn = $('#m-save-fold');
function setFold(openNow) {
  foldBtn.setAttribute('aria-expanded', String(openNow));
  $('#m-save-body').hidden = !openNow;
  $('#m-save-fold-lbl').textContent = openNow ? '저장 메뉴 접기' : '저장 메뉴 펼치기';
  save('pixel.ui.mSaveOpen', openNow);
}
foldBtn.addEventListener('click', () => setFold(foldBtn.getAttribute('aria-expanded') !== 'true'));
setFold(load('pixel.ui.mSaveOpen', false));
$('#cmp-range').addEventListener('input', (e) => {
  const v = e.target.value;
  e.target.closest('.pv-outer').style.setProperty('--cmp', v + '%');
  $('#cmp-help').textContent = `가운데 동그라미를 좌우로 끌어 비교해요 · ${v}%`;
});
applyCmp();

// 설정 탭 (데스크톱 / 모바일 탭 줄 공용, 패널 하나)
const tabBtns = [...$$('#s2-tabs [role=tab]'), ...$$('#s2-mtabs [role=tab]')];
let curTab = load('pixel.ui.tab2', 'size');
if (!['size', 'color', 'fx'].includes(curTab)) curTab = 'size';
function selectTab(v, focusEl) {
  curTab = v; save('pixel.ui.tab2', v);
  tabBtns.forEach((t) => { const onT = t.dataset.v === v; t.setAttribute('aria-selected', String(onT)); t.tabIndex = onT ? 0 : -1; });
  ['size', 'color', 'fx'].forEach((k) => { $('#p-' + k).hidden = k !== v; });
  $('#settings-panel').setAttribute('aria-labelledby', 'tab-' + v);
  if (focusEl) focusEl.focus();
}
for (const list of [$('#s2-tabs'), $('#s2-mtabs')]) {
  const ts = $$('[role=tab]', list);
  ts.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t.dataset.v));
    t.addEventListener('keydown', (e) => {
      let j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % ts.length;
      if (e.key === 'ArrowLeft') j = (i - 1 + ts.length) % ts.length;
      if (j != null) { e.preventDefault(); selectTab(ts[j].dataset.v, ts[j]); }
    });
  });
}
selectTab(curTab);

// 색상
const gradStore = new PaletteStore('pixel.palettes.main', DEFAULT_PALETTES);
const gradEditor = ColorListEditor({
  title: '색상 팔레트', itemWord: '색상', min: 1, max: 10, colors: S.conv.grad, store: gradStore, storeTitle: '추천 팔레트',
  tone: true, autoSort: 'pixel.ui.autosort',
  countHelp: (n) => (n === 1 ? '1색이면 종이 흰색이 자동으로 붙어서 2톤이 돼요.' : `${n}색으로 어두운 곳부터 밝은 곳까지 차례로 칠해요. 1~10개까지 고를 수 있어요.`),
  onChange: (c) => { S.conv.grad = c; scheduleConvert(); },
});
$('#grad-wrap').append(gradEditor.el);
const setMode = segmented($('#mode-seg'), S.conv.mode, (v) => { S.conv.mode = v; syncConvUI(); scheduleConvert(); });
const setDither = segmented($('#dither-seg'), S.conv.dither, (v) => { S.conv.dither = v; scheduleConvert(); });
const setNcol = segmented($('#ncol-seg'), S.conv.colors, (v) => { S.conv.colors = +v; scheduleConvert(); });
function bindRange(id, key, fmtFn = (v) => v) {
  const el = $('#' + id), out = $('#' + id + '-out');
  const sync = () => { el.value = S.conv[key]; out.textContent = fmtFn(S.conv[key]); el.setAttribute('aria-valuetext', String(fmtFn(S.conv[key]))); };
  el.addEventListener('input', () => { S.conv[key] = +el.value; sync(); scheduleConvert(); });
  sync();
  return sync;
}
const sign = (v) => (v > 0 ? '+' + v : String(v));
const syncs = [bindRange('bright', 'bright', sign), bindRange('contrast', 'contrast', sign)];
function syncConvUI() {
  const gray = S.conv.mode === 'gray';
  $('#grad-wrap').hidden = !gray;
  $('#ncol-wrap').hidden = gray;
  $('#mode-help').textContent = gray ? '밝기에 따라 고른 색을 어두운 곳부터 차례로 칠해요 (그라데이션 맵).' : '원본 색을 고른 개수만큼 줄여서 표현해요.';
  setMode(S.conv.mode); setDither(S.conv.dither); setNcol(S.conv.colors);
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

function enter2() {
  if (!S.result) runConvert();
  renderPreview();
  applyCmp();
  startFx();
}

// ================= 이펙트 =================
const fxTabsEl = $('#fx-tabs'), fxPanels = $('#fx-panels');
const fxUI = {};
let fxSel = load('pixel.ui.fxtab', 'snow');
if (!FX_BY[fxSel]) fxSel = 'snow';

function fxIcon(f) {
  const shape = SHAPES[f.shapes[0]];
  const px = Math.max(3, Math.floor(20 / Math.max(shape.w, shape.h)));
  const cv = makeCanvas(shape.w * px, shape.h * px);
  const c = cv.getContext('2d');
  c.fillStyle = f.colors[0];
  for (const [x, y] of shape.cells) c.fillRect(x * px, y * px, px, px);
  return cv;
}

function buildFx(f) {
  const st = S.fx[f.key];
  const dot = h('span', { class: 'fx-on-dot', 'aria-hidden': 'true' }, '켜짐');
  const tab = h('button', { type: 'button', role: 'tab', class: 'fx-tab', id: 'fxt-' + f.key, 'aria-controls': 'fxp-' + f.key, 'data-v': f.key },
    h('span', { class: 'fx-ico', 'aria-hidden': 'true' }, fxIcon(f)), f.name, dot);
  fxTabsEl.append(tab);

  const panel = h('div', { role: 'tabpanel', id: 'fxp-' + f.key, 'aria-labelledby': 'fxt-' + f.key, tabindex: '0', hidden: true });
  const swTxt = h('span', { class: 'sw-txt', 'aria-hidden': 'true' });
  const sw = h('button', { type: 'button', role: 'switch', class: 'switch', 'aria-checked': String(st.on), 'aria-labelledby': 'fxn-' + f.key, 'aria-describedby': 'fxc-' + f.key });
  const countHelp = h('p', { class: 'help', id: 'fxc-' + f.key });
  const offNote = h('p', { class: 'note-box' }, '꺼져 있어서 미리보기에는 안 보여요. 아래 설정은 미리 바꿔 둘 수 있어요.');
  sw.addEventListener('click', () => {
    if (!st.on && onKeys(S.fx).length >= MAX_ON) return;
    st.on = !st.on; saveFx(); syncFxUI(); startFx(); updateSaveUI();
    toast(`${f.name} 효과를 ${st.on ? '켰어요' : '껐어요'}.`);
  });
  const headSec = h('section', { class: 'sec' },
    h('div', { class: 'fx-head' }, h('div', { class: 'fx-name', id: 'fxn-' + f.key }, `${f.name} 효과`), h('div', { class: 'sw-wrap' }, swTxt, sw)),
    countHelp, offNote);
  if (f.custom) {
    const editB = h('button', { type: 'button', class: 'btn' }, '✎ 모양 고치기');
    const delB = h('button', { type: 'button', class: 'btn btn-danger' }, '✕ 이 이펙트 지우기');
    editB.addEventListener('click', () => maker.open(FX_BY[f.key]));
    delB.addEventListener('click', () => removeCustom(f.key));
    headSec.append(h('p', { class: 'help' }, `내가 만든 이펙트 · 움직임: ${MOTIONS[f.motion]}${f.flip ? ' · 팔랑거림' : ''}${f.mix ? ' · 크기 섞기' : ''}`), h('div', { class: 'opts' }, editB, delB));
  }
  panel.append(headSec);

  const detail = h('section', { class: 'sec' }, h('div', { class: 'sec-title' }, `${f.name} 상세 설정`));
  const slider = (key, label, min, max, fmtFn = (v) => String(v)) => {
    const id = `fx-${f.key}-${key}`;
    const out = h('output', { for: id, class: 'out' }, fmtFn(st[key]));
    const inp = h('input', { type: 'range', id, min, max, step: '1', value: st[key], 'aria-valuetext': fmtFn(st[key]) });
    inp.addEventListener('input', () => { st[key] = +inp.value; out.textContent = fmtFn(st[key]); inp.setAttribute('aria-valuetext', fmtFn(st[key])); saveFx(); updateSaveUI(); });
    detail.append(h('div', {}, h('div', { class: 'lbl-row' }, h('label', { class: 'lbl', for: id }, label), out), inp));
  };
  slider('amount', '양', 1, 10);
  slider('speed', '속도', 1, 10);
  slider('size', '입자 크기', 1, 3, (v) => v + '배');
  slider('wind', '바람 방향', -5, 5, (v) => (v === 0 ? '없음' : v < 0 ? `← 왼쪽 ${-v}` : `오른쪽 ${v} →`));
  if (f.motion !== 'blink' || f.drift) slider('sway', '좌우 흔들림', 0, 10);
  const area = (key, title, names) => {
    const hid = `fx-${f.key}-${key}-h`;
    const seg = h('div', { class: 'opts-2', role: 'group', 'aria-labelledby': hid, style: { gap: '8px' } }, Object.entries(names).map(([v, n]) => h('button', { type: 'button', class: 'btn', 'data-v': v }, n)));
    detail.append(h('div', {}, h('div', { class: 'sec-title', id: hid, style: { marginBottom: '8px' } }, title), seg));
    segmented(seg, st[key], (v) => { st[key] = v; saveFx(); });
  };
  area('xr', '나타나는 가로 구역', XR_NAMES);
  if (usesY(f.key)) area('yr', '나타나는 세로 구역', YR_NAMES);
  detail.append(h('p', { class: 'help' }, usesY(f.key) ? '고른 구역 안에서 한쪽에 몰리지 않게 고르게 퍼져서 나타나요.' : '고른 가로 구역 안에서 한쪽에 몰리지 않게 고르게 퍼져요.'));
  panel.append(detail);

  const ed = ColorListEditor({
    title: '입자 색 (랜덤으로 섞여요)', itemWord: '입자 색', min: 1, max: 8, colors: st.colors,
    store: new PaletteStore('pixel.palettes.fx.' + f.key, FX_PALETTES[f.key] || [{ name: '처음 색', colors: f.colors.slice() }]), storeTitle: '추천 색 · 내 색 모음',
    saveLabel: '지금 색을 이 효과의 색 모음에 저장',
    countHelp: (n) => `입자마다 이 ${n}색 중 하나가 무작위로 쓰여요. 1~8개까지 고를 수 있어요.`,
    onChange: (c) => { st.colors = c; saveFx(); },
  });
  panel.append(ed.el);
  fxPanels.append(panel);
  fxUI[f.key] = { tab, panel, sw, swTxt, countHelp, offNote, dot };
  tab.addEventListener('click', () => selectFx(f.key));
  tab.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
    if (!d) return;
    e.preventDefault();
    const i = FX.findIndex((x) => x.key === f.key);
    selectFx(FX[(i + d + FX.length) % FX.length].key, true);
  });
}
FX.forEach(buildFx);

// ---------- 내 이펙트 ----------
const addFxBtn = h('button', { type: 'button', class: 'btn btn-block', id: 'fx-add', style: { marginTop: '4px' } }, '＋ 내 이펙트 만들기 (도트 찍기)');
const addFxHelp = h('p', { class: 'help' });
const maker = FxMaker({ onSave: saveCustom, onCancel: () => addFxBtn.focus() });
fxTabsEl.after(addFxBtn, addFxHelp);
fxTabsEl.parentElement.after(maker.el);
addFxBtn.addEventListener('click', () => maker.open(null));
function syncAddBtn() {
  const n = FX.filter((f) => f.custom).length;
  addFxBtn.disabled = n >= MAX_CUSTOM;
  addFxHelp.textContent = n >= MAX_CUSTOM ? `내 이펙트는 ${MAX_CUSTOM}개까지 만들 수 있어요. 하나를 지우면 새로 만들 수 있어요.` : `직접 찍은 도트 모양으로 이펙트를 만들어요 (${n}/${MAX_CUSTOM}개).`;
}
function dropFxUI(key) {
  const u = fxUI[key]; if (!u) return;
  u.tab.remove(); u.panel.remove(); delete fxUI[key];
}
function saveCustom(def, editingKey) {
  const prevF = editingKey ? FX_BY[editingKey] : null;
  def.colors = prevF ? prevF.colors : ['#FFE08A', '#FFFFFF', '#9FB0FF'];
  const f = registerCustom(def);
  if (!S.fx[f.key]) {
    S.fx[f.key] = { ...defaultSettings(f.key), on: onKeys(S.fx).length < MAX_ON };
  }
  dropFxUI(f.key);
  buildFx(f);
  saveFx(); saveCustomDefs();
  selectFx(f.key, true);
  syncFxUI(); syncAddBtn(); startFx(); updateSaveUI();
  toast(editingKey ? `「${f.name}」 모양을 고쳤어요.` : `「${f.name}」 이펙트를 만들었어요.${S.fx[f.key].on ? ' 바로 켜 두었어요.' : ' 켜진 이펙트가 3개라 꺼 둔 채로 추가했어요.'}`);
}
function removeCustom(key) {
  const name = FX_BY[key].name;
  unregisterCustom(key);
  delete S.fx[key];
  dropFxUI(key);
  try { localStorage.removeItem('pixel.palettes.fx.' + key); localStorage.removeItem('pixel.palettes.fx.' + key + '.n'); } catch {}
  saveFx(); saveCustomDefs();
  selectFx('snow', true);
  syncFxUI(); syncAddBtn(); startFx(); updateSaveUI();
  toast(`「${name}」 이펙트를 지웠어요.`);
}
syncAddBtn();

function selectFx(k, focus) {
  fxSel = k; save('pixel.ui.fxtab', k);
  FX.forEach((f) => {
    const u = fxUI[f.key], onT = f.key === k;
    u.tab.setAttribute('aria-selected', String(onT)); u.tab.tabIndex = onT ? 0 : -1; u.panel.hidden = !onT;
  });
  if (focus) fxUI[k].tab.focus();
}
selectFx(fxSel);

function syncFxUI() {
  const keys = onKeys(S.fx);
  const full = keys.length >= MAX_ON;
  FX.forEach((f) => {
    const u = fxUI[f.key];
    const onNow = S.fx[f.key].on;
    u.sw.setAttribute('aria-checked', String(onNow));
    u.sw.disabled = !onNow && full;
    u.swTxt.textContent = onNow ? '켜짐' : '꺼짐';
    u.offNote.hidden = onNow;
    u.dot.hidden = !onNow;
    u.tab.setAttribute('aria-label', `${f.name}${onNow ? ' (켜짐)' : ''}`);
    u.countHelp.textContent = !onNow && full
      ? `이미 ${MAX_ON}개가 켜져 있어요 (${keys.map((k) => FX_BY[k].name).join(', ')}). 최대 ${MAX_ON}개까지라서 하나를 끄면 켤 수 있어요.`
      : `켜진 효과 ${keys.length}/${MAX_ON}개${keys.length ? ` (${keys.map((k) => FX_BY[k].name).join(', ')})` : ''} · 최대 ${MAX_ON}개까지 함께 켤 수 있어요.`;
  });
  $('#gif-sec').hidden = keys.length === 0;
  $('#fx-pause').hidden = keys.length === 0;
  const note = $('#fx-note');
  if (reducedMotion()) { note.hidden = false; note.textContent = '기기에서 「움직임 줄이기」를 켜 두어서 이펙트를 꺼 둔 채로 시작했어요. 「이펙트」 탭에서 켤 수 있어요.'; }
}
syncFxUI();

// 미리보기 애니메이션
let fxRaf = 0, fxT0 = 0, paused = false, pausedT = 0, lastT = 0;
function setupFxCanvas() {
  if (!S.result) return;
  const { u, W, H } = fxGrid(S.result.w, S.result.h);
  pvFx.width = W; pvFx.height = H;
  pvFx.style.width = (W * u / S.result.w) * 100 + '%';
  pvFx.style.height = (H * u / S.result.h) * 100 + '%';
  if (paused) drawFxAt(pausedT);
}
function drawFxAt(t) {
  const c = pvFx.getContext('2d');
  c.clearRect(0, 0, pvFx.width, pvFx.height);
  if (anyOn(S.fx)) drawFx(c, S.fx, pvFx.width, pvFx.height, t, 1);
}
function fxFrame(now) {
  fxRaf = requestAnimationFrame(fxFrame);
  if (!S.result) return;
  const t = Math.floor(((now - fxT0) / 1000) * gifFps) / gifFps;
  if (t === lastT) return;
  lastT = t;
  drawFxAt(t);
}
function startFx() {
  cancelAnimationFrame(fxRaf);
  if (S.step !== 2 || !anyOn(S.fx)) { pvFx.getContext('2d').clearRect(0, 0, pvFx.width, pvFx.height); return; }
  if (paused) { drawFxAt(pausedT); return; }
  fxT0 = performance.now() - lastT * 1000;
  lastT = -1;
  fxRaf = requestAnimationFrame(fxFrame);
}
function stopFx() { cancelAnimationFrame(fxRaf); }
$('#fx-pause').addEventListener('click', (e) => {
  paused = !paused;
  if (paused) pausedT = Math.max(0, lastT);
  else lastT = pausedT;
  e.currentTarget.setAttribute('aria-pressed', String(paused));
  e.currentTarget.textContent = paused ? '다시 재생' : '일시정지';
  startFx();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stopFx(); else if (S.step === 2) startFx(); });

// ================= 저장 =================
let fmt = load('pixel.ui.fmt', 'png');
let scale = +load('pixel.ui.pngScale', 8);
let gifLen = +load('pixel.ui.gifLen', 3);
const fmtSetters = $$('.fmt-seg').map((el) => segmented(el, fmt, (v) => setFmt(v)));
function setFmt(v) {
  if (v === 'gif' && !anyOn(S.fx)) { fmtSetters.forEach((s) => s(fmt)); setSaveStatus('✕ GIF는 움직이는 이펙트가 있어야 만들 수 있어요. 「이펙트」 탭에서 효과를 켜 주세요.', true); return; }
  fmt = v; save('pixel.ui.fmt', v); fmtSetters.forEach((s) => s(v)); updateSaveUI();
}
$('#scale-d').value = String(scale);
$('#scale-d').addEventListener('change', (e) => { scale = +e.target.value; save('pixel.ui.pngScale', scale); updateSaveUI(); });
segmented($('#gif-len'), gifLen, (v) => { gifLen = +v; save('pixel.ui.gifLen', gifLen); updateSaveUI(); });
segmented($('#gif-fps'), gifFps, (v) => { gifFps = +v; save('pixel.ui.gifFps', gifFps); updateSaveUI(); });
const fxIncl = $$('.fx-incl');
fxIncl.forEach((cb) => cb.addEventListener('change', () => { fxIncl.forEach((x) => { x.checked = cb.checked; }); }));

/** GIF 배율: 저장 크기를 따르되 가로 1024px 이하, 효과 픽셀이 정수가 되도록 */
function gifScale() {
  const { m } = fxGrid(S.result.w, S.result.h);
  const k = Math.min(scale, Math.max(1, Math.floor(1024 / S.result.w)));
  return Math.max(m, Math.floor(k / m) * m);
}
function updateSaveUI() {
  if (!S.result) return;
  const hasFx = anyOn(S.fx);
  if (!hasFx && fmt === 'gif') { fmt = 'png'; fmtSetters.forEach((s) => s('png')); }
  $$('.fmt-seg [data-v=gif]').forEach((b) => b.setAttribute('aria-disabled', String(!hasFx)));
  $$('.save-btn-main').forEach((b) => { b.textContent = fmt === 'gif' ? 'GIF 저장' : 'PNG 저장'; });
  $$('.fx-incl-wrap').forEach((w) => { w.hidden = !(hasFx && fmt === 'png'); });
  const k = gifScale();
  const w = S.result.w * k, hh = S.result.h * k;
  const est = Math.round((w * hh * gifLen * gifFps * 0.03) / 1024); // 실측 기준 (프레임 압축률 약 3%)
  $('#gif-est').textContent = `예상 용량 약 ${est >= 1024 ? (est / 1024).toFixed(1) + 'MB' : Math.max(50, est) + 'KB'} · ${w}×${hh}px · ${gifFps}fps · 끊김 없이 반복돼요`;
  $('#gif-warn').hidden = est < 10240;
}
function setSaveStatus(t, bad) {
  for (const el of [$('#save-status'), $('#save-status-m')]) {
    el.classList.toggle('err', !!bad);
    el.textContent = ''; requestAnimationFrame(() => { el.textContent = t; });
  }
}
const baseName = () => safeName(S.src?.name, 'pixel');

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
async function savePng() {
  const withFx = anyOn(S.fx) && fxIncl[0].checked;
  let cv;
  if (withFx) {
    const { m } = fxGrid(S.result.w, S.result.h);
    const k = Math.max(m, Math.round(scale / m) * m);
    cv = fxScene(artToCanvas(S.result, 1), k, paused ? pausedT : Math.max(1, lastT));
  } else cv = artToCanvas(S.result, scale);
  const name = `${baseName()}_${S.result.w}x${S.result.h}${withFx ? '_이펙트' : ''}.png`;
  download(await canvasBlob(cv), name);
  setSaveStatus(`✓ PNG를 저장했어요 · ${name} (${cv.width}×${cv.height}px)`);
}
async function saveGif() {
  const prog = $$('.gif-prog')[0];
  prog.hidden = false; prog.value = 0;
  try {
    const k = gifScale();
    const base = artToCanvas(S.result, 1);
    const n = gifLen * gifFps;
    const frames = [];
    const mapper = new PaletteMapper();
    for (let i = 0; i < n; i++) {
      const cv = fxScene(base, k, i / gifFps, gifLen);
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      mapper.scan(d); frames.push(d);
      prog.value = (i / n) * 0.4;
      if (i % 4 === 0) await nextFrame();
    }
    const pal = mapper.seal();
    const w = S.result.w * k, hh = S.result.h * k;
    const gw = new GifWriter(w, hh, pal);
    const idx = new Uint8Array(w * hh);
    for (let i = 0; i < n; i++) {
      mapper.index(frames[i], idx);
      // 1/100초 단위라 15fps(6.67)는 7·7·6처럼 나눠서 전체 길이를 정확히 맞춘다
      const delay = Math.round(((i + 1) * 100) / gifFps) - Math.round((i * 100) / gifFps);
      gw.addFrame(idx, { delay });
      prog.value = 0.4 + (i / n) * 0.6;
      await nextFrame();
    }
    const name = `${baseName()}_이펙트_${gifLen}초.gif`;
    download(gw.finish(), name);
    setSaveStatus(`✓ 움직이는 GIF를 저장했어요 · ${name} (${gifLen}초 · ${gifFps}fps · ${w}×${hh}px)`);
  } catch (err) {
    console.error(err);
    setSaveStatus('✕ GIF를 만들지 못했어요. 저장 크기나 길이를 줄여 다시 시도해 주세요.', true);
  } finally { prog.hidden = true; }
}
$$('.save-btn-main').forEach((b) => b.addEventListener('click', (e) => {
  if (!S.result) return;
  busy(e.currentTarget, fmt === 'gif' ? saveGif : savePng);
}));

// ================= 시작 =================
Editor.init({ go });
Pattern.init({ go, baseName });
Game.init({ go, baseName, refreshNav });
show1('empty');
go(1, { noFocus: true });
