// 색 고르기 (SV 사각형 + 색조 + 헥스 코드) / 색 목록 편집 / 팔레트 모음(추가·수정·삭제) — 목업 Main 구조
import { h, hexToRgb, rgbToHex, rgbToHsv, hsvToRgb, normHex, clamp, load, save, colorName, luma } from './util.js';

let uid = 0;
const svg = (d, fill = true) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  if (fill) p.setAttribute('fill', 'currentColor');
  else { p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linejoin', 'round'); }
  s.append(p);
  return s;
};
export const ICON = {
  save: 'M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v5h8V3M7 21v-7h10v7',
  pen: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
  x: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
};
export { svg };

/** 포토샵식 색 고르기. onInput(hex). title: 「색상 N 고르기」 같은 제목 */
export function ColorPicker(onInput, opt = {}) {
  const id = 'cp' + ++uid;
  let H = 0, S = 0, V = 0;
  const titleTxt = h('span', {}, '색 고르기');
  const chip = h('span', { class: 'cp-chip', 'aria-hidden': 'true' });
  const sv = h('div', { class: 'cp-sv', tabindex: '0', role: 'slider', 'aria-label': '색상 영역에서 색 고르기 (방향키로 채도·밝기 조절)', 'aria-valuemin': '0', 'aria-valuemax': '100' });
  const svDot = h('span', { class: 'cp-sv-dot', 'aria-hidden': 'true' });
  sv.append(svDot);
  const hueOut = h('output', { class: 'out', for: id + 'h' });
  const hue = h('input', { type: 'range', min: '0', max: '359', step: '1', class: 'hue', id: id + 'h' });
  const hex = h('input', { type: 'text', class: 'cp-hex', id: id + 'x', maxlength: '7', spellcheck: 'false', autocomplete: 'off', 'aria-describedby': id + 'e' });
  const hexMsg = h('p', { class: 'cp-err', id: id + 'e' }, '#과 6자리로 적어요. 예: #2F45C5');
  const closeBtn = opt.onClose ? h('button', { type: 'button', class: 'btn btn-xs', 'aria-label': '색 고르기 닫기' }, '닫기') : null;
  if (closeBtn) closeBtn.addEventListener('click', () => opt.onClose());
  const root = h('div', { class: 'cp-block', id: id + 'box' },
    h('div', { class: 'cp-title' }, h('span', { class: 'cp-title-l' }, chip, titleTxt), closeBtn),
    sv,
    h('div', { class: 'lbl-row' }, h('label', { for: id + 'h', class: 'small-lbl', style: { margin: '0' } }, '색조'), hueOut),
    hue,
    h('div', { style: { marginTop: '16px' } },
      h('label', { for: id + 'x', class: 'small-lbl' }, '헥스 코드'), hex, hexMsg));

  const cur = () => { const [r, g, b] = hsvToRgb(H, S, V); return rgbToHex(r, g, b); };
  const paint = (keepHex) => {
    sv.style.background = `linear-gradient(to top,#000,rgba(0,0,0,0)),linear-gradient(to right,#fff,hsl(${H},100%,50%))`;
    svDot.style.left = S * 100 + '%';
    svDot.style.top = (1 - V) * 100 + '%';
    hue.value = Math.round(H);
    hueOut.textContent = Math.round(H) + '°';
    const c = cur();
    if (!keepHex) hex.value = c;
    chip.style.background = c;
    sv.setAttribute('aria-valuenow', Math.round(S * 100));
    sv.setAttribute('aria-valuetext', `채도 ${Math.round(S * 100)}%, 밝기 ${Math.round(V * 100)}% · ${colorName(c)} ${c}`);
  };
  const fire = () => onInput && onInput(cur());
  const set = (hx) => {
    const [r, g, b] = hexToRgb(hx);
    const [hh, s, v] = rgbToHsv(r, g, b);
    if (s > 0 && v > 0) H = hh;
    S = s; V = v;
    hex.removeAttribute('aria-invalid'); hexMsg.className = 'cp-err'; hexMsg.textContent = '#과 6자리로 적어요. 예: #2F45C5';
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
    if (!v) { hex.setAttribute('aria-invalid', 'true'); hexMsg.className = 'cp-err bad'; hexMsg.textContent = '✕ #과 6자리(0~9, A~F)로 적어 주세요. 예: #2F45C5'; return; }
    set(v); fire();
  };
  hex.addEventListener('change', commitHex);
  hex.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitHex(); } });
  return { el: root, id: id + 'box', set, get: cur, setTitle: (t) => { titleTxt.textContent = t; }, focus: () => sv.focus() };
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
    const item = { name: `내 색 ${this.counter}`, colors: colors.slice() };
    this.items.unshift(item);
    this.persist();
    return item;
  }
  remove(i) { const [x] = this.items.splice(i, 1); this.persist(); return x; }
  update(i, patch) { Object.assign(this.items[i], patch); this.persist(); }
  reset() { this.items = this.copyDefaults(); this.counter = 0; this.persist(); }
  isDefault() { return JSON.stringify(this.items) === JSON.stringify(this.copyDefaults()); }
}

