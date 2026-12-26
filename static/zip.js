// 압축 파일 읽기와 쓰기. 바깥 프로그램 없이 브라우저 기능만 씁니다.
const td = new TextDecoder(), te = new TextEncoder();
export const text = (b) => td.decode(b), bytes = (s) => te.encode(s);
async function pump(data, stream) {
  const w = stream.writable.getWriter(), r = stream.readable.getReader(), parts = [];
  w.write(data).catch(() => {});
  w.close().catch(() => {});
  try { for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); } } catch (e) { if (!parts.length) throw e; } // 끝에 남는 글자가 붙은 파일도 읽습니다
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export const inflate = (d) => pump(d, new DecompressionStream('deflate-raw'));
const deflate = (d) => pump(d, new CompressionStream('deflate-raw'));
let table;
function crc32(d) {
  table ||= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = table[(c ^ d[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// 파일 이름마다 { method, crc, size, packed }를 돌려줍니다. 압축은 필요할 때 풉니다.
export function unzip(buffer) {
  const b = new Uint8Array(buffer), v = new DataView(buffer), files = new Map();
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('열 수 없는 파일입니다. hwpx 파일인지 확인해 주세요.');
  let at = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n > 0; n--) {
    const len = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true), start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true);
    files.set(text(b.subarray(at + 46, at + 46 + len)), { method: v.getUint16(at + 10, true), crc: v.getUint32(at + 16, true), size: v.getUint32(at + 24, true), packed: b.slice(start, start + v.getUint32(at + 20, true)) });
    at += 46 + len + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files;
}
export const unpack = (f) => (f.method === 8 ? inflate(f.packed) : f.packed);
export async function pack(data, store = false) {
  const d = typeof data === 'string' ? bytes(data) : data;
  return { method: store ? 0 : 8, crc: crc32(d), size: d.length, packed: store ? d : await deflate(d) };
}
export function zip(files) {
  const parts = [], heads = [];
  let at = 0;
  for (const [name, f] of files) {
    const n = bytes(name), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    const same = (d, o) => { d.setUint16(o, 20, true); d.setUint16(o + 2, 0x800, true); d.setUint16(o + 4, f.method, true); d.setUint32(o + 6, 0x5c210000, true); d.setUint32(o + 10, f.crc, true); d.setUint32(o + 14, f.packed.length, true); d.setUint32(o + 18, f.size, true); d.setUint16(o + 22, n.length, true); };
    h.setUint32(0, 0x04034b50, true); same(h, 4);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); same(c, 6); c.setUint32(42, at, true);
    parts.push(h, n, f.packed);
    heads.push(c, n);
    at += 30 + n.length + f.packed.length;
  }
  const size = heads.reduce((s, x) => s + x.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.size, true); e.setUint16(10, files.size, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...heads, e]);
}
