// 공통 도구: DOM, 색, 저장소, 알림, 파일 저장
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const frac = (x) => x - Math.floor(x);

// ---------- 색 ----------
export function hexToRgb(hex) {
  let s = hex.replace('#', '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  const n = parseInt(s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
export function normHex(s) {
  if (typeof s !== 'string') return null;
  s = s.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) s = s.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(s)) return null;
  return '#' + s.toUpperCase();
}
/** color-mix(in srgb, a p%, b) */
export function mix(a, p, b) {
  const A = hexToRgb(a), B = hexToRgb(b), t = p / 100;
  return rgbToHex(A[0] * t + B[0] * (1 - t), A[1] * t + B[1] * (1 - t), A[2] * t + B[2] * (1 - t));
}
export function luma(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hh = 0;
  if (d) {
    if (mx === r) hh = ((g - b) / d) % 6;
    else if (mx === g) hh = (b - r) / d + 2;
    else hh = (r - g) / d + 4;
    hh *= 60; if (hh < 0) hh += 360;
  }
  return [hh, mx ? d / mx : 0, mx];
}
export function hsvToRgb(hh, s, v) {
  const c = v * s, x = c * (1 - Math.abs(((hh / 60) % 2) - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
export const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
/** 사람이 읽기 쉬운 색 이름 */
export function colorName(hex) {
  const [r, g, b] = hexToRgb(hex);
  const [hh, s, v] = rgbToHsv(r, g, b);
  const L = luma(hex);
  if (s < 0.12 || v < 0.08) {
    if (L < 0.1) return '검정';
    if (L > 0.92) return '흰색';
    if (L < 0.35) return '진한 회색';
    if (L > 0.7) return '연한 회색';
    return '회색';
  }
  let base;
  if (hh < 12 || hh >= 345) base = '빨강';
  else if (hh < 40) base = v < 0.65 || (s > 0.4 && v < 0.75) ? '갈색' : '주황';
  else if (hh < 65) base = v < 0.6 ? '황토' : (s < 0.35 ? '베이지' : '노랑');
  else if (hh < 90) base = '연두';
  else if (hh < 155) base = '초록';
  else if (hh < 185) base = '청록';
  else if (hh < 210) base = '하늘';
  else if (hh < 250) base = '파랑';
  else if (hh < 285) base = '보라';
  else if (hh < 320) base = '자주';
  else base = '분홍';
  if (base === '빨강' && s < 0.5 && v > 0.8) base = '분홍';
  let pre = '';
  if (v < 0.35) pre = '아주 어두운 ';
  else if (v < 0.6) pre = '어두운 ';
  else if (s < 0.3 && v > 0.85) pre = '연한 ';
  else if (s < 0.55 && v > 0.8) pre = '밝은 ';
  return pre + base;
}

// ---------- 저장소 ----------
export function load(key, def) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? def : JSON.parse(v);
  } catch { return def; }
}
export function save(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; }
}

// ---------- 알림 (role=status) ----------
let toastTimer;
export function toast(msg, type = 'ok') {
  const el = document.getElementById('toast');
  const icon = { ok: '✓', warn: '⚠', err: '✕' }[type] || '';
  el.className = 'toast show ' + type;
  el.textContent = '';
  // 같은 문구가 반복돼도 읽히도록 비웠다가 다시 넣는다
  requestAnimationFrame(() => { el.textContent = `${icon} ${msg}`; });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 5000);
}

// ---------- 파일 ----------
export function safeName(s, fallback = 'pixel') {
  const out = String(s || '').replace(/\.[a-z0-9]+$/i, '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60);
  return out || fallback;
}
export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const canvasBlob = (cv, type = 'image/png', q) => new Promise((res) => cv.toBlob(res, type, q));
export const nextFrame = () => new Promise((r) => setTimeout(r, 0));

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** 버튼을 작업 중 상태로 만든다 */
export async function busy(btn, fn) {
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  btn.disabled = true;
  try { return await fn(); }
  finally { btn.removeAttribute('aria-busy'); btn.disabled = false; }
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 분절 버튼(aria-pressed) 묶음 */
export function segmented(container, value, onChange) {
  const btns = $$('button[data-v]', container);
  const set = (v) => btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
  set(value);
  btns.forEach((b) => b.addEventListener('click', () => { set(b.dataset.v); onChange(b.dataset.v); }));
  return set;
}

/** 탭(role=tablist) 키보드 이동 포함 */
export function tabs(list, onSelect) {
  const tabsEls = $$('[role=tab]', list);
  const select = (t, focus) => {
    tabsEls.forEach((x) => {
      const on = x === t;
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      const p = document.getElementById(x.getAttribute('aria-controls'));
      if (p) p.hidden = !on;
    });
    if (focus) t.focus();
    onSelect && onSelect(t.dataset.v, t);
  };
  tabsEls.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      let j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % tabsEls.length;
      if (e.key === 'ArrowLeft') j = (i - 1 + tabsEls.length) % tabsEls.length;
      if (e.key === 'Home') j = 0;
      if (e.key === 'End') j = tabsEls.length - 1;
      if (j != null) { e.preventDefault(); select(tabsEls[j], true); }
    });
  });
  return { select: (v) => select(tabsEls.find((t) => t.dataset.v === v) || tabsEls[0]) };
}
