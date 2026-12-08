// ④ 도안 (네모 / 비즈 / 십자수), 범례, 브랜드 색 맞추기, PNG·PDF·CSV 내보내기
import { $, h, clamp, toast, segmented, colorName, hexToRgb, luma, mix, dist2, download, canvasBlob, busy, makeCanvas, load, save, nextFrame } from './util.js';
import { S } from './state.js';
import { compact, sortByLuma } from './engine.js';
import { canvasesToPdf } from './pdf.js';
import { DMC } from './dmc.js';
import { attachZoom } from './zoom.js';

let opts = { shape: 'square', grid: true, grid5: true, num: true, brand: 'none', ...load('pixel.ui.pattern', {}) };
let cs = 20;
let data = null; // { art, counts, legend }
let lastVer = -1;
let ctx0;
const cv = $('#pt-cv');
const BOARD = 29;

export function init(c) {
  ctx0 = c;
  segmented($('#pt-shape'), opts.shape, (v) => { opts.shape = v; persist(); draw(); });
  for (const [id, key] of [['pt-grid', 'grid'], ['pt-grid5', 'grid5'], ['pt-num', 'num']]) {
    const el = $('#' + id);
    el.checked = opts[key];
    el.addEventListener('change', () => { opts[key] = el.checked; persist(); draw(); });
  }
  segmented($('#pt-brand'), opts.brand, (v) => { opts.brand = v; persist(); build(); renderLegend(); renderInfo(); status(v === 'dmc' ? '✓ DMC 자수실 중 가장 가까운 색 번호를 찾았어요.' : '✓ 실제 재료 색 맞추기를 껐어요.'); });
  attachZoom($('#pt-wrap'), $('#pt-cv'), { get: () => cs, set: (n) => { cs = n; draw(); }, min: 6, max: 64 });
  $('#pt-zin').addEventListener('click', () => { cs = clamp(cs + 4, 6, 64); draw(); });
  $('#pt-zout').addEventListener('click', () => { cs = clamp(cs - 4, 6, 64); draw(); });
  $('#pt-png').addEventListener('click', (e) => busy(e.currentTarget, exportPng));
  $('#pt-pdf').addEventListener('click', (e) => busy(e.currentTarget, exportPdf));
  $('#pt-csv').addEventListener('click', exportCsv);
}
const persist = () => save('pixel.ui.pattern', opts);
function status(t) { const el = $('#pt-status'); el.textContent = ''; requestAnimationFrame(() => { el.textContent = t; }); }

function nearestDmc(hex) {
  const p = hexToRgb(hex);
  let best = null, bd = Infinity;
  for (const d of DMC) {
    const q = hexToRgb(d[2]);
    // 사람 눈에 맞춘 가중 RGB 거리
    const rm = (p[0] + q[0]) / 2;
    const dd = (2 + rm / 256) * (p[0] - q[0]) ** 2 + 4 * (p[1] - q[1]) ** 2 + (2 + (255 - rm) / 256) * (p[2] - q[2]) ** 2;
    if (dd < bd) { bd = dd; best = d; }
  }
  return { code: best[0], name: best[1], hex: best[2] };
}

function build() {
  const art = sortByLuma(compact(S.art));
  const counts = new Array(art.pal.length).fill(0);
  for (const p of art.idx) counts[p]++;
  const legend = art.pal.map((hx, i) => ({ no: i + 1, hex: hx, name: colorName(hx), count: counts[i], brand: opts.brand === 'dmc' ? nearestDmc(hx) : null }));
  data = { art, counts, legend };
}

export function enter() {
  if (!S.art) return;
  if (lastVer !== S.artVer) {
    lastVer = S.artVer;
    build();
    const fitK = Math.min(($('#pt-wrap').parentElement.clientWidth - 18) / data.art.w, (window.innerWidth <= 760 ? 282 : 542) / data.art.h);
    cs = clamp(Math.floor(fitK), 8, 32);
  }
  draw(); renderLegend(); renderInfo();
}

const textOn = (hex) => (luma(hex) > 0.55 ? '#1D2433' : '#FFFFFF');

