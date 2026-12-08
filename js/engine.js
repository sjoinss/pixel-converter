// 변환 엔진: 불러오기 → 회전/자르기 → 칸 평균 → 밝기/대비 → 그라데이션 맵 or 양자화 (+ 순서 디더)
import { makeCanvas, hexToRgb, rgbToHex, clamp, dist2 } from './util.js';

export const MAX_SIDE = 2048;
export const PAPER = '#F4F4F0';
export const RATIOS = { '4:3': [4, 3], '1:1': [1, 1], '3:4': [3, 4], '16:9': [16, 9] };

export class LoadError extends Error {}

/** 파일을 읽어 긴 변이 MAX_SIDE 이하인 캔버스로 만든다 */
export async function loadImageFile(file) {
  const okType = /^image\/(png|jpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!okType) throw new LoadError(`「${file.name}」은(는) 지원하지 않는 형식이에요. PNG, JPG, WEBP 사진이나 그림 한 장을 골라 주세요.`);
  let src;
  try {
    src = await createImageBitmap(file);
  } catch {
    try {
      src = await new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = rej;
        img.src = URL.createObjectURL(file);
      });
    } catch {
      throw new LoadError(`「${file.name}」 파일을 읽지 못했어요. 파일이 깨졌거나 사진이 아닐 수 있어요. 다른 파일로 다시 시도해 주세요.`);
    }
  }
  const w = src.width, hgt = src.height;
  if (!w || !hgt) throw new LoadError('그림 크기를 알 수 없어요. 다른 파일로 다시 시도해 주세요.');
  const k = Math.min(1, MAX_SIDE / Math.max(w, hgt));
  const cv = makeCanvas(w * k, hgt * k);
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, cv.width, cv.height);
  if (src.close) src.close();
  return { canvas: cv, origW: w, origH: hgt, scaled: k < 1 };
}

/** 체험용 샘플 그림 (산과 해) */
export function sampleImage() {
  const cv = makeCanvas(1200, 900), c = cv.getContext('2d');
  const sky = c.createLinearGradient(0, 0, 0, 900);
  sky.addColorStop(0, '#2B3A78'); sky.addColorStop(0.55, '#E7836A'); sky.addColorStop(1, '#F7D9A3');
  c.fillStyle = sky; c.fillRect(0, 0, 1200, 900);
  c.fillStyle = '#FFE7A8'; c.beginPath(); c.arc(820, 470, 120, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#4B3B6B'; c.beginPath(); c.moveTo(0, 640); c.lineTo(260, 380); c.lineTo(520, 640); c.lineTo(760, 430); c.lineTo(1200, 700); c.lineTo(1200, 900); c.lineTo(0, 900); c.fill();
  c.fillStyle = '#2A2445'; c.beginPath(); c.moveTo(0, 760); c.lineTo(340, 560); c.lineTo(640, 780); c.lineTo(980, 600); c.lineTo(1200, 760); c.lineTo(1200, 900); c.lineTo(0, 900); c.fill();
  c.fillStyle = '#1B3A2E';
  for (let i = 0; i < 14; i++) {
    const x = i * 90 + 20, y = 820 + (i % 3) * 18;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 40, y - 150); c.lineTo(x + 80, y); c.fill();
  }
  return { canvas: cv, origW: 1200, origH: 900, scaled: false };
}

/** 90° 단위 회전 */
export function rotate(src, rot) {
  if (!rot) return src;
  const sw = src.width, sh = src.height;
  const odd = rot % 180 !== 0;
  const cv = makeCanvas(odd ? sh : sw, odd ? sw : sh);
  const c = cv.getContext('2d');
  c.translate(cv.width / 2, cv.height / 2);
  c.rotate((rot * Math.PI) / 180);
  c.drawImage(src, -sw / 2, -sh / 2);
  return cv;
}

/** 회전된 그림 위의 자르기 사각형 (px) */
export function cropRect(W, H, crop) {
  const [rw, rh] = RATIOS[crop.ratio] || [4, 3];
  const r = rw / rh;
  let w, hh;
  if (W / H > r) { hh = H; w = H * r; } else { w = W; hh = W / r; }
  w *= crop.zoom; hh *= crop.zoom;
  const x = clamp(crop.cx * W - w / 2, 0, W - w);
  const y = clamp(crop.cy * H - hh / 2, 0, H - hh);
  return { x, y, w, h: hh };
}

export function rowsFor(cols, ratio) {
  const [rw, rh] = RATIOS[ratio] || [4, 3];
  return Math.max(1, Math.round((cols * rh) / rw));
}

/** 비교용 원본(자른 부분) 캔버스 */
export function cropPreview(rotated, rect, maxSide = 1024) {
  const k = Math.min(1, maxSide / Math.max(rect.w, rect.h));
  const cv = makeCanvas(rect.w * k, rect.h * k);
  const c = cv.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.drawImage(rotated, rect.x, rect.y, rect.w, rect.h, 0, 0, cv.width, cv.height);
  return cv;
}

