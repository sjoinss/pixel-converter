// 움직이는 픽셀 이펙트 (변환 화면 미리보기 / 이펙트 저장에만 쓴다)
import { frac, clamp } from './util.js';

const M = (rows) => {
  const cells = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === '#') cells.push([x, y]); }));
  return { w: Math.max(...rows.map((r) => r.length)), h: rows.length, cells };
};
export const SHAPES = {
  flake: M(['.#.', '###', '.#.']),
  cross3: M(['#.#', '.#.']),
  dot: M(['#']),
  leaf: M(['.##.', '###.', '#...']),
  petal: M(['.##.', '###.', '.#..']),
  rain: M(['#', '#', '#']),
  sq2: M(['##', '##']),
  sparkle: M(['.#.', '###', '.#.']),
  xstar: M(['#.#', '.#.', '#.#']),
  bit2: M(['##']),
  bit2d: M(['#.', '.#']),
};

export const FX = [
  { key: 'snow', name: '눈', motion: 'fall', colors: ['#FFFFFF', '#DCEBFF'], shapes: ['flake', 'cross3', 'dot', 'dot'], v: 7, density: 1 },
  { key: 'leaf', name: '나뭇잎', motion: 'fall', flip: true, mix: true, colors: ['#C8742B', '#8A5A22', '#B33A2E', '#D9A441'], shapes: ['leaf'], v: 6, density: 0.35 },
  { key: 'petal', name: '벚꽃잎', motion: 'fall', flip: true, mix: true, colors: ['#F4A7B9', '#FBD3DD', '#E88FA6'], shapes: ['petal'], v: 5, density: 0.4 },
  { key: 'rain', name: '비', motion: 'fall', colors: ['#9DB8E8', '#6F93D6'], shapes: ['rain'], v: 45, density: 1.2 },
  { key: 'firefly', name: '반딧불이', motion: 'blink', colors: ['#F7E96B', '#C9F27A'], shapes: ['sq2'], v: 1, density: 0.25, drift: true },
  { key: 'star', name: '별빛', motion: 'blink', colors: ['#FFFFFF', '#FFF3B0'], shapes: ['sparkle', 'xstar', 'dot'], v: 1, density: 0.3, defY: 'top' },
  { key: 'ember', name: '불씨', motion: 'rise', colors: ['#FF8A2B', '#FFC857', '#E5532D'], shapes: ['sq2', 'dot', 'dot'], v: 8, density: 0.5 },
  { key: 'dust', name: '빛 가루', motion: 'float', colors: ['#FFF1C9', '#FFE08A'], shapes: ['dot'], v: 1, density: 0.6 },
];
export const FX_BY = Object.fromEntries(FX.map((f) => [f.key, f]));

// ---------- 내 이펙트 (사용자가 도트로 찍은 모양) ----------
export const MOTIONS = { fall: '떨어짐', rise: '위로 올라감', blink: '깜빡임', float: '떠다님' };
const BASE_V = { fall: 6, rise: 8, blink: 1, float: 1 };
export const MAX_CUSTOM = 4;
/** rows: ['.#.', '###'] 같은 도트 모양. 빈 줄·빈 칸은 잘라낸다 */
export function trimRows(rows) {
  let t = rows.length, b = -1, l = Infinity, r = -1;
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') { t = Math.min(t, y); b = y; l = Math.min(l, x); r = Math.max(r, x); } }));
  if (b < 0) return [];
  return rows.slice(t, b + 1).map((row) => row.padEnd(r + 1, '.').slice(l, r + 1));
}
export function registerCustom(def) {
  SHAPES['c:' + def.key] = M(def.rows);
  const f = {
    key: def.key, name: def.name, motion: def.motion, flip: !!def.flip, mix: !!def.mix, drift: def.motion === 'blink',
    colors: def.colors.slice(), shapes: ['c:' + def.key], v: BASE_V[def.motion] || 6, density: def.motion === 'fall' || def.motion === 'rise' ? 0.45 : 0.3,
    custom: true, rows: def.rows.slice(),
  };
  const i = FX.findIndex((x) => x.key === def.key);
  if (i >= 0) FX[i] = f; else FX.push(f);
  FX_BY[def.key] = f;
  return f;
}
export function unregisterCustom(key) {
  const i = FX.findIndex((x) => x.key === key);
  if (i >= 0) FX.splice(i, 1);
  delete FX_BY[key];
  delete SHAPES['c:' + key];
}
export const MAX_ON = 3;
export const XR = { all: [0, 100], left: [0, 40], center: [30, 70], right: [60, 100] };
export const YR = { all: [0, 100], top: [0, 35], middle: [32, 68], bottom: [65, 100] };
export const XR_NAMES = { all: '전체', left: '왼쪽', center: '가운데', right: '오른쪽' };
export const YR_NAMES = { all: '전체', top: '위', middle: '가운데', bottom: '아래' };
export const usesY = (key) => ['blink', 'float'].includes(FX_BY[key].motion);

