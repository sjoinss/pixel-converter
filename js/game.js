// ⑤ 게임: 준비 → 번호 색칠 → 완성(타임랩스 GIF). 변환(③)된 그림을 그대로 쓴다. 이펙트 없음.
import { $, h, clamp, toast, segmented, colorName, luma, download, canvasBlob, busy, makeCanvas, load, save, nextFrame } from './util.js';
import { S } from './state.js';
import { compact, sortByLuma } from './engine.js';
import { drawCell as drawTexCell, effectiveTexture, MIN_TEXTURE_CELL, TEXTURES } from './texture.js';
import { GifWriter, PaletteMapper } from './gif.js';
import { attachZoom } from './zoom.js';

const MAX_UNDO = 30;
let ctx0;
let G = null;
let gcs = 24;
let texture = load('pixel.ui.texture', 'basic');
let hintsChoice = +load('pixel.ui.hints', 3);
let showNum = load('pixel.ui.shownum', true);
let ghost = false;
let mode = 'tap';
let cursor = { x: 0, y: 0 }, showCursor = false;
let timer = 0;
let sub = 'level';
const cv = $('#g-cv');
let setTexA, setTexB, setMode;

const difficulty = (n) => (n <= 300 ? '쉬움' : n <= 1200 ? '보통' : '어려움');
const fmtTime = (s) => { s = Math.floor(s); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const fmtTimeKo = (s) => { s = Math.floor(s); const m = Math.floor(s / 60); return m ? `${m}분 ${s % 60}초` : `${s}초`; };

export function init(c) {
  ctx0 = c;
  segmented($('#lv-hints'), hintsChoice, (v) => { hintsChoice = +v; save('pixel.ui.hints', hintsChoice); if (sub === 'level') renderLevel(); });
  const num = $('#lv-num'); num.checked = showNum;
  num.addEventListener('change', () => { showNum = num.checked; save('pixel.ui.shownum', showNum); if (G) draw(); if (sub === 'level') renderLevel(); });
  $('#lv-start').addEventListener('click', () => { if (!G || G.done) newGame(); show('play'); });
  const setModeA = segmented($('#g-mode'), mode, (v) => pickMode(v));
  const mModes = [...document.querySelectorAll('#g-play .m-bar [data-mode]')];
  mModes.forEach((b) => b.addEventListener('click', () => pickMode(b.dataset.mode)));
  setMode = (v) => { setModeA(v); mModes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === v))); };
  function pickMode(v) {
    if (v === 'wand' && G.wandLeft <= 0) { setMode('tap'); msg('이어 칠하기를 다 썼어요. 한 칸씩 칠해 주세요.', true); return; }
    mode = v; setMode(v);
    msg(v === 'wand' ? `이어 칠하기: 칸을 누르면 같은 번호로 이어진 칸을 한꺼번에 칠해요 (남은 ${G.wandLeft}번).` : '한 칸씩 칠해요. 끌어서 여러 칸을 칠할 수도 있어요.');
  }
  document.querySelector('#g-play .m-bar [data-act=hint]').addEventListener('click', () => hint());
  document.querySelector('#g-play .m-bar [data-act=undo]').addEventListener('click', () => undo());
  const onTex = (v) => { texture = v; save('pixel.ui.texture', v); setTexA(v); setTexB(v); if (sub === 'play') draw(); if (sub === 'done') renderDone(); texNote(); };
  setTexA = segmented($('#g-tex'), texture, onTex);
  setTexB = segmented($('#dn-tex'), texture, onTex);
  $('#g-zin').addEventListener('click', () => zoom(1));
  $('#g-zout').addEventListener('click', () => zoom(-1));
  $('#g-ghost').addEventListener('change', (e) => { ghost = e.currentTarget.checked; draw(); msg(ghost ? '완성 모습을 흐리게 보여 줘요.' : '완성 모습 흐리게 보기를 껐어요.'); });
  $('#g-hint').addEventListener('click', hint);
  $('#g-undo').addEventListener('click', undo);
  $('#g-back').addEventListener('click', () => show('level'));
  // 중간 저장 / 불러오기
  $('#g-save').addEventListener('click', saveGame);
  const loadPref = () => loadGame(savedData('manual') ? 'manual' : undefined);
  $('#g-load').addEventListener('click', loadPref);
  document.querySelector('#g-play .m-bar [data-act=save]').addEventListener('click', saveGame);
  document.querySelector('#g-play .m-bar [data-act=load]').addEventListener('click', loadPref);
  renderSaved();
  // 모바일 아래 메뉴: 접으면 색 번호만 보인다
  const fold = $('#m-game-fold');
  const setFold = (openNow) => {
    fold.setAttribute('aria-expanded', String(openNow));
    fold.setAttribute('aria-label', openNow ? '도구 메뉴 접기' : '도구 메뉴 펼치기');
    $('#m-game-more').hidden = !openNow;
    save('pixel.ui.mGameOpen', openNow);
  };
  fold.addEventListener('click', () => setFold(fold.getAttribute('aria-expanded') !== 'true'));
  setFold(load('pixel.ui.mGameOpen', false));
  $('#dn-again').addEventListener('click', () => { newGame(); show('play'); });
  $('#dn-level').addEventListener('click', () => { if (S.art) G = null; show('level'); });
  $('#dn-png').addEventListener('click', (e) => busy(e.currentTarget, savePng));
  $('#dn-gif').addEventListener('click', (e) => busy(e.currentTarget, saveGif));
  segmented($('#dn-len'), load('pixel.ui.tlLen', 5), (v) => save('pixel.ui.tlLen', +v));
  segmented($('#dn-size'), load('pixel.ui.tlSize', 2), (v) => { save('pixel.ui.tlSize', +v); sizeInfo(); });

  // 두 손가락으로 확대·축소, 한 손가락으로 끌어 이동, Ctrl+휠
  const zs = attachZoom($('#g-wrap'), cv, { get: () => gcs, set: (n) => { gcs = n; draw(); texNote(); }, min: 6, max: 64 });
  for (const [sel, d] of [['#gm-zout', -1], ['#gm-zin', 1]]) $(sel).addEventListener('click', () => zoom(d));
  // 입력: 마우스·펜은 끌어 칠하기, 터치는 탭(끌면 화면 이동)
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    if (!G) return;
    showCursor = false;
    const c = cellAt(e); if (!c) return;
    if (e.pointerType === 'touch') { drag = { touch: true, x: e.clientX, y: e.clientY, c }; return; }
    cv.setPointerCapture(e.pointerId);
    drag = { action: [] };
    tapCell(c.x, c.y, drag.action, true);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || drag.touch || mode !== 'tap' || !cv.hasPointerCapture(e.pointerId)) return;
    const c = cellAt(e); if (c) tapCell(c.x, c.y, drag.action, false);
  });
  cv.addEventListener('pointerup', (e) => {
    if (!drag) return;
    if (drag.touch) {
      if (!zs.multi && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 10) { const a = []; tapCell(drag.c.x, drag.c.y, a, true); commit(a); }
    } else commit(drag.action);
    drag = null;
  });
  cv.addEventListener('pointercancel', () => { if (drag && !drag.touch) commit(drag.action); drag = null; });
  cv.addEventListener('keydown', (e) => {
    if (!G) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) {
      e.preventDefault(); showCursor = true;
      cursor.x = clamp(cursor.x + d[0], 0, G.w - 1); cursor.y = clamp(cursor.y + d[1], 0, G.h - 1);
      draw(); scrollToCell(cursor.x, cursor.y);
      const i = cursor.y * G.w + cursor.x;
      msg(`${cursor.x + 1}열 ${cursor.y + 1}행: ${G.art.idx[i] + 1}번 칸${G.painted[i] ? ' (칠함)' : ''}`);
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault(); showCursor = true;
      const a = []; tapCell(cursor.x, cursor.y, a, true); commit(a);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    else if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey) { const k = +e.key - 1; if (k < G.art.pal.length) selectColor(k); }
  });
  cv.addEventListener('focus', () => { showCursor = true; draw(); });
  cv.addEventListener('blur', () => { showCursor = false; draw(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { autoSaveNow(); pauseTimer(); } else if (S.step === 5 && sub === 'play') startTimer(); });
  window.addEventListener('pagehide', autoSaveNow);
}