/** 칸마다 평균색 (Float32 rgb) */
export function sampleCells(rotated, rect, cols, rows) {
  const k = clamp(Math.floor(1024 / cols), 1, 6);
  const tw = cols * k, th = rows * k;
  const cv = makeCanvas(tw, th);
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  // 흰 바탕 위에 (투명 PNG 대비)
  c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, tw, th);
  c.drawImage(rotated, rect.x, rect.y, rect.w, rect.h, 0, 0, tw, th);
  const d = c.getImageData(0, 0, tw, th).data;
  const out = new Float32Array(cols * rows * 3);
  const n = k * k;
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    let r = 0, g = 0, b = 0;
    for (let yy = 0; yy < k; yy++) {
      let p = ((cy * k + yy) * tw + cx * k) * 4;
      for (let xx = 0; xx < k; xx++, p += 4) { r += d[p]; g += d[p + 1]; b += d[p + 2]; }
    }
    const o = (cy * cols + cx) * 3;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
  }
  return out;
}

function bayer(n) {
  let m = [[0]];
  while (m.length < n) {
    const s = m.length, nm = [];
    for (let y = 0; y < s * 2; y++) {
      nm.push([]);
      for (let x = 0; x < s * 2; x++) {
        const b = m[y % s][x % s] * 4;
        nm[y].push(b + [[0, 2], [3, 1]][Math.floor(y / s)][Math.floor(x / s)]);
      }
    }
    m = nm;
  }
  const N = n * n;
  return m.map((row) => row.map((v) => (v + 0.5) / N));
}
const BAYER = { bayer2: bayer(2), bayer4: bayer(4), bayer8: bayer(8) };

function adjust(cells, bright, contrast) {
  const C = contrast * 2.55;
  const f = (259 * (C + 255)) / (255 * (259 - C));
  const B = bright * 1.28;
  const out = new Float32Array(cells.length);
  for (let i = 0; i < cells.length; i++) out[i] = clamp(f * (cells[i] - 128) + 128 + B, 0, 255);
  return out;
}

/** 메디안 컷 + k-means 다듬기 */
function quantize(cells, K) {
  const n = cells.length / 3;
  const step = Math.max(1, Math.floor(n / 12000));
  const pts = [];
  for (let i = 0; i < n; i += step) pts.push([cells[i * 3], cells[i * 3 + 1], cells[i * 3 + 2]]);
  let boxes = [pts];
  while (boxes.length < K) {
    let bi = -1, best = -1, ch = 0;
    boxes.forEach((bx, i) => {
      if (bx.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let mn = 255, mx = 0;
        for (const p of bx) { if (p[c] < mn) mn = p[c]; if (p[c] > mx) mx = p[c]; }
        const score = (mx - mn) * Math.sqrt(bx.length);
        if (score > best) { best = score; bi = i; ch = c; }
      }
    });
    if (bi < 0 || best <= 0) break;
    const bx = boxes[bi].sort((a, b) => a[ch] - b[ch]);
    const mid = bx.length >> 1;
    boxes.splice(bi, 1, bx.slice(0, mid), bx.slice(mid));
  }
  let cent = boxes.map((bx) => {
    const s = [0, 0, 0];
    for (const p of bx) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }
    return s.map((v) => v / bx.length);
  });
  for (let it = 0; it < 5; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    for (const p of pts) {
      let bj = 0, bd = Infinity;
      for (let j = 0; j < cent.length; j++) { const d = dist2(p, cent[j]); if (d < bd) { bd = d; bj = j; } }
      const s = sum[bj]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    cent = cent.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
  }
  return cent.map((c) => c.map(Math.round));
}

/**
 * 변환. 반환: { w, h, pal: ['#hex'...], idx: Uint16Array }
 * conv: { cols, mode:'gray'|'color', grad:[hex], colors, bright, contrast, dither }
 */
