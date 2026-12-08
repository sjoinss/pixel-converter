// 앱 전체 상태 + 간단한 이벤트
import { load, save, reducedMotion } from './util.js';
import { FX, defaultSettings, registerCustom } from './effects.js';

// 내 이펙트 정의를 먼저 등록해야 설정을 불러올 수 있다
for (const d of load('pixel.fx.custom', [])) { try { registerCustom(d); } catch {} }
export function saveCustomDefs() {
  save('pixel.fx.custom', FX.filter((f) => f.custom).map((f) => ({ key: f.key, name: f.name, motion: f.motion, flip: f.flip, mix: f.mix, rows: f.rows, colors: f.colors })));
}

export const DEFAULT_CONV = { cols: 48, mode: 'gray', grad: ['#111111', '#5E5E5E', '#B5B5B5', '#F4F4F0'], colors: 12, bright: 0, contrast: 0, dither: 'none' };

function loadFx() {
  const saved = load('pixel.fx.settings', {});
  const fx = {};
  for (const f of FX) fx[f.key] = { ...defaultSettings(f.key), ...(saved[f.key] || {}) };
  // 움직임 줄이기 설정이면 모두 끈 채로 시작
  if (reducedMotion()) for (const f of FX) fx[f.key].on = false;
  else if (!Object.keys(saved).length) fx.snow.on = true;
  return fx;
}

export const S = {
  step: 1,
  sub5: 'level',
  src: null, // { canvas, name, origW, origH, scaled }
  rotated: null,
  crop: { ratio: '4:3', rot: 0, cx: 0.5, cy: 0.5, zoom: 1 },
  conv: { ...DEFAULT_CONV, grad: DEFAULT_CONV.grad.slice() },
  result: null, // { w, h, pal, idx }
  resultVer: 0,
  art: null, // 칸 고치기 결과 (도안·게임이 쓰는 그림)
  artFrom: -1, // 어떤 resultVer에서 만들었는지
  artVer: 0,
  fx: loadFx(),
};

export function saveFx() { save('pixel.fx.settings', S.fx); }

const handlers = {};
export const on = (e, fn) => (handlers[e] = handlers[e] || []).push(fn);
export const emit = (e, d) => (handlers[e] || []).forEach((fn) => fn(d));

/** 도안·게임이 쓸 그림. 변환 결과가 바뀌었으면 새로 만든다 */
export function ensureArt(cloneFn) {
  if (!S.result) return null;
  if (!S.art || S.artFrom !== S.resultVer) {
    const hadEdits = S.art && S.artEdited;
    S.art = cloneFn(S.result);
    S.artFrom = S.resultVer;
    S.artEdited = false;
    S.artVer++;
    emit('art-reset', { hadEdits });
  }
  return S.art;
}