function msg(t, warn = false) {
  const el = $('#g-msg');
  el.classList.toggle('bad', warn);
  el.textContent = t;
  const m = $('#g-msg-m'); m.textContent = t; m.classList.toggle('err', warn);
}

function gameArt() { return sortByLuma(compact(S.art)); }

export const hasGame = () => !!G;
export function enter(want) {
  if (!S.art && !G) return;
  if (G && !G.fromSave && G.ver !== S.artVer) {
    if (!G.done && G.order.length) toast('그림이 바뀌어서 진행 중이던 게임을 새로 시작해요.', 'warn');
    G = null;
  }
  show(want || (G && G.done ? 'done' : 'level'));
}

function show(which) {
  sub = which;
  $('#g-level').hidden = which !== 'level';
  $('#g-play').hidden = which !== 'play';
  $('#g-done').hidden = which !== 'done';
  if (which !== 'play') { autoSaveNow(); pauseTimer(); }
  if (which === 'level') renderLevel();
  if (which === 'play') { fitZoom(); renderPal(); draw(); updateProgress(); startTimer(); texNote(); setTimeout(() => cv.focus({ preventScroll: true }), 0); }
  if (which === 'done') { renderDone(); setTimeout(() => $('#done-h').focus(), 0); }
}

function renderLevel() {
  const art = G && (!G.done || !S.art) ? G.art : gameArt();
  renderSaved();
  const n = art.w * art.h;
  const k = clamp(Math.floor(480 / Math.max(art.w, art.h)), 1, 24);
  const lv = $('#lv-cv');
  lv.width = art.w * k; lv.height = art.h * k;
  const c = lv.getContext('2d');
  for (let i = 0; i < n; i++) { c.fillStyle = art.pal[art.idx[i]]; c.fillRect((i % art.w) * k, Math.floor(i / art.w) * k, k, k); }
  const est = Math.max(1, Math.round((n * 1.1) / 60));
  const f = $('#lv-facts'); f.textContent = '';
  const add = (dt, dd) => f.append(h('dt', {}, dt), h('dd', {}, dd));
  add('칸 수', `${art.w} × ${art.h} = ${n.toLocaleString('ko-KR')}칸`);
  add('색 수', `${art.pal.length}색`);
  add('난이도', `${difficulty(n)} (칸 수로 자동)`);
  add('예상 시간', `약 ${est}분`);
  $('#lv-summary').textContent = `${art.w}×${art.h}칸 · ${art.pal.length}색 · 난이도 ${difficulty(n)} · 힌트 ${hintsChoice ? hintsChoice + '번' : '없음'} · 번호 ${showNum ? '보임' : '숨김'}`;
  const resume = $('#lv-resume');
  let restart = $('#lv-restart');
  if (G && !G.done && G.order.length) {
    resume.textContent = `진행 중인 게임이 있어요 (${Math.floor((G.order.length / G.n) * 100)}%).`;
    $('#lv-start').textContent = '이어서 하기 →';
    if (!restart) {
      restart = h('button', { type: 'button', class: 'btn btn-block', id: 'lv-restart' }, '처음부터 새로 시작');
      restart.addEventListener('click', () => { newGame(); show('play'); });
      $('#lv-start').after(restart);
    }
    restart.hidden = false;
  } else {
    resume.textContent = '';
    $('#lv-start').textContent = '시작하기 →';
    if (restart) restart.hidden = true;
  }
}

