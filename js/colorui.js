// 색 고르기 (SV 사각형 + 색상 슬라이더 + HEX) / 색 목록 편집 / 팔레트 모음(추가·수정·삭제)
import { h, hexToRgb, rgbToHex, rgbToHsv, hsvToRgb, normHex, clamp, load, save, colorName } from './util.js';

let uid = 0;

/** 포토샵식 색 고르기. onInput(hex) */
export function ColorPicker(onInput) {
  const id = 'cp' + ++uid;
  let H = 0, S = 0, V = 0;
  const sv = h('div', {
    class: 'cp-sv', tabindex: '0', role: 'slider', 'aria-label': '채도와 밝기 (방향키로 조절)',
    'aria-valuemin': '0', 'aria-valuemax': '100',
  });
  const svDot = h('span', { class: 'cp-sv-dot', 'aria-hidden': 'true' });
  sv.append(svDot);
  const hue = h('input', { type: 'range', min: '0', max: '359', class: 'cp-hue', 'aria-label': '색상', id: id + 'h' });
  const hex = h('input', { type: 'text', class: 'cp-hex', id: id + 'x', maxlength: '7', spellcheck: 'false', autocomplete: 'off', inputmode: 'text' });
  const hexErr = h('p', { class: 'cp-err', id: id + 'e', 'aria-live': 'polite' });
  const swatch = h('span', { class: 'cp-now', 'aria-hidden': 'true' });
  const root = h('div', { class: 'cp' },
    sv,
    h('div', { class: 'cp-row' },
      h('label', { class: 'sr-only', for: id + 'h' }, '색상'), hue),
    h('div', { class: 'cp-row' }, swatch,
      h('label', { for: id + 'x', class: 'cp-hex-label' }, 'HEX'), hex),
    hexErr);
  hex.setAttribute('aria-describedby', id + 'e');

  const cur = () => { const [r, g, b] = hsvToRgb(H, S, V); return rgbToHex(r, g, b); };
  const paint = (fromHex) => {
    sv.style.background = `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${H},100%,50%))`;
    svDot.style.left = S * 100 + '%';
    svDot.style.top = (1 - V) * 100 + '%';
    hue.value = Math.round(H);
    const c = cur();
    if (!fromHex) hex.value = c;
    swatch.style.background = c;
    sv.setAttribute('aria-valuenow', Math.round(S * 100));
    sv.setAttribute('aria-valuetext', `채도 ${Math.round(S * 100)}%, 밝기 ${Math.round(V * 100)}% · ${colorName(c)} ${c}`);
  };
  const fire = () => onInput && onInput(cur());
  const set = (hx) => {
    const [r, g, b] = hexToRgb(hx);
    const [hh, s, v] = rgbToHsv(r, g, b);
    if (s > 0 && v > 0) H = hh;
    S = s; V = v;
    hexErr.textContent = '';
    paint();
  };
  const fromPointer = (e) => {
    const rc = sv.getBoundingClientRect();
    S = clamp((e.clientX - rc.left) / rc.width, 0, 1);
    V = clamp(1 - (e.clientY - rc.top) / rc.height, 0, 1);
    paint(); fire();
  };
  sv.addEventListener('pointerdown', (e) => { sv.setPointerCapture(e.pointerId); fromPointer(e); sv.focus(); });
  sv.addEventListener('pointermove', (e) => { if (sv.hasPointerCapture(e.pointerId)) fromPointer(e); });
  sv.addEventListener('keydown', (e) => {
    const st = e.shiftKey ? 0.1 : 0.02;
    const k = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, st], ArrowDown: [0, -st] }[e.key];
    if (!k) return;
    e.preventDefault();
    S = clamp(S + k[0], 0, 1); V = clamp(V + k[1], 0, 1);
    paint(); fire();
  });
  hue.addEventListener('input', () => { H = +hue.value; paint(); fire(); });
  const commitHex = () => {
    const v = normHex(hex.value);
    if (!v) { hexErr.textContent = '#과 6자리(0~9, A~F)로 적어 주세요. 예: #2F45C5'; return; }
    set(v); fire();
  };
  hex.addEventListener('change', commitHex);
  hex.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitHex(); } });
  return { el: root, set, get: cur };
}