export function convert(rotated, rect, rows, conv) {
  const cols = conv.cols;
  const raw = sampleCells(rotated, rect, cols, rows);
  const cells = adjust(raw, conv.bright, conv.contrast);
  const n = cols * rows;
  const idx = new Uint16Array(n);
  const B = BAYER[conv.dither];
  const bsz = B ? B.length : 1;
  let pal;
  if (conv.mode === 'gray') {
    pal = conv.grad.length === 1 ? [conv.grad[0], PAPER] : conv.grad.slice();
    const N = pal.length;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x, o = i * 3;
      const L = (0.2126 * cells[o] + 0.7152 * cells[o + 1] + 0.0722 * cells[o + 2]) / 255;
      const t = L * (N - 1);
      const v = B ? Math.floor(t + B[y % bsz][x % bsz]) : Math.round(t);
      idx[i] = clamp(v, 0, N - 1);
    }
  } else {
    const K = clamp(conv.colors, 2, 64);
    const cent = quantize(cells, K);
    const spread = B ? 96 / Math.cbrt(K) : 0;
    const cache = new Map();
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x, o = i * 3;
      const off = B ? (B[y % bsz][x % bsz] - 0.5) * spread : 0;
      const p = [clamp(cells[o] + off, 0, 255), clamp(cells[o + 1] + off, 0, 255), clamp(cells[o + 2] + off, 0, 255)];
      const key = ((p[0] >> 2) << 12) | ((p[1] >> 2) << 6) | (p[2] >> 2);
      let bj = cache.get(key);
      if (bj === undefined) {
        let bd = Infinity; bj = 0;
        for (let j = 0; j < cent.length; j++) { const d = dist2(p, cent[j]); if (d < bd) { bd = d; bj = j; } }
        cache.set(key, bj);
      }
      idx[i] = bj;
    }
    pal = cent.map((c) => rgbToHex(c[0], c[1], c[2]));
  }
  return compact({ w: cols, h: rows, pal, idx });
}

/** 안 쓰는 색 빼고, 같은 색 합치기 */
export function compact(art) {
  const used = new Map(); const pal = []; const remap = new Int32Array(art.pal.length).fill(-1);
  for (let i = 0; i < art.idx.length; i++) {
    const p = art.idx[i];
    if (remap[p] < 0) {
      const hex = art.pal[p].toUpperCase();
      if (used.has(hex)) remap[p] = used.get(hex);
      else { used.set(hex, pal.length); remap[p] = pal.length; pal.push(hex); }
    }
  }
  const idx = new Uint16Array(art.idx.length);
  for (let i = 0; i < idx.length; i++) idx[i] = remap[art.idx[i]];
  return { w: art.w, h: art.h, pal, idx };
}

export function cloneArt(a) { return { w: a.w, h: a.h, pal: a.pal.slice(), idx: a.idx.slice() }; }

/** 칸 그림을 scale배 (보간 없이) 캔버스로 */
export function artToCanvas(art, scale = 1) {
  const cv = makeCanvas(art.w * scale, art.h * scale);
  const c = cv.getContext('2d');
  const img = c.createImageData(art.w, art.h);
  const rgb = art.pal.map(hexToRgb);
  for (let i = 0; i < art.idx.length; i++) {
    const p = rgb[art.idx[i]];
    img.data[i * 4] = p[0]; img.data[i * 4 + 1] = p[1]; img.data[i * 4 + 2] = p[2]; img.data[i * 4 + 3] = 255;
  }
  if (scale === 1) { c.putImageData(img, 0, 0); return cv; }
  const t = makeCanvas(art.w, art.h); t.getContext('2d').putImageData(img, 0, 0);
  c.imageSmoothingEnabled = false;
  c.drawImage(t, 0, 0, cv.width, cv.height);
  return cv;
}

/** 가장 가까운 두 색을 합쳐 색 수를 target까지 줄인다 (칸 수 가중 평균 대신 많이 쓰인 색을 남긴다) */
export function reduceColors(art, target) {
  const a = compact(art);
  let pal = a.pal.map(hexToRgb);
  const counts = new Array(pal.length).fill(0);
  for (const p of a.idx) counts[p]++;
  const alive = pal.map(() => true);
  const map = pal.map((_, i) => i);
  let live = pal.length;
  while (live > Math.max(1, target)) {
    let bi = -1, bj = -1, bd = Infinity;
    for (let i = 0; i < pal.length; i++) if (alive[i]) for (let j = i + 1; j < pal.length; j++) if (alive[j]) {
      const d = dist2(pal[i], pal[j]);
      if (d < bd) { bd = d; bi = i; bj = j; }
    }
    const keep = counts[bi] >= counts[bj] ? bi : bj, drop = keep === bi ? bj : bi;
    alive[drop] = false; counts[keep] += counts[drop];
    for (let k = 0; k < map.length; k++) if (map[k] === drop) map[k] = keep;
    live--;
  }
  const idx = a.idx.map((p) => map[p]);
  return compact({ w: a.w, h: a.h, pal: a.pal, idx });
}

/** 밝기 순(어두운 → 밝은)으로 팔레트 정렬 */
export function sortByLuma(art) {
  const lum = art.pal.map((hx) => { const [r, g, b] = hexToRgb(hx); return 0.2126 * r + 0.7152 * g + 0.0722 * b; });
  const order = art.pal.map((_, i) => i).sort((x, y) => lum[x] - lum[y]);
  const inv = new Array(order.length); order.forEach((o, i) => { inv[o] = i; });
  return { w: art.w, h: art.h, pal: order.map((o) => art.pal[o]), idx: art.idx.map((p) => inv[p]) };
}