/** 도안 일부를 그린다 */
function drawRegion(c, x0, y0, cols, rows, size, ox, oy, o = opts) {
  const { art } = data;
  c.save();
  c.translate(ox, oy);
  c.fillStyle = '#FAF8F1';
  c.fillRect(0, 0, cols * size, rows * size);
  const font = Math.max(7, Math.floor(size * (art.pal.length >= 10 ? 0.46 : 0.55)));
  c.font = `700 ${font}px system-ui, sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const gx = x0 + x, gy = y0 + y;
    if (gx >= art.w || gy >= art.h) continue;
    const p = art.idx[gy * art.w + gx], hex = art.pal[p];
    const px = x * size, py = y * size;
    const showNum = o.num && size >= 12;
    if (o.shape === 'square') {
      c.fillStyle = hex; c.fillRect(px, py, size, size);
      if (showNum) { c.fillStyle = textOn(hex); c.fillText(String(p + 1), px + size / 2, py + size / 2 + 0.5); }
    } else if (o.shape === 'bead') {
      if (o.grid) { c.fillStyle = '#F0EDE0'; c.fillRect(px, py, size, size); }
      const cx = px + size / 2, cy = py + size / 2, R = size * 0.707 * 0.63;
      c.fillStyle = hex; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.fill();
      if (showNum) { c.fillStyle = textOn(hex); c.fillText(String(p + 1), cx, cy + 0.5); }
      else { c.fillStyle = '#F0EDE0'; c.beginPath(); c.arc(cx, cy, size * 0.707 * 0.15, 0, Math.PI * 2); c.fill(); }
    } else {
      c.fillStyle = mix(hex, 28, '#FFFFFF'); c.fillRect(px, py, size, size);
      c.fillStyle = mix(hex, 70, '#000000');
      c.font = `700 ${Math.max(7, Math.floor(size * 0.62))}px system-ui, sans-serif`;
      c.fillText('✕', px + size / 2, py + size / 2 + 0.5);
      c.font = `700 ${font}px system-ui, sans-serif`;
    }
  }
  const W = Math.min(cols, art.w - x0) * size, H = Math.min(rows, art.h - y0) * size;
  if (o.grid && size >= 6) {
    c.strokeStyle = o.shape === 'bead' ? 'rgba(29,36,51,.12)' : 'rgba(29,36,51,.35)'; c.lineWidth = 1; c.beginPath();
    for (let x = 0; x * size <= W; x++) { c.moveTo(x * size + 0.5, 0); c.lineTo(x * size + 0.5, H); }
    for (let y = 0; y * size <= H; y++) { c.moveTo(0, y * size + 0.5); c.lineTo(W, y * size + 0.5); }
    c.stroke();
  }
  if (o.grid5) {
    c.strokeStyle = '#1D2433'; c.lineWidth = 2; c.beginPath();
    for (let x = 0; x * size <= W; x++) if ((x0 + x) % 5 === 0 || x * size === W) { c.moveTo(x * size, 0); c.lineTo(x * size, H); }
    for (let y = 0; y * size <= H; y++) if ((y0 + y) % 5 === 0 || y * size === H) { c.moveTo(0, y * size); c.lineTo(W, y * size); }
    c.stroke();
  }
  c.restore();
}

function draw() {
  if (!data) return;
  const { art } = data;
  cv.width = art.w * cs; cv.height = art.h * cs;
  cv.style.width = cv.width + 'px';
  drawRegion(cv.getContext('2d'), 0, 0, art.w, art.h, cs, 0, 0);
  const shapeName = { square: '네모', bead: '비즈', cross: '십자수' }[opts.shape];
  cv.setAttribute('aria-label', `${shapeName} 번호 도안, 가로 ${art.w}칸 세로 ${art.h}칸, ${art.pal.length}색. 색별 개수는 색 목록 표에 있어요.`);
}

function renderLegend() {
  const t = $('#pt-legend');
  t.textContent = '';
  const brand = opts.brand === 'dmc';
  t.append(h('caption', { class: 'sr-only' }, '도안 색 목록: 번호, 색 이름, 필요한 개수' + (brand ? ', DMC 번호' : '')));
  t.append(h('thead', {}, h('tr', {},
    h('th', { scope: 'col' }, '번호'), h('th', { scope: 'col' }, '색'), h('th', { scope: 'col', class: 'r' }, '개수'),
    h('th', { scope: 'col', class: 'r' }, brand ? 'DMC' : '코드'))));
  const tb = h('tbody');
  for (const L of data.legend) {
    tb.append(h('tr', {},
      h('td', { class: 'n' }, String(L.no)),
      h('td', {}, h('span', { class: 'chip', style: { background: L.hex }, 'aria-hidden': 'true' }), L.name),
      h('td', { class: 'r' }, L.count.toLocaleString('ko-KR')),
      h('td', { class: 'r code' }, brand ? L.brand.code : '—')));
  }
  t.append(tb);
  $('#pt-total').textContent = `합계 ${data.art.idx.length.toLocaleString('ko-KR')}칸 · ${data.legend.length}색`;
}

function infoText() {
  const { art } = data;
  const bx = Math.ceil(art.w / BOARD), by = Math.ceil(art.h / BOARD);
  const cmW = (art.w / 14) * 2.54, cmH = (art.h / 14) * 2.54;
  return {
    beads: `비즈 판(${BOARD}×${BOARD}칸) ${bx * by}장이 필요해요 (가로 ${bx}장 × 세로 ${by}장).`,
    cloth: `십자수(14칸 아이다 천) 수 놓는 크기 약 ${cmW.toFixed(1)} × ${cmH.toFixed(1)}cm, 천은 둘레 여유 5cm씩 더해 ${(cmW + 10).toFixed(0)} × ${(cmH + 10).toFixed(0)}cm 정도 준비하세요.`,
  };
}
function renderInfo() {
  const t = infoText();
  const { art } = data;
  $('#pt-sub').textContent = `${art.w} × ${art.h}칸 · ${art.pal.length}색`;
  $('#pt-help').textContent = `가로 ${art.w}칸 × 세로 ${art.h}칸. 번호는 오른쪽 색 목록의 번호예요.`;
  $('#pt-info').textContent = `${t.beads} ${t.cloth}`;
  $('#pt-brand-help').textContent = opts.brand === 'dmc'
    ? '각 색과 가장 가까운 DMC 자수실 번호를 색 목록에 붙였어요. 화면 색과 실제 실 색은 조금 다를 수 있어요.'
    : '재료를 고르면 가장 가까운 제품 색 번호를 색 목록에 붙여 줘요.';
}

// ---------------- 내보내기 ----------------
function legendCanvas(width, scale = 1) {
  const rowH = 34 * scale, pad = 16 * scale;
  const cols = Math.max(1, Math.floor(width / (300 * scale)));
  const rowsN = Math.ceil(data.legend.length / cols);
  const cvL = makeCanvas(width, pad * 2 + rowsN * rowH + 40 * scale);
  const c = cvL.getContext('2d');
  c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, cvL.width, cvL.height);
  c.fillStyle = '#1D2433'; c.font = `800 ${18 * scale}px system-ui, sans-serif`; c.textBaseline = 'middle';
  c.fillText(`색 목록 (${data.legend.length}색, 합계 ${data.art.idx.length.toLocaleString('ko-KR')}칸)`, pad, pad + 12 * scale);
  c.font = `600 ${14 * scale}px system-ui, sans-serif`;
  data.legend.forEach((L, i) => {
    const col = Math.floor(i / rowsN), row = i % rowsN;
    const x = pad + col * (300 * scale), y = pad + 40 * scale + row * rowH;
    c.fillStyle = L.hex; c.fillRect(x, y, 26 * scale, 24 * scale);
    c.strokeStyle = '#858A99'; c.lineWidth = scale; c.strokeRect(x, y, 26 * scale, 24 * scale);
    c.fillStyle = textOn(L.hex); c.textAlign = 'center'; c.fillText(String(L.no), x + 13 * scale, y + 12 * scale);
    c.fillStyle = '#1D2433'; c.textAlign = 'left';
    const b = L.brand ? ` · DMC ${L.brand.code}` : '';
    c.fillText(`${L.name}${b} · ${L.count}개`, x + 34 * scale, y + 12 * scale);
  });
  return cvL;
}

function fileBase() { return `${ctx0.baseName()}_도안_${data.art.w}x${data.art.h}`; }

async function exportPng() {
  const { art } = data;
  const size = clamp(Math.floor(8000 / Math.max(art.w, art.h)), 6, 24);
  const W = art.w * size + 40;
  const leg = legendCanvas(Math.max(W, 640));
  const out = makeCanvas(Math.max(W, 640), art.h * size + 40 + leg.height);
  const c = out.getContext('2d');
  c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, out.width, out.height);
  drawRegion(c, 0, 0, art.w, art.h, size, 20, 20);
  c.drawImage(leg, 0, art.h * size + 40);
  const name = fileBase() + '.png';
  download(await canvasBlob(out), name);
  status(`✓ 도안 PNG를 저장했어요 · ${name}`);
}

async function exportPdf() {
  const { art } = data;
  const PW = 1240, PH = 1754, M = 70; // A4 150dpi
  const pages = [];
  const header = (c, title, sub) => {
    c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, PW, PH);
    c.fillStyle = '#1D2433'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.font = '800 34px system-ui, sans-serif'; c.fillText(title, M, M + 24);
    c.font = '600 20px system-ui, sans-serif'; c.fillStyle = '#4A4F5E'; c.fillText(sub, M, M + 58);
  };
  // 1쪽: 전체 모습 + 안내 + 범례
  {
    const p = makeCanvas(PW, PH), c = p.getContext('2d');
    const shapeName = { square: '네모', bead: '비즈', cross: '십자수' }[opts.shape];
    header(c, `픽셀 도안 (${shapeName})`, `${art.w} × ${art.h}칸 · ${art.pal.length}색`);
    const maxW = PW - M * 2, maxH = 700;
    const s = Math.max(1, Math.floor(Math.min(maxW / art.w, maxH / art.h)));
    drawRegion(c, 0, 0, art.w, art.h, s, M, M + 90, { ...opts, num: opts.num && s >= 14, grid: s >= 8, grid5: s >= 6 && opts.grid5 });
    const t = infoText();
    c.fillStyle = '#1D2433'; c.font = '600 20px system-ui, sans-serif';
    let y = M + 90 + art.h * s + 40;
    c.fillText(t.beads, M, y); y += 30;
    const words = t.cloth; c.fillText(words.slice(0, 48), M, y); y += 30; c.fillText(words.slice(48), M, y); y += 20;
    const leg = legendCanvas(maxW);
    if (y + leg.height < PH - M) c.drawImage(leg, M, y);
    else { pages.push(p); const p2 = makeCanvas(PW, PH), c2 = p2.getContext('2d'); header(c2, '색 목록', ''); c2.drawImage(leg, M, M + 90, maxW, Math.min(leg.height, PH - M * 2 - 90)); pages.push(p2); }
    if (!pages.includes(p)) pages.unshift(p);
  }
  // 나눈 쪽들
  const CW = 40, CH = 60, size = 26;
  const nx = Math.ceil(art.w / CW), ny = Math.ceil(art.h / CH);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = makeCanvas(PW, PH), c = p.getContext('2d');
    const x0 = i * CW, y0 = j * CH;
    const cols = Math.min(CW, art.w - x0), rows = Math.min(CH, art.h - y0);
    header(c, `도안 ${j * nx + i + 1} / ${nx * ny}쪽`, `가로 ${x0 + 1}~${x0 + cols}칸, 세로 ${y0 + 1}~${y0 + rows}칸 (가로 ${i + 1}번째, 세로 ${j + 1}번째 조각)`);
    const ox = M + 40, oy = M + 120;
    drawRegion(c, x0, y0, cols, rows, size, ox, oy, { ...opts, num: opts.num });
    c.fillStyle = '#4A4F5E'; c.font = '600 15px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let x = 0; x < cols; x++) if ((x0 + x + 1) % 5 === 0 || x === 0) c.fillText(String(x0 + x + 1), ox + x * size + size / 2, oy - 14);
    c.textAlign = 'right';
    for (let y = 0; y < rows; y++) if ((y0 + y + 1) % 5 === 0 || y === 0) c.fillText(String(y0 + y + 1), ox - 8, oy + y * size + size / 2);
    pages.push(p);
    if (pages.length % 4 === 0) await nextFrame();
  }
  const blob = await canvasesToPdf(pages);
  const name = fileBase() + '.pdf';
  download(blob, name);
  status(`✓ 인쇄용 PDF를 저장했어요 · ${name} (${pages.length}쪽)`);
}

function exportCsv() {
  const brand = opts.brand === 'dmc';
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [['번호', '색 이름', 'HEX', ...(brand ? ['DMC 번호', 'DMC 이름'] : []), '개수'].map(esc).join(',')];
  for (const L of data.legend) lines.push([L.no, L.name, L.hex, ...(brand ? [L.brand.code, L.brand.name] : []), L.count].map(esc).join(','));
  lines.push([esc('합계'), '', '', ...(brand ? ['', ''] : []), data.art.idx.length].join(','));
  const name = fileBase() + '.csv';
  download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), name);
  status(`✓ 색별 개수 CSV를 저장했어요 · ${name}`);
}
void dist2;
