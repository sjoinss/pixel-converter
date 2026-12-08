// 채운 칸 질감 (기본 / 보석 / 실) — 지시서 7-1의 CSS 모양을 픽셀 단위로 그대로 계산해 Canvas에 그린다
import { hexToRgb, mix, makeCanvas } from './util.js';

export const TEXTURES = [
  { v: 'basic', name: '기본' },
  { v: 'gem', name: '보석' },
  { v: 'thread', name: '실' },
];
export const MIN_TEXTURE_CELL = 13; // 12px 이하면 기본으로 낮춘다

const cache = new Map();
const blend = (base, over, a) => base.map((v, i) => Math.round(v * (1 - a) + over[i] * a));

function gemTile(hex, s) {
  const top = hexToRgb(mix(hex, 55, '#FFFFFF'));
  const right = hexToRgb(mix(hex, 90, '#000000'));
  const bottom = hexToRgb(mix(hex, 78, '#000000'));
  const left = hexToRgb(mix(hex, 75, '#FFFFFF'));
  const edge = hexToRgb(mix(hex, 62, '#000000'));
  // 패딩 박스: 바깥 1px은 투명(border: 1px transparent), 모서리 반경 12%
  const r = Math.max(0, 0.12 * s - 1);
  const x0 = 1, y0 = 1, x1 = s - 1, y1 = s - 1;
  const inside = (px, py) => {
    if (px < x0 || py < y0 || px >= x1 || py >= y1) return false;
    const cx = px + 0.5, cy = py + 0.5;
    const qx = cx < x0 + r ? x0 + r : cx > x1 - r ? x1 - r : cx;
    const qy = cy < y0 + r ? y0 + r : cy > y1 - r ? y1 - r : cy;
    return (cx - qx) ** 2 + (cy - qy) ** 2 <= r * r + 0.01;
  };
  const c = s / 2;
  return (px, py) => {
    if (!inside(px, py)) return null;
    if (!inside(px - 1, py) || !inside(px + 1, py) || !inside(px, py - 1) || !inside(px, py + 1)) return edge;
    const dx = px + 0.5 - c, dy = py + 0.5 - c;
    if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? top : bottom;
    return dx > 0 ? right : left;
  };
}

function threadTile(hex, s) {
  const H = hexToRgb(hex);
  const d = hexToRgb(mix(hex, 62, '#000000'));
  const m = hexToRgb(mix(hex, 88, '#000000'));
  const l = hexToRgb(mix(hex, 62, '#FFFFFF'));
  const stops = [[0.32, d], [0.365, m], [0.415, H], [0.5, l], [0.585, H], [0.635, m], [0.68, d]];
  const strand = (p) => {
    if (p < 0.32 || p > 0.68) return null;
    for (let i = 0; i < stops.length - 1; i++) {
      const [p0, c0] = stops[i], [p1, c1] = stops[i + 1];
      if (p <= p1) {
        const t = Math.round(((p - p0) / (p1 - p0)) * 2) / 2; // 칸마다 3단계로만 (GIF 색 수를 줄이고 또렷하게)
        return c0.map((v, k) => Math.round(v + (c1[k] - v) * t));
      }
    }
    return d;
  };
  const clothA = hexToRgb('#F4F0E3'), clothB = hexToRgb('#E9E4D2');
  return (px, py) => {
    const u = (px + 0.5) / s, v = (py + 0.5) / s;
    // 135deg(위 레이어)가 먼저, 그 밑에 45deg, 맨 밑 천
    const a = strand((u + v) / 2);
    if (a) return a;
    const b = strand((u - v) / 2 + 0.5);
    if (b) return b;
    return (s - 1 - py) % 2 === 0 ? clothA : clothB;
  };
}

/** 한 칸 그림(캔버스)을 캐시해서 돌려준다 */
export function tile(style, hex, s) {
  const key = `${style}|${s}|${hex}`;
  let cv = cache.get(key);
  if (cv) return cv;
  if (cache.size > 4000) cache.clear();
  cv = makeCanvas(s, s);
  const c = cv.getContext('2d');
  const img = c.createImageData(s, s);
  const ink = [29, 36, 51];
  let fn, edgeA;
  if (style === 'gem') fn = gemTile(hex, s);
  else if (style === 'thread') { fn = threadTile(hex, s); edgeA = 0.12; }
  else { const H = hexToRgb(hex); fn = () => H; edgeA = 0.2; }
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let col = fn(x, y);
    const o = (y * s + x) * 4;
    if (!col) { img.data[o + 3] = 0; continue; }
    if (edgeA && (x === 0 || y === 0 || x === s - 1 || y === s - 1)) col = blend(col, ink, edgeA);
    img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  cache.set(key, cv);
  return cv;
}

/** 실제로 쓸 질감 (칸이 너무 작으면 기본) */
export function effectiveTexture(style, cellPx) {
  return cellPx < MIN_TEXTURE_CELL ? 'basic' : style;
}

export function drawCell(ctx, style, hex, x, y, s) {
  if (style === 'basic' && s < 4) { ctx.fillStyle = hex; ctx.fillRect(x, y, s, s); return; }
  ctx.drawImage(tile(style, hex, s), x, y);
}