/** localStorage에 두는 팔레트 모음 */
export class PaletteStore {
  constructor(key, defaults, max = 30) {
    this.key = key; this.defaults = defaults; this.max = max;
    this.items = load(key, null) || this.copyDefaults();
    this.counter = load(key + '.n', 0);
  }
  copyDefaults() { return this.defaults.map((d) => ({ name: d.name, colors: d.colors.slice() })); }
  persist() { save(this.key, this.items); save(this.key + '.n', this.counter); }
  add(colors) {
    if (this.items.length >= this.max) return null;
    this.counter++;
    let name = `내 색 ${this.counter}`;
    const item = { name, colors: colors.slice() };
    this.items.unshift(item);
    this.persist();
    return item;
  }
  remove(i) { const [x] = this.items.splice(i, 1); this.persist(); return x; }
  update(i, patch) { Object.assign(this.items[i], patch); this.persist(); }
  reset() { this.items = this.copyDefaults(); this.counter = 0; this.persist(); }
}

/**
 * 색 목록 편집기 (그라데이션 1~10 / 이펙트 1~8 / 칸 고치기 색 등에서 재사용)
 * opts: { title, min, max, colors, onChange(colors), store?: PaletteStore, note? }
 */
export function ColorListEditor(opts) {
  const id = 'cl' + ++uid;
  let colors = opts.colors.slice();
  let sel = 0;
  let editing = false;
  let renaming = -1;

  const picker = ColorPicker((hx) => { colors[sel] = hx; renderSwatches(); emit(); });
  const saveBtn = opts.store ? h('button', { type: 'button', class: 'icon-btn save-btn', 'aria-label': '지금 색을 팔레트 모음에 저장', 'data-tip': '지금 색을 팔레트 모음에 저장' },
    h('span', { 'aria-hidden': 'true' }, '💾'), h('span', { class: 'save-label', 'aria-hidden': 'true' }, '저장')) : null;
  const swatches = h('div', { class: 'swatches', role: 'group', 'aria-label': `${opts.title} 목록` });
  const plus = h('button', { type: 'button', class: 'btn btn-sm', 'aria-label': '색 하나 더하기' }, '＋');
  const minus = h('button', { type: 'button', class: 'btn btn-sm', 'aria-label': '고른 색 빼기' }, '－');
  const countTxt = h('span', { class: 'muted' });
  const head = h('div', { class: 'cl-head' },
    h('h3', { class: 'cl-title', id: id + 't' }, opts.title),
    saveBtn);
  const root = h('div', { class: 'cl', role: 'group', 'aria-labelledby': id + 't' },
    head,
    opts.note ? h('p', { class: 'help' }, opts.note) : null,
    swatches,
    h('div', { class: 'cl-count' }, minus, plus, countTxt),
    picker.el);

  let listWrap, list, editBtn, resetBtn, status, fullMsg;
  if (opts.store) {
    list = h('ul', { class: 'pal-list', 'aria-label': '팔레트 모음' });
    editBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'aria-pressed': 'false' }, '수정');
    resetBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, '기본값으로 되돌리기');
    status = h('p', { class: 'status-ok', role: 'status', 'aria-live': 'polite' });
    fullMsg = h('p', { class: 'help', id: id + 'full' });
    listWrap = h('div', { class: 'pal' },
      h('div', { class: 'pal-head' }, h('h4', {}, '팔레트 모음'), h('div', { class: 'pal-actions' }, editBtn)),
      list, status, fullMsg, resetBtn);
    root.append(listWrap);
    saveBtn.addEventListener('click', () => {
      const item = opts.store.add(colors);
      if (!item) return;
      setStatus(`✓ 「${item.name}」으로 맨 위에 저장했어요. 이름은 「수정」에서 바꿔요.`);
      renderList();
    });
    editBtn.addEventListener('click', () => { editing = !editing; renaming = -1; renderList(); });
    resetBtn.addEventListener('click', () => { opts.store.reset(); editing = false; renaming = -1; setStatus('✓ 처음 추천 목록으로 되돌렸어요.'); renderList(); });
  }
  const setStatus = (t) => { status.textContent = ''; requestAnimationFrame(() => { status.textContent = t; }); };

  function emit() { opts.onChange && opts.onChange(colors.slice()); }

  function renderSwatches() {
    swatches.textContent = '';
    colors.forEach((c, i) => {
      const b = h('button', {
        type: 'button', class: 'sw', 'aria-pressed': String(i === sel),
        'aria-label': `${i + 1}번 색 ${colorName(c)} ${c}${i === sel ? ' (고르는 중)' : ''}`,
        style: { '--c': c },
      });
      b.addEventListener('click', () => { sel = i; picker.set(colors[i]); renderSwatches(); });
      swatches.append(b);
    });
    minus.disabled = colors.length <= opts.min;
    plus.disabled = colors.length >= opts.max;
    countTxt.textContent = `${colors.length}색 (${opts.min}~${opts.max})`;
  }

  function renderList() {
    if (!opts.store) return;
    const st = opts.store;
    editBtn.textContent = editing ? '수정 끝' : '수정';
    editBtn.setAttribute('aria-pressed', String(editing));
    list.textContent = '';
    st.items.forEach((it, i) => {
      const chips = h('span', { class: 'pal-chips', 'aria-hidden': 'true' }, it.colors.map((c) => h('span', { style: { background: c } })));
      const apply = h('button', { type: 'button', class: 'pal-apply', 'aria-label': `${it.name} 적용 (${it.colors.length}색)` },
        chips, h('span', { class: 'pal-name' }, it.name));
      apply.addEventListener('click', () => {
        colors = it.colors.slice(0, opts.max);
        while (colors.length < opts.min) colors.push('#FFFFFF');
        sel = 0; picker.set(colors[0]); renderSwatches(); emit();
        setStatus(`✓ 「${it.name}」을(를) 적용했어요.`);
      });
      const li = h('li', { class: 'pal-item' }, apply);
      if (editing) {
        if (renaming === i) {
          const inp = h('input', { type: 'text', maxlength: '12', value: it.name, 'aria-label': '팔레트 이름 (12자까지)', class: 'pal-rename' });
          const ok = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, '이름 저장');
          const over = h('button', { type: 'button', class: 'btn btn-sm' }, '현재 색으로 덮어쓰기');
          const cancel = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, '취소');
          ok.addEventListener('click', () => {
            const nm = inp.value.trim().slice(0, 12) || it.name;
            st.update(i, { name: nm }); renaming = -1; renderList(); setStatus(`✓ 이름을 「${nm}」(으)로 바꿨어요.`);
          });
          inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') cancel.click(); });
          over.addEventListener('click', () => { st.update(i, { colors: colors.slice() }); renaming = -1; renderList(); setStatus(`✓ 「${it.name}」을(를) 지금 색으로 덮어썼어요.`); });
          cancel.addEventListener('click', () => { renaming = -1; renderList(); });
          li.append(h('div', { class: 'pal-edit' }, inp, h('div', { class: 'row-wrap' }, ok, over, cancel)));
          setTimeout(() => inp.focus(), 0);
        } else {
          const ed = h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${it.name} 수정` }, '✎');
          const del = h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': `${it.name} 삭제` }, '✕');
          ed.addEventListener('click', () => { renaming = i; renderList(); });
          del.addEventListener('click', () => { const x = st.remove(i); renderList(); setStatus(`✓ 「${x.name}」을(를) 지웠어요.`); (list.querySelector('button') || editBtn).focus(); });
          li.append(h('span', { class: 'pal-tools' }, ed, del));
        }
      }
      list.append(li);
    });
    const full = st.items.length >= st.max;
    saveBtn.disabled = full;
    fullMsg.textContent = full ? `팔레트 모음이 가득 찼어요(최대 ${st.max}개). 「수정」에서 하나를 지우면 다시 저장할 수 있어요.` : '';
  }

  plus.addEventListener('click', () => {
    if (colors.length >= opts.max) return;
    colors.splice(sel + 1, 0, colors[sel] || '#FFFFFF'); sel++;
    picker.set(colors[sel]); renderSwatches(); emit();
  });
  minus.addEventListener('click', () => {
    if (colors.length <= opts.min) return;
    colors.splice(sel, 1); sel = Math.min(sel, colors.length - 1);
    picker.set(colors[sel]); renderSwatches(); emit();
  });

  picker.set(colors[0] || '#000000');
  renderSwatches(); renderList();
  return {
    el: root,
    setColors(c) { colors = c.slice(); sel = Math.min(sel, colors.length - 1); picker.set(colors[sel]); renderSwatches(); },
    getColors: () => colors.slice(),
  };
}

export const DEFAULT_PALETTES = [
  { name: '클래식 흑백', colors: ['#111111', '#5E5E5E', '#B5B5B5', '#F4F4F0'] },
  { name: '게임보이', colors: ['#0F380F', '#306230', '#8BAC0F', '#9BBC0F'] },
  { name: '네이비+크림', colors: ['#14182B', '#5A6B8C', '#B8C2D6', '#F1EBD8'] },
  { name: '복숭아', colors: ['#3B1F2B', '#B5495B', '#F2A07B', '#FFE8C7'] },
  { name: '세피아', colors: ['#2B1B10', '#7A4E2D', '#C79A6B', '#F3E3C3'] },
  { name: '사이버펑크', colors: ['#0B0221', '#3A0CA3', '#F72585', '#4CC9F0', '#F1FAEE'] },
  { name: '노을', colors: ['#1B1B3A', '#693668', '#C74B50', '#F4A259', '#FFE9B0'] },
  { name: '숲', colors: ['#0B2B1A', '#1F5F3A', '#4C9A5F', '#A8D08D', '#F2F7D2'] },
  { name: '바다', colors: ['#03045E', '#0077B6', '#00B4D8', '#90E0EF', '#CAF0F8'] },
  { name: '라벤더', colors: ['#2D1E5F', '#6B4FA3', '#B39DDB', '#E8DFF7'] },
  { name: '파스텔', colors: ['#5C5470', '#B8B5FF', '#FFB4D2', '#FFE6A7', '#C9F4DE'] },
  { name: 'CRT 그린', colors: ['#04140A', '#0F5A2B', '#33FF77'] },
  { name: '신문 1색', colors: ['#1A1A1A'] },
  { name: '레트로 10색', colors: ['#000000', '#1D2B53', '#7E2553', '#008751', '#AB5236', '#5F574F', '#29ADFF', '#C2C3C7', '#FFEC27', '#FFF1E8'] },
];

export const FX_PALETTES = {
  snow: [{ name: '눈 기본', colors: ['#FFFFFF', '#DCEBFF'] }, { name: '푸른 눈', colors: ['#FFFFFF', '#B9D7FF', '#7FA8E8'] }, { name: '하얀 눈', colors: ['#FFFFFF'] }],
  leaf: [{ name: '가을 잎', colors: ['#C8742B', '#8A5A22', '#B33A2E', '#D9A441'] }, { name: '초록 잎', colors: ['#3E7D3A', '#6FA34A', '#A8C96B'] }, { name: '노란 잎', colors: ['#E3B23C', '#D9A441', '#F2D57E'] }],
  petal: [{ name: '벚꽃', colors: ['#F4A7B9', '#FBD3DD', '#E88FA6'] }, { name: '흰 꽃잎', colors: ['#FFFFFF', '#FBEFF2'] }, { name: '진달래', colors: ['#D9468A', '#EE7EB0', '#F7B8D3'] }],
  rain: [{ name: '비 기본', colors: ['#9DB8E8', '#6F93D6'] }, { name: '밤비', colors: ['#5C6F99', '#3E4C70'] }, { name: '은빛 비', colors: ['#D5DEEA', '#AAB8CC'] }],
  firefly: [{ name: '반딧불이', colors: ['#F7E96B', '#C9F27A'] }, { name: '초록 불빛', colors: ['#9CF27A', '#5BDB6A'] }, { name: '주황 불빛', colors: ['#FFD27A', '#FFAE4C'] }],
  star: [{ name: '별빛', colors: ['#FFFFFF', '#FFF3B0'] }, { name: '푸른 별', colors: ['#FFFFFF', '#BFD9FF'] }, { name: '금빛 별', colors: ['#FFE38A', '#FFC94A'] }],
  ember: [{ name: '불씨', colors: ['#FF8A2B', '#FFC857', '#E5532D'] }, { name: '푸른 불꽃', colors: ['#6FD3FF', '#C1F0FF', '#3B8BEB'] }, { name: '보랏빛 불씨', colors: ['#C77DFF', '#E0AAFF', '#9D4EDD'] }],
  dust: [{ name: '빛 가루', colors: ['#FFF1C9', '#FFE08A'] }, { name: '은빛 가루', colors: ['#FFFFFF', '#E3E8F2'] }, { name: '분홍 가루', colors: ['#FFD6E8', '#FFB3D1'] }],
};