export function defaultSettings(key) {
  const f = FX_BY[key];
  return { on: false, amount: 5, speed: 5, size: 1, wind: 0, sway: 5, xr: 'all', yr: f.defY || 'all', colors: f.colors.slice() };
}

// 결정적 의사난수 (같은 입자는 늘 같은 값)
function rnd(i, salt) {
  let x = (i + 1) * 374761393 + salt * 668265263;
  x = (x ^ (x >>> 13)) * 1274126177;
  x ^= x >>> 16;
  return ((x >>> 0) % 100000) / 100000;
}

/** 효과 격자 크기. u = 효과 1픽셀이 차지하는 칸 수 (칸이 적으면 1/m로 더 잘게, 많으면 정수배로 크게) */
export function fxGrid(cols, rows) {
  if (cols < 96) {
    const m = Math.max(1, Math.round(96 / cols));
    return { u: 1 / m, m, W: cols * m, H: rows * m };
  }
  const u = Math.max(1, Math.round(cols / 96));
  return { u, m: 1, W: Math.ceil(cols / u), H: Math.ceil(rows / u) };
}

/**
 * 한 장면 그리기. ctx 좌표는 효과 격자 1칸 = px 픽셀.
 * loop: GIF용 반복 길이(초). 주면 떨어지는 입자 속도를 맞춰 끊김 없이 이어지게 한다.
 */
export function drawFx(ctx, fxState, W, H, t, px, loop) {
  for (const f of FX) {
    const s = fxState[f.key];
    if (!s || !s.on || !s.colors.length) continue;
    drawOne(ctx, f, s, W, H, t, px, loop);
  }
}

