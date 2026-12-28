/** Compact binary reader/writer used by the network protocol (little endian, LEB128 varints). */
const enc = new TextEncoder();
const dec = new TextDecoder();

export class Writer {
  buf: Uint8Array;
  view: DataView;
  pos = 0;
  constructor(size = 256) {
    this.buf = new Uint8Array(size);
    this.view = new DataView(this.buf.buffer);
  }
  private need(n: number) {
    if (this.pos + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.pos + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  u8(v: number) { this.need(1); this.buf[this.pos++] = v; return this; }
  u16(v: number) { this.need(2); this.view.setUint16(this.pos, v, true); this.pos += 2; return this; }
  u32(v: number) { this.need(4); this.view.setUint32(this.pos, v, true); this.pos += 4; return this; }
  f64(v: number) { this.need(8); this.view.setFloat64(this.pos, v, true); this.pos += 8; return this; }
  /** Unsigned varint; safe up to 2^53. */
  uint(v: number) {
    v = Math.max(0, Math.floor(v));
    this.need(8);
    while (v >= 128) { this.buf[this.pos++] = (v % 128) | 128; v = Math.floor(v / 128); }
    this.buf[this.pos++] = v;
    return this;
  }
  bytes(b: Uint8Array) { this.need(b.length); this.buf.set(b, this.pos); this.pos += b.length; return this; }
  str(s: string) { const b = enc.encode(s); return this.uint(b.length).bytes(b); }
  json(v: unknown) { return this.str(JSON.stringify(v)); }
  /** Run-length encoded bytes. */
  rle(a: Uint8Array) {
    for (let i = 0; i < a.length;) {
      const v = a[i];
      let n = 1;
      while (i + n < a.length && a[i + n] === v) n++;
      this.uint(n).u8(v);
      i += n;
    }
    return this;
  }
  /** Copy of the written bytes. */
  take() { const out = this.buf.slice(0, this.pos); this.pos = 0; return out; }
}

export class Reader {
  buf: Uint8Array;
  view: DataView;
  pos = 0;
  constructor(buf: Uint8Array) {
    this.buf = buf;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  get done() { return this.pos >= this.buf.length; }
  private need(n: number) {
    if (n < 0 || this.pos + n > this.buf.length) throw new RangeError('Packet truncated');
  }
  u8() { this.need(1); return this.buf[this.pos++]; }
  u16() { this.need(2); const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  u32() { this.need(4); const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  f64() { this.need(8); const v = this.view.getFloat64(this.pos, true); this.pos += 8; return v; }
  uint() {
    let v = 0, mul = 1;
    for (let i = 0; i < 8; i++) {
      const b = this.u8();
      v += (b & 127) * mul;
      if (b < 128) return v;
      mul *= 128;
    }
    throw new RangeError('Varint too long');
  }
  bytes(n: number) { this.need(n); const b = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return b; }
  str(max = 65536) {
    const n = this.uint();
    if (n > max) throw new RangeError('String too long');
    return dec.decode(this.bytes(n));
  }
  json<T = any>(): T { return JSON.parse(this.str(4 << 20)); }
  rle(len: number) {
    const a = new Uint8Array(len);
    for (let i = 0; i < len;) {
      const n = this.uint(), v = this.u8();
      if (n === 0 || i + n > len) throw new RangeError('Bad RLE run');
      a.fill(v, i, i + n);
      i += n;
    }
    return a;
  }
}