const strip = (cols) => `linear-gradient(to right,${cols.map((c, i) => `${c} ${(i / cols.length) * 100}% ${((i + 1) / cols.length) * 100}%`).join(',')})`;

/**
 * 색 목록 편집기 (그라데이션 1~10 / 이펙트 1~8 공용)
 * opts: { title, itemWord, min, max, colors, onChange, store, storeTitle, saveLabel, tone, autoSort }
 */
export function ColorListEditor(opts) {
  const word = opts.itemWord || '색상';
  let colors = opts.colors.slice();
  let sel = 0;
  let managing = false;
  let renaming = -1;
  let autoSort = opts.autoSort ? load(opts.autoSort, true) : false;
  const tid = 'cl' + ++uid;

  let open = false;
  const picker = ColorPicker((hx) => { colors[sel] = hx; renderSwatches(); emit(); }, { onClose: () => closePicker(true) });
  picker.el.hidden = true;
  const openPicker = (i) => {
    sel = i; open = true; picker.el.hidden = false;
    picker.set(colors[i]); renderSwatches();
    picker.el.scrollIntoView({ block: 'nearest' });
  };
  function closePicker(refocus) {
    if (!open) return;
    open = false; picker.el.hidden = true; renderSwatches();
    if (refocus) swatches.children[sel]?.focus();
  }
  // 빈 곳을 누르면 접힌다
  document.addEventListener('pointerdown', (e) => {
    if (!open) return;
    if (picker.el.contains(e.target) || swatches.contains(e.target) || plus.contains(e.target) || minus.contains(e.target)) return;
    closePicker(false);
  }, true);
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape' && (picker.el.contains(document.activeElement) || swatches.contains(document.activeElement))) closePicker(true); });
  const saveBtn = h('button', { type: 'button', class: 'btn save-ico', 'aria-label': opts.saveLabel || '지금 색을 팔레트 모음에 저장' },
    svg(ICON.save, false), h('span', { class: 'm-lbl', 'aria-hidden': 'true' }, '저장'));
  const minus = h('button', { type: 'button', class: 'btn icon-btn', 'aria-label': `${word} 하나 줄이기` }, '−');
  const plus = h('button', { type: 'button', class: 'btn icon-btn', 'aria-label': `${word} 하나 늘리기` }, '+');
  const count = h('span', { class: 'cl-count', 'aria-live': 'polite' });
  const bar = h('div', { class: 'tone-bar', 'aria-hidden': 'true' });
  const swatches = h('div', { class: 'swatches', role: 'group', 'aria-labelledby': tid });
  const countHelp = h('p', { class: 'help' });
  const sec = h('section', { class: 'sec' },
    h('div', { class: 'cl-head' },
      h('div', { class: 'sec-title', id: tid }, opts.title),
      h('div', { class: 'cl-tools' },
        h('span', { class: 'tipwrap' }, saveBtn, h('span', { class: 'tip', role: 'tooltip' }, opts.saveLabel || '지금 색을 팔레트 모음에 저장')),
        minus, count, plus)),
    opts.tone ? h('div', {}, bar, h('div', { class: 'tone-ends', 'aria-hidden': 'true' }, h('span', {}, '어두운 곳'), h('span', {}, '밝은 곳'))) : bar,
    swatches, countHelp);
  if (opts.autoSort) {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = autoSort;
    cb.addEventListener('change', () => { autoSort = cb.checked; save(opts.autoSort, autoSort); if (autoSort) { sortNow(); renderSwatches(); emit(); } });
    sec.append(h('label', { class: 'check' }, cb, '밝기순으로 자동 정렬'));
  }
  sec.append(picker.el);

  // 팔레트 모음
  const st = opts.store;
  const manageBtn = h('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', style: { minWidth: '76px' } }, '수정');
  const list = h('ul', { class: 'pal-grid', 'aria-labelledby': tid + 'p' });
  const status = h('p', { class: 'status-line', role: 'status', 'aria-live': 'polite' });
  const resetBtn = h('button', { type: 'button', class: 'btn' }, '기본으로 되돌리기');
  sec.append(h('div', { class: 'cp-block' },
    h('div', { class: 'pal-head' }, h('div', { class: 'sec-title', id: tid + 'p' }, opts.storeTitle || '추천 팔레트'), manageBtn),
    list, status, h('div', { class: 'opts opts-auto', style: { marginTop: '8px' } }, resetBtn)));

  const say = (t, bad) => { status.style.color = bad ? 'var(--error)' : ''; status.textContent = ''; requestAnimationFrame(() => { status.textContent = t; }); };
  const sortNow = () => {
    const cur = colors[sel];
    colors.sort((a, b) => luma(a) - luma(b));
    sel = Math.max(0, colors.indexOf(cur));
  };
  function emit() { opts.onChange && opts.onChange(colors.slice()); }

  function renderSwatches() {
    swatches.textContent = '';
    colors.forEach((c, i) => {
      const isOpen = open && i === sel;
      const b = h('button', { type: 'button', class: 'sw', 'aria-expanded': String(isOpen), 'aria-controls': picker.id, 'aria-label': `${word} ${i + 1} ${c} 바꾸기`, style: { '--c': c } });
      b.addEventListener('click', () => { if (isOpen) closePicker(true); else openPicker(i); });
      swatches.append(b);
    });
    minus.disabled = colors.length <= opts.min;
    plus.disabled = colors.length >= opts.max;
    count.textContent = `${colors.length}개`;
    bar.style.background = strip(colors);
    picker.setTitle(`${word} ${sel + 1} 고르기`);
    countHelp.textContent = (opts.countHelp ? opts.countHelp(colors.length) : `${opts.min}~${opts.max}개까지 고를 수 있어요.`) + ' 바꿀 색을 누르면 색 고르기가 열려요.';
  }

  function renderList() {
    manageBtn.textContent = managing ? '수정 끝' : '수정';
    manageBtn.setAttribute('aria-pressed', String(managing));
    list.textContent = '';
    st.items.forEach((it, i) => {
      const apply = h('button', { type: 'button', class: 'pal-apply', 'aria-label': `${it.name} 적용 (${it.colors.length}색)` },
        h('span', { class: 'pal-strip', 'aria-hidden': 'true', style: { background: strip(it.colors) } }), it.name);
      apply.addEventListener('click', () => {
        colors = it.colors.slice(0, opts.max);
        while (colors.length < opts.min) colors.push('#FFFFFF');
        sel = 0; if (autoSort) sortNow();
        picker.set(colors[sel]); renderSwatches(); emit();
        say(`✓ 「${it.name}」을(를) 적용했어요.`);
      });
      const card = h('li', { class: 'pal-card' }, apply);
      if (managing) {
        const editing = renaming === i;
        const pen = h('button', { type: 'button', class: 'btn', 'aria-label': `${it.name} 수정`, 'aria-pressed': String(editing) }, svg(ICON.pen));
        const del = h('button', { type: 'button', class: 'btn btn-danger', 'aria-label': `${it.name} 삭제` }, svg(ICON.x));
        pen.addEventListener('click', () => { renaming = editing ? -1 : i; renderList(); });
        del.addEventListener('click', () => {
          const x = st.remove(i); if (renaming === i) renaming = -1; renderList();
          say(`✓ 「${x.name}」을(를) 지웠어요.`);
          (list.querySelector('button') || manageBtn).focus();
        });
        card.append(h('div', { class: 'pal-tools' }, pen, del));
        if (editing) {
          const inp = h('input', { type: 'text', maxlength: '12', value: it.name, 'aria-label': `${it.name} 이름 (12자까지)` });
          inp.addEventListener('change', () => { const nm = inp.value.trim().slice(0, 12) || it.name; st.update(i, { name: nm }); say(`✓ 이름을 「${nm}」(으)로 바꿨어요.`); });
          const over = h('button', { type: 'button', class: 'btn' }, '지금 색으로 덮어쓰기');
          over.addEventListener('click', () => { st.update(i, { colors: colors.slice() }); renderList(); say(`✓ 「${st.items[i].name}」을(를) 지금 색으로 덮어썼어요.`); });
          const done = h('button', { type: 'button', class: 'btn' }, '완료');
          done.addEventListener('click', () => { const nm = inp.value.trim().slice(0, 12) || it.name; st.update(i, { name: nm }); renaming = -1; renderList(); });
          inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done.click(); });
          card.append(h('div', { class: 'pal-edit' }, inp, over, done));
        }
      }
      list.append(card);
    });
    const full = st.items.length >= st.max;
    saveBtn.disabled = full;
    resetBtn.disabled = st.isDefault();
    if (full) say(`팔레트 모음이 가득 찼어요(최대 ${st.max}개). 「수정」에서 하나를 지우면 다시 저장할 수 있어요.`, true);
  }

  saveBtn.addEventListener('click', () => {
    const item = st.add(colors);
    if (!item) return;
    renderList();
    say(`✓ 「${item.name}」으로 맨 위에 저장했어요. 이름은 「수정」에서 바꿔요.`);
  });
  manageBtn.addEventListener('click', () => { managing = !managing; renaming = -1; renderList(); });
  resetBtn.addEventListener('click', () => { st.reset(); managing = false; renaming = -1; renderList(); say('✓ 처음 추천 목록으로 되돌렸어요.'); });
  plus.addEventListener('click', () => {
    if (colors.length >= opts.max) return;
    const at = open ? sel + 1 : colors.length;
    colors.splice(at, 0, colors[at - 1] || '#FFFFFF');
    emit(); openPicker(at);
  });
  minus.addEventListener('click', () => {
    if (colors.length <= opts.min) return;
    colors.splice(open ? sel : colors.length - 1, 1);
    sel = Math.min(sel, colors.length - 1);
    if (open) picker.set(colors[sel]);
    renderSwatches(); emit();
  });

  picker.set(colors[0] || '#000000');
  renderSwatches(); renderList();
  return {
    el: sec,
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
