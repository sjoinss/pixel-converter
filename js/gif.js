// 작은 GIF89a 인코더 (외부 라이브러리 없음). 전역 팔레트 + LZW + 부분 프레임 지원.

class Bytes {
  constructor(n = 1 << 16) { this.a = new Uint8Array(n); this.n = 0; }
  grow(k) {
    if (this.n + k <= this.a.length) return;
    let m = this.a.length * 2;
    while (m < this.n + k) m *= 2;
    const b = new Uint8Array(m); b.set(this.a.subarray(0, this.n)); this.a = b;
  }
  byte(v) { this.grow(1); this.a[this.n++] = v & 255; }
  u16(v) { this.byte(v); this.byte(v >> 8); }
  bytes(arr, len = arr.length) { this.grow(len); this.a.set(arr.subarray ? arr.subarray(0, len) : arr.slice(0, len), this.n); this.n += len; }
  str(s) { for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); }
  out() { return this.a.slice(0, this.n); }
}

function lzw(out, minCode, idx) {
  out.byte(minCode);
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, next = eoi + 1;
  let dict = new Map();
  const block = new Uint8Array(255); let bl = 0;
  let acc = 0, bits = 0;
  const flushBlock = () => { if (bl) { out.byte(bl); out.bytes(block, bl); bl = 0; } };
  const emit = (code) => {
    acc |= code << bits; bits += size;
    while (bits >= 8) {
      block[bl++] = acc & 255; acc >>>= 8; bits -= 8;
      if (bl === 255) flushBlock();
    }
  };
  emit(clear);
  let cur = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const k = idx[i];
    const key = (cur << 8) | k;
    const c = dict.get(key);
    if (c !== undefined) { cur = c; continue; }
    emit(cur);
    if (next === 4096) {
      emit(clear);
      next = eoi + 1; size = minCode + 1; dict = new Map();
    } else {
      if (next >= (1 << size)) size++;
      dict.set(key, next++);
    }
    cur = k;
  }
  emit(cur);
  emit(eoi);
  if (bits > 0) { block[bl++] = acc & 255; if (bl === 255) flushBlock(); }
  flushBlock();
  out.byte(0);
}

export class GifWriter {
  /** palette: [[r,g,b], ...] 최대 256 */
  constructor(w, h, palette) {
    this.w = w; this.h = h;
    let bitsN = 1;
    while ((1 << bitsN) < palette.length) bitsN++;
    this.bitsN = Math.max(1, bitsN);
    this.o = new Bytes(w * h + 4096);
    const o = this.o;
    o.str('GIF89a'); o.u16(w); o.u16(h);
    o.byte(0x80 | ((this.bitsN - 1) << 4) | (this.bitsN - 1)); o.byte(0); o.byte(0);
    for (let i = 0; i < (1 << this.bitsN); i++) {
      const c = palette[i] || [0, 0, 0];
      o.byte(c[0]); o.byte(c[1]); o.byte(c[2]);
    }
    // 무한 반복
    o.byte(0x21); o.byte(0xff); o.byte(11); o.str('NETSCAPE2.0'); o.byte(3); o.byte(1); o.u16(0); o.byte(0);
  }
  /** idx: 프레임(x,y,w,h) 크기의 팔레트 번호 배열, delay: 1/100초 */
  addFrame(idx, { x = 0, y = 0, w = this.w, h = this.h, delay = 10 } = {}) {
    const o = this.o;
    o.byte(0x21); o.byte(0xf9); o.byte(4); o.byte(1 << 2); o.u16(delay); o.byte(0); o.byte(0);
    o.byte(0x2c); o.u16(x); o.u16(y); o.u16(w); o.u16(h); o.byte(0);
    lzw(o, Math.max(2, this.bitsN), idx);
  }
  finish() { this.o.byte(0x3b); return new Blob([this.o.out()], { type: 'image/gif' }); }
}

/** 여러 장의 ImageData에서 쓰인 색을 모아 팔레트와 색→번호 변환기를 만든다 (256색 넘으면 6×7×6 균일 팔레트) */
export class PaletteMapper {
  constructor() { this.map = new Map(); this.list = []; this.over = false; }
  scan(data) {
    if (this.over) return;
    for (let i = 0; i < data.length; i += 4) {
      const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      if (!this.map.has(k)) {
        if (this.list.length >= 256) { this.over = true; return; }
        this.map.set(k, this.list.length);
        this.list.push([data[i], data[i + 1], data[i + 2]]);
      }
    }
  }
  seal() {
    if (this.over) {
      this.list = [];
      for (let r = 0; r < 6; r++) for (let g = 0; g < 7; g++) for (let b = 0; b < 6; b++)
        this.list.push([Math.round(r * 51), Math.round(g * 42.5), Math.round(b * 51)]);
      this.cache = new Map();
    }
    return this.list;
  }
  index(data, out = new Uint8Array(data.length / 4)) {
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      if (!this.over) { out[j] = this.map.get(k) ?? 0; continue; }
      let v = this.cache.get(k);
      if (v === undefined) {
        v = Math.round(data[i] / 51) * 42 + Math.round(data[i + 1] / 42.5) * 6 + Math.round(data[i + 2] / 51);
        this.cache.set(k, v);
      }
      out[j] = v;
    }
    return out;
  }
}