function drawOne(ctx, f, s, W, H, t, px, loop) {
  const size = clamp(s.size, 1, 3);
  const speedK = s.speed / 5;
  const [xl, xh] = XR[s.xr] || XR.all;
  const [yl, yh] = YR[s.yr] || YR.all;
  const area = W * H;
  const n = clamp(Math.round((s.amount / 5) * f.density * area / 90), 1, 500);
  const margin = 3 * (size + 1) + 2;
  const put = (shape, x, y, color, mirror, alpha = 1, sz = size) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    for (const [cx, cy] of shape.cells) {
      const mx = mirror ? shape.w - 1 - cx : cx;
      ctx.fillRect((x + mx * sz) * px, (y + cy * sz) * px, sz * px, sz * px);
    }
  };
  for (let i = 0; i < n; i++) {
    const color = s.colors[Math.floor(rnd(i, 7) * s.colors.length)];
    let shape = SHAPES[f.shapes[Math.floor(rnd(i, 5) * f.shapes.length)]];
    // 나뭇잎·벚꽃잎: 입자마다 크기를 섞는다 (큰 잎 / 보통 잎 / 1~2픽셀 조각)
    let sz = size, slow = 1;
    if (f.mix) {
      const v = rnd(i, 8);
      if (v < 0.3) { shape = SHAPES[['dot', 'bit2', 'bit2d'][Math.floor(rnd(i, 9) * 3)]]; slow = 0.8; }
      else if (v > 0.78) sz = size + 1;
    }
    const sw = shape.w * sz, sh = shape.h * sz;
    if (f.motion === 'fall' || f.motion === 'rise') {
      // 가로: 황금비 저불일치 수열로 고르게, 시작 시점은 섞는다
      const gx = frac(0.5 + i * 0.6180339887);
      const x0 = ((xl + (xh - xl) * gx) / 100) * W;
      const span = H + margin * 2;
      let v = f.v * (0.65 + 0.7 * rnd(i, 2)) * speedK * (f.key === 'rain' ? 1 : 0.8 + sz * 0.2) * slow;
      if (loop) v = Math.max(1, Math.round((v * loop) / span)) * span / loop;
      const travel = rnd(i, 1) * span + v * t;
      let y = (travel % span) - margin;
      if (f.motion === 'rise') y = H - y - sh;
      const swayA = (s.sway / 10) * (f.key === 'rain' ? 0.3 : 2.5);
      const swayF = 0.25 + 0.3 * rnd(i, 3);
      const swayT = loop ? Math.max(1, Math.round(swayF * loop)) / loop : swayF;
      let x = x0 + (s.wind * 0.35) * (travel % span) * (f.key === 'rain' ? 0.25 : 1) * 0.3
        + swayA * Math.sin(2 * Math.PI * (t * swayT + rnd(i, 4)));
      const Wm = W + sw;
      x = ((x % Wm) + Wm) % Wm - sw / 2;
      let mirror = false;
      if (f.flip) {
        const fr = 2.2 * speedK;
        mirror = Math.floor(t * fr + rnd(i, 6) * 2) % 2 === 1;
      }
      put(shape, Math.round(x), Math.round(y), color, mirror, 1, sz);
    } else {
      const bx = ((xl + (xh - xl) * frac(0.5 + i * 0.7548776662)) / 100) * W;
      const by = ((yl + (yh - yl) * frac(0.5 + i * 0.5698402910)) / 100) * H;
      const P0 = (2.4 + 2.2 * rnd(i, 2)) / speedK;
      const P = loop ? loop / Math.max(1, Math.round(loop / P0)) : P0;
      const ph = frac(t / P + rnd(i, 1));
      let x = bx, y = by, alpha = 1, sh2 = shape;
      if (f.motion === 'float' || f.drift) {
        const A = 0.6 + (s.sway / 10) * 3;
        const P2 = loop ? loop / Math.max(1, Math.round(loop / (P0 * 1.7))) : P0 * 1.7;
        x += A * Math.sin(2 * Math.PI * (t / P2 + rnd(i, 3))) + s.wind * 0.4;
        y += A * Math.cos(2 * Math.PI * (t / (P2 * 1.3) + rnd(i, 4)));
      }
      if (f.motion === 'blink') {
        if (ph > 0.62) continue; // 꺼짐
        if (ph < 0.12 || ph > 0.5) { alpha = 0.55; if (f.key === 'star') sh2 = SHAPES.dot; }
      } else if (ph > 0.85) alpha = 0.5;
      const ox = sh2 === shape ? 0 : Math.floor(sw / 2 / size) * size;
      const oy = sh2 === shape ? 0 : Math.floor(sh / 2 / size) * size;
      put(sh2, Math.round(x - sw / 2) + ox, Math.round(y - sh / 2) + oy, color, false, alpha);
    }
  }
  ctx.globalAlpha = 1;
}

export const FPS = 12;
export const anyOn = (fx) => FX.some((f) => fx[f.key] && fx[f.key].on);
export const onKeys = (fx) => FX.filter((f) => fx[f.key] && fx[f.key].on).map((f) => f.key);