function newGame() {
  // 불러온 게임만 있고 변환한 그림이 없으면 그 그림으로 새로 시작
  const art = !S.art && G ? G.art : gameArt();
  const fromSave = !S.art && !!G;
  const n = art.w * art.h;
  const left = new Array(art.pal.length).fill(0);
  for (const p of art.idx) left[p]++;
  G = {
    ver: S.artVer, art, w: art.w, h: art.h, n,
    painted: new Uint8Array(n), order: [], undo: [], left,
    sel: 0, wandLeft: 3, hints: hintsChoice, hintsUsed: 0, hintCell: -1, wandUsed: 0,
    elapsed: 0, started: 0, done: false, lastPctSaid: 0, fromSave,
  };
  mode = 'tap'; setMode('tap');
  cursor = { x: 0, y: 0 };
  gcs = 0;
}

function fitZoom() {
  if (gcs) return;
  const fitK = Math.min(($('#g-wrap').parentElement.clientWidth - 18) / G.w, (window.innerWidth <= 760 ? 282 : 542) / G.h);
  gcs = clamp(Math.floor(fitK), 8, 40);
}
function zoom(d) {
  const steps = [6, 8, 10, 13, 16, 20, 24, 28, 32, 40, 48, 56, 64];
  let i = steps.findIndex((s) => s >= gcs); if (i < 0) i = steps.length - 1;
  gcs = steps[clamp(i + d, 0, steps.length - 1)];
  draw(); texNote(); msg(`칸 크기 ${gcs}px`);
}
const TEX_HELP = { gem: '칠한 칸이 반짝이는 보석처럼 보여요.', thread: '칠한 칸이 십자수 실(✕)처럼 보여요.', basic: '칠한 칸이 단색 네모로 보여요.' };
function texNote() {
  const small = texture !== 'basic' && gcs < MIN_TEXTURE_CELL;
  $('#g-tex-note').textContent = TEX_HELP[texture] + (small ? ' 칸이 작아서 지금은 기본으로 보여요. ＋ 크게를 누르면 질감이 보여요.' : '');
  $('#dn-tex-note').textContent = TEX_HELP[texture];
}

function startTimer() {
  if (!G || G.done || timer) return;
  G.started = performance.now();
  timer = setInterval(() => { $('#g-time').textContent = fmtTime(elapsed()); }, 1000);
}
function pauseTimer() {
  if (!timer || !G) return;
  G.elapsed = elapsed(); G.started = 0;
  clearInterval(timer); timer = 0;
}
const elapsed = () => G.elapsed + (G.started ? (performance.now() - G.started) / 1000 : 0);

function cellAt(e) {
  const r = cv.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) / r.width) * G.w);
  const y = Math.floor(((e.clientY - r.top) / r.height) * G.h);
  return x < 0 || y < 0 || x >= G.w || y >= G.h ? null : { x, y };
}
function scrollToCell(x, y) {
  const w = $('#g-wrap');
  const px = x * gcs + cv.offsetLeft, py = y * gcs + cv.offsetTop;
  if (px < w.scrollLeft || px + gcs > w.scrollLeft + w.clientWidth) w.scrollLeft = px - w.clientWidth / 2;
  if (py < w.scrollTop || py + gcs > w.scrollTop + w.clientHeight) w.scrollTop = py - w.clientHeight / 2;
}

function paint(i, action) {
  if (G.painted[i]) return;
  G.painted[i] = 1; G.order.push(i); action.push(i);
  G.left[G.art.idx[i]]--;
  if (G.hintCell === i) G.hintCell = -1;
}
function tapCell(x, y, action, first) {
  const i = y * G.w + x, want = G.art.idx[i];
  cursor = { x, y };
  if (G.painted[i]) { if (first) msg('이미 칠한 칸이에요.'); return; }
  if (want !== G.sel) { if (first) msg(`이 칸은 ${want + 1}번 색이에요. 지금 고른 색은 ${G.sel + 1}번이에요.`, true); return; }
  if (mode === 'wand' && first) {
    const st = [i]; const seen = new Uint8Array(G.n); seen[i] = 1;
    while (st.length) {
      const p = st.pop(); paint(p, action);
      const px = p % G.w, py = (p / G.w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = px + dx, ny = py + dy; if (nx < 0 || ny < 0 || nx >= G.w || ny >= G.h) continue;
        const q = ny * G.w + nx; if (!seen[q] && !G.painted[q] && G.art.idx[q] === want) { seen[q] = 1; st.push(q); }
      }
    }
    G.wandLeft--; G.wandUsed++;
    action.wand = true;
    msg(`이어진 ${action.length}칸을 한꺼번에 칠했어요. 이어 칠하기 ${G.wandLeft}번 남았어요.`);
    if (G.wandLeft <= 0) { mode = 'tap'; setMode('tap'); }
    draw();
    return;
  }
  if (mode === 'wand') return;
  paint(i, action);
  drawOne(i);
  if (showCursor) draw();
}
function commit(action) {
  if (!action.length) return;
  G.undo.push(action);
  if (G.undo.length > MAX_UNDO) G.undo.shift();
  renderPal(); updateProgress();
  if (G.left[G.sel] === 0) {
    const next = G.left.findIndex((v) => v > 0);
    msg(`✓ ${G.sel + 1}번 색을 다 칠했어요!${next >= 0 ? ` ${next + 1}번 색으로 넘어가요.` : ''}`);
    if (next >= 0) selectColor(next, true);
  }
  if (G.order.length === G.n) finish(); else autoSave();
}
function undo() {
  if (!G || !G.undo.length) { msg('되돌릴 게 없어요.'); return; }
  autoSave();
  const a = G.undo.pop();
  for (const i of a) { G.painted[i] = 0; G.left[G.art.idx[i]]++; }
  G.order.length -= a.length;
  if (a.wand) { G.wandLeft++; G.wandUsed--; }
  draw(); renderPal(); updateProgress();
  msg(`${a.length}칸을 되돌렸어요.`);
}
function hint() {
  if (!G) return;
  if (G.hints <= 0) { msg('힌트를 다 썼어요.', true); return; }
  let target = G.left[G.sel] > 0 ? G.sel : G.left.findIndex((v) => v > 0);
  if (target < 0) return;
  if (target !== G.sel) selectColor(target, true);
  // 화면 가운데에서 가장 가까운 칸
  const w = $('#g-wrap');
  const cx = (w.scrollLeft + w.clientWidth / 2 - cv.offsetLeft) / gcs, cy = (w.scrollTop + w.clientHeight / 2 - cv.offsetTop) / gcs;
  let best = -1, bd = Infinity;
  for (let i = 0; i < G.n; i++) if (!G.painted[i] && G.art.idx[i] === target) {
    const d = (i % G.w - cx) ** 2 + (((i / G.w) | 0) - cy) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  G.hintCell = best; G.hints--; G.hintsUsed++;
  const x = best % G.w, y = (best / G.w) | 0;
  cursor = { x, y };
  draw(); scrollToCell(x, y); renderPal();
  msg(`힌트: 빨간 테두리 칸(${x + 1}열 ${y + 1}행)을 ${target + 1}번 색으로 칠해 보세요. 힌트 ${G.hints}번 남았어요.`);
}
function selectColor(k, quiet) {
  G.sel = k; renderPal(); draw();
  if (!quiet) msg(`${k + 1}번 색(${colorName(G.art.pal[k])})을 골랐어요. ${G.left[k]}칸 남았어요.`);
}

function renderPal() {
  const box = $('#g-pal'), mbox = $('#m-g-pal');
  box.textContent = ''; mbox.textContent = '';
  G.art.pal.forEach((hx, k) => {
    const doneC = G.left[k] === 0, on = k === G.sel;
    const lab = `${k + 1}번 ${colorName(hx)}${doneC ? ' 완료' : `, ${G.left[k]}칸 남음`}`;
    const fg = luma(hx) > 0.55 ? '#1D2433' : '#FFFFFF';
    const b = h('button', { type: 'button', class: 'col-btn g' + (doneC ? ' done' : ''), 'aria-pressed': String(on), 'aria-label': lab, disabled: doneC },
      h('span', { class: 'chip', 'aria-hidden': 'true', style: { background: hx, color: fg } }, String(k + 1)),
      h('span', { 'aria-hidden': 'true' }, doneC ? '✓ 완료' : `${G.left[k]}칸 남음`));
    b.addEventListener('click', () => selectColor(k));
    box.append(b);
    const m = h('button', { type: 'button', class: 'm-sw', 'aria-pressed': String(on), 'aria-label': lab, disabled: doneC, style: { background: hx, color: fg } }, doneC ? '✓' : String(k + 1));
    m.addEventListener('click', () => selectColor(k));
    mbox.append(m);
  });
  $('#g-wand-n').textContent = `남은 횟수 ${G.wandLeft}번`;
  $('#g-mode [data-v=wand]').disabled = G.wandLeft <= 0;
  document.querySelector('#g-play .m-bar [data-mode=wand]').disabled = G.wandLeft <= 0;
  document.querySelector('#g-play .m-bar [data-mode=wand]').textContent = `이어 칠하기 ${G.wandLeft}`;
  $('#g-hint-n').textContent = `${G.hints}번`;
  document.querySelector('#g-play .m-hint-n').textContent = String(G.hints);
  $('#g-hint').disabled = G.hints <= 0;
  document.querySelector('#g-play .m-bar [data-act=hint]').disabled = G.hints <= 0;
  $('#g-undo').disabled = !G.undo.length;
  document.querySelector('#g-play .m-bar [data-act=undo]').disabled = !G.undo.length;
  $('#g-sub').textContent = `${G.w} × ${G.h}칸 · ${G.art.pal.length}색`;
}
function updateProgress() {
  const pct = Math.floor((G.order.length / G.n) * 100);
  $('#g-pbar').setAttribute('aria-valuenow', String(pct));
  $('#g-bar').style.width = pct + '%';
  $('#g-filled').textContent = `${G.order.length.toLocaleString('ko-KR')} / ${G.n.toLocaleString('ko-KR')}칸 채움 · ${pct}%`;
  $('#g-time').textContent = fmtTime(elapsed());
  const step = Math.floor(pct / 10) * 10;
  if (step > G.lastPctSaid && step < 100) { G.lastPctSaid = step; toast(`${step}% 칠했어요.`); }
}

function drawOne(i) {
  const c = cv.getContext('2d');
  const x = (i % G.w) * gcs, y = Math.floor(i / G.w) * gcs;
  cellAt2(c, i, x, y);
}
function cellAt2(c, i, x, y) {
  const p = G.art.idx[i], hex = G.art.pal[p];
  if (G.painted[i]) { drawTexCell(c, effectiveTexture(texture, gcs), hex, x, y, gcs); return; }
  const same = p === G.sel;
  c.fillStyle = same ? '#FFFFFF' : ghost ? mixGhost(hex) : '#EFEBDD';
  c.fillRect(x, y, gcs, gcs);
  if (same) { c.strokeStyle = '#2F45C5'; c.lineWidth = 1.5; c.strokeRect(x + 0.75, y + 0.75, gcs - 1.5, gcs - 1.5); }
  else { c.strokeStyle = '#B7B2A0'; c.lineWidth = 0.5; c.strokeRect(x + 0.25, y + 0.25, gcs - 0.5, gcs - 0.5); }
  if (showNum && gcs >= 14) {
    c.fillStyle = same ? '#1D2433' : '#4A4F5E';
    c.font = `700 ${Math.floor(gcs * (p >= 9 ? 0.42 : 0.5))}px 'Pretendard Variable', Pretendard, system-ui, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(p + 1), x + gcs / 2, y + gcs / 2 + 0.5);
  }
}
const ghostCache = new Map();
function mixGhost(hex) {
  let v = ghostCache.get(hex);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    const m = (a) => Math.round(a * 0.22 + 255 * 0.78);
    v = `rgb(${m((n >> 16) & 255)},${m((n >> 8) & 255)},${m(n & 255)})`;
    ghostCache.set(hex, v);
  }
  return v;
}
function draw() {
  if (!G || sub !== 'play') return;
  cv.width = G.w * gcs; cv.height = G.h * gcs;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < G.n; i++) cellAt2(c, i, (i % G.w) * gcs, Math.floor(i / G.w) * gcs);
  if (G.hintCell >= 0) {
    const x = (G.hintCell % G.w) * gcs, y = Math.floor(G.hintCell / G.w) * gcs;
    c.lineWidth = 3; c.strokeStyle = '#E5533D';
    c.strokeRect(x + 1.5, y + 1.5, gcs - 3, gcs - 3);
  }
  if (showCursor) {
    c.lineWidth = 3; c.strokeStyle = '#fff'; c.strokeRect(cursor.x * gcs + 1.5, cursor.y * gcs + 1.5, gcs - 3, gcs - 3);
    c.lineWidth = 1.5; c.strokeStyle = '#2F45C5'; c.strokeRect(cursor.x * gcs + 0.75, cursor.y * gcs + 0.75, gcs - 1.5, gcs - 1.5);
  }
  cv.setAttribute('aria-label', `색칠 판 ${G.w}×${G.h}칸, ${Math.floor((G.order.length / G.n) * 100)}% 칠함. 방향키로 칸을 옮기고 스페이스나 엔터로 칠해요. 숫자키로 색을 골라요.`);
}

function finish() {
  clearTimeout(autoTimer);
  try { localStorage.removeItem(AUTO_KEY); } catch {}
  pauseTimer();
  G.done = true; G.time = G.elapsed;
  msg('✓ 다 칠했어요! 완성 화면으로 넘어가요.');
  setTimeout(() => show('done'), 700);
}

// ---------------- 완성 ----------------
function finalCanvas(cell) {
  const tex = effectiveTexture(texture, cell);
  const out = makeCanvas(G.w * cell, G.h * cell);
  const c = out.getContext('2d');
  c.fillStyle = '#EFEBDD'; c.fillRect(0, 0, out.width, out.height);
  for (let i = 0; i < G.n; i++) drawTexCell(c, tex, G.art.pal[G.art.idx[i]], (i % G.w) * cell, Math.floor(i / G.w) * cell, cell);
  return out;
}
function renderDone() {
  if (!G) return;
  const cell = clamp(Math.floor(720 / Math.max(G.w, G.h)), 2, 32);
  const fc = finalCanvas(texture === 'basic' ? cell : Math.max(cell, MIN_TEXTURE_CELL));
  const dn = $('#dn-cv');
  dn.width = fc.width; dn.height = fc.height;
  dn.getContext('2d').drawImage(fc, 0, 0);
  dn.style.width = Math.min(fc.width, G.w * cell) + 'px';
  $('#dn-sub').textContent = `${G.w} × ${G.h}칸 · ${G.art.pal.length}색`;
  texNote();
  const f = $('#dn-facts'); f.textContent = '';
  const add = (dt, dd) => f.append(h('dt', {}, dt), h('dd', {}, dd));
  add('걸린 시간', fmtTimeKo(G.time || 0));
  add('칠한 칸', `${G.n.toLocaleString('ko-KR')}칸 (${G.art.pal.length}색)`);
  add('힌트 사용', `${G.hintsUsed}번`);
  add('이어 칠하기', `${G.wandUsed}번`);
  sizeInfo();
}
function tlCell() { return clamp(Math.round(256 / G.w), 1, 16) * +load('pixel.ui.tlSize', 2); }
function sizeInfo() {
  if (!G) return;
  const cell = tlCell();
  const eff = effectiveTexture(texture, cell);
  $('#dn-size-info').textContent = `${G.w * cell} × ${G.h * cell}px${texture !== 'basic' && eff === 'basic' ? ' · 칸이 작아서 질감은 기본으로 들어가요. 크기를 키우면 질감이 들어가요.' : ''}`;
}
function setStatus(t) { const el = $('#dn-status'); el.textContent = ''; requestAnimationFrame(() => { el.textContent = t; }); }

async function savePng() {
  const cell = Math.max(clamp(Math.round(1024 / G.w), 1, 32), texture === 'basic' ? 1 : MIN_TEXTURE_CELL);
  const fc = finalCanvas(cell);
  const name = `${ctx0.baseName()}_완성.png`;
  download(await canvasBlob(fc), name);
  setStatus(`✓ 완성 그림 PNG를 저장했어요 · ${name} (${fc.width}×${fc.height}px)`);
}

async function saveGif() {
  const prog = $('#dn-prog');
  prog.hidden = false; prog.value = 0;
  try {
    const len = +load('pixel.ui.tlLen', 5);
    const hold = $('#dn-hold').checked;
    const cell = tlCell();
    const tex = effectiveTexture(texture, cell);
    const W = G.w * cell, H = G.h * cell;
    const work = makeCanvas(W, H), c = work.getContext('2d', { willReadFrequently: true });
    const blank = () => {
      c.fillStyle = '#EFEBDD'; c.fillRect(0, 0, W, H);
      if (cell >= 4) {
        c.fillStyle = '#E2DDCD';
        for (let i = 0; i < G.n; i++) if (((i % G.w) + Math.floor(i / G.w)) % 2) c.fillRect((i % G.w) * cell, Math.floor(i / G.w) * cell, cell, cell);
      }
    };
    // 팔레트: 빈 판 + 완성 그림의 색
    const mapper = new PaletteMapper();
    mapper.scan(finalCanvas(cell).getContext('2d').getImageData(0, 0, W, H).data);
    blank();
    mapper.scan(c.getImageData(0, 0, W, H).data);
    const pal = mapper.seal();
    const gw = new GifWriter(W, H, pal);
    gw.addFrame(mapper.index(c.getImageData(0, 0, W, H).data), { delay: 10 });
    const frames = Math.max(1, len * 10 - 1);
    const per = Math.ceil(G.order.length / frames);
    for (let f = 0, k = 0; k < G.order.length; f++) {
      let x0 = W, y0 = H, x1 = 0, y1 = 0;
      for (let j = 0; j < per && k < G.order.length; j++, k++) {
        const i = G.order[k], x = (i % G.w) * cell, y = Math.floor(i / G.w) * cell;
        c.fillStyle = '#EFEBDD'; c.fillRect(x, y, cell, cell);
        drawTexCell(c, tex, G.art.pal[G.art.idx[i]], x, y, cell);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + cell); y1 = Math.max(y1, y + cell);
      }
      const last = k >= G.order.length;
      const rw = x1 - x0, rh = y1 - y0;
      gw.addFrame(mapper.index(c.getImageData(x0, y0, rw, rh).data), { x: x0, y: y0, w: rw, h: rh, delay: last && hold ? 110 : 10 });
      prog.value = k / G.order.length;
      if (f % 3 === 0) await nextFrame();
    }
    const blob = gw.finish();
    const name = `${ctx0.baseName()}_타임랩스.gif`;
    download(blob, name);
    setStatus(`✓ 타임랩스 GIF를 저장했어요 · ${name} (${len}초 · ${W}×${H}px)`);
  } catch (err) {
    console.error(err);
    setStatus('');
    toast('GIF를 만들지 못했어요. 그림 크기를 ×1로 줄여 다시 시도해 주세요.', 'err');
  } finally { prog.hidden = true; }
}
void TEXTURES;

// ---------------- 중간 저장 / 자동 저장 / 불러오기 ----------------
// 직접 저장(SAVE_KEY)과 자동 저장(AUTO_KEY)은 칸이 따로라서 자동 저장이 직접 저장을 덮어쓰지 않는다
const SAVE_KEY = 'pixel.game.save';
const AUTO_KEY = 'pixel.game.auto';
const KIND_NAME = { auto: '자동 저장', manual: '직접 저장' };
let autoTimer = 0;
function savedData(kind = 'manual') { const d = load(kind === 'auto' ? AUTO_KEY : SAVE_KEY, null); return d && d.v === 1 && d.art ? d : null; }
function savedList() {
  return ['auto', 'manual'].map((k) => ({ kind: k, d: savedData(k) })).filter((x) => x.d).sort((a, b) => b.d.at - a.d.at);
}
function describe(d) {
  const pct = Math.floor((d.order.length / (d.art.w * d.art.h)) * 100);
  const dt = new Date(d.at);
  const when = `${dt.getMonth() + 1}월 ${dt.getDate()}일 ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  return `「${d.name}」 ${d.art.w}×${d.art.h}칸 · ${d.art.pal.length}색 · ${pct}% 칠함 · ${when}`;
}
function renderSaved() {
  const list = savedList();
  for (const [sel, primary, withDel] of [['#s1-saved', true, false], ['#lv-saved', false, true]]) {
    const box = $(sel);
    box.textContent = '';
    box.hidden = !list.length;
    if (!list.length) continue;
    box.append(h('div', { class: 'sec-title' }, '저장한 게임'));
    list.forEach(({ kind, d }, i) => {
      const load1 = h('button', { type: 'button', class: 'btn' + (primary && i === 0 ? ' btn-primary' : '') }, primary ? '이어서 하기' : '불러오기');
      load1.addEventListener('click', () => loadGame(kind));
      const row = h('div', { class: 'opts' }, load1);
      if (withDel) {
        const del = h('button', { type: 'button', class: 'btn btn-danger', 'aria-label': `${KIND_NAME[kind]} 지우기` }, '지우기');
        del.addEventListener('click', () => { try { localStorage.removeItem(kind === 'auto' ? AUTO_KEY : SAVE_KEY); } catch {} renderSaved(); toast(`${KIND_NAME[kind]}한 게임을 지웠어요.`); });
        row.append(del);
      }
      box.append(h('p', { class: 'help ink' }, h('strong', {}, KIND_NAME[kind]), ` · ${describe(d)}`), row);
    });
  }
  const gi = $('#g-save-info');
  if (gi) {
    const a = savedData('auto'), m = savedData('manual');
    gi.textContent = '칠할 때마다 자동으로 저장돼요. 「중간 저장」은 자동 저장과 따로 하나 더 남겨 둬요.'
      + (m ? ` 직접 저장: ${describe(m)}.` : '') + (a ? ` 자동 저장: ${describe(a)}.` : '');
  }
}
function snapshot() {
  return {
    v: 1, at: Date.now(), name: ctx0.baseName(),
    art: { w: G.w, h: G.h, pal: G.art.pal, idx: Array.from(G.art.idx) },
    order: G.order.slice(), hints: G.hints, hintsUsed: G.hintsUsed, wandLeft: G.wandLeft, wandUsed: G.wandUsed,
    elapsed: elapsed(), sel: G.sel,
  };
}
/** 칠할 때마다 1초 뒤에 몰아서 자동 저장 */
function autoSave() { clearTimeout(autoTimer); autoTimer = setTimeout(autoSaveNow, 1000); }
function autoSaveNow() {
  clearTimeout(autoTimer);
  if (!G || G.done || !G.order.length) return;
  if (save(AUTO_KEY, snapshot())) { const gi = $('#g-save-info'); if (gi && sub === 'play') renderSaved(); }
}
function saveGame() {
  if (!G) return;
  if (G.done) { msg('이미 다 칠한 그림이에요. 완성 화면에서 저장해 주세요.', true); return; }
  if (!save(SAVE_KEY, snapshot())) { msg('✕ 저장하지 못했어요. 브라우저 저장 공간이 부족하거나 막혀 있어요.', true); return; }
  renderSaved();
  msg(`✓ 중간 저장했어요 (${Math.floor((G.order.length / G.n) * 100)}%). 「불러오기」로 언제든 이어서 할 수 있어요.`);
  toast('중간 저장했어요.');
}
function loadGame(kind) {
  const pick = kind ? { kind, d: savedData(kind) } : savedList()[0];
  const d = pick && pick.d;
  if (!d) { toast('저장한 게임이 없어요. 칠하면 자동으로 저장되고, 「중간 저장」으로 따로 남길 수도 있어요.', 'warn'); return; }
  autoSaveNow();
  pauseTimer();
  const art = { w: d.art.w, h: d.art.h, pal: d.art.pal.slice(), idx: Uint16Array.from(d.art.idx) };
  const n = art.w * art.h;
  const painted = new Uint8Array(n);
  const left = new Array(art.pal.length).fill(0);
  for (const p of art.idx) left[p]++;
  for (const i of d.order) { painted[i] = 1; left[art.idx[i]]--; }
  const pct = Math.floor((d.order.length / n) * 100);
  G = {
    ver: S.artVer, art, w: art.w, h: art.h, n, painted, order: d.order.slice(), undo: [], left,
    sel: Math.min(d.sel || 0, art.pal.length - 1), wandLeft: d.wandLeft, hints: d.hints, hintsUsed: d.hintsUsed, hintCell: -1, wandUsed: d.wandUsed,
    elapsed: d.elapsed || 0, started: 0, done: false, lastPctSaid: Math.floor(pct / 10) * 10, fromSave: true,
  };
  if (G.left[G.sel] === 0) G.sel = Math.max(0, G.left.findIndex((v) => v > 0));
  mode = 'tap'; setMode('tap');
  cursor = { x: 0, y: 0 }; gcs = 0;
  ctx0.refreshNav && ctx0.refreshNav();
  if (S.step !== 5) ctx0.go(5, { sub: 'play' }); else show('play');
  msg(`✓ ${KIND_NAME[pick.kind]}한 게임을 불러왔어요 (${pct}%). 이어서 칠해 보세요.`);
}
