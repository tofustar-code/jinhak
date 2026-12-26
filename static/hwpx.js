// 한글(hwpx) 문서를 열어 문단을 고치고, 원래 서식 그대로 다시 저장합니다.
import { inflate, pack, text, unpack, unzip, zip } from './zip.js';

const HP = 'http://www.hancom.co.kr/hwpml/2011/paragraph';
const kids = (n, name) => [...n.children].filter((c) => c.localName === name);
export const ownTexts = (p) => kids(p, 'run').flatMap((r) => kids(r, 't')); // 표나 그림 안의 글은 뺀, 이 문단의 글
const BREAK = { lineBreak: '\n', tab: '\t', nbSpace: ' ', fwSpace: ' ' };

function atoms(p) {
  const out = [];
  const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) { if (c.data) out.push({ node: c, len: c.data.length, s: c.data }); } else if (BREAK[c.localName]) out.push({ node: c, len: 1, s: BREAK[c.localName] }); else walk(c); } };
  ownTexts(p).forEach(walk);
  return out;
}
export const paraText = (p) => atoms(p).map((a) => a.s).join('');

export async function openHwpx(buffer) {
  const files = unzip(buffer), names = [...files.keys()].filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => a.match(/\d+/)[0] - b.match(/\d+/)[0]);
  if (!names.length || !files.has('Contents/header.xml')) throw new Error('hwpx 문서가 아닙니다. 한글에서 hwpx로 저장한 파일을 골라 주세요.');
  const parse = async (n) => { const d = new DOMParser().parseFromString(text(await unpack(files.get(n))), 'application/xml'); if (d.querySelector('parsererror')) throw new Error('문서를 읽지 못했습니다. 한글에서 다시 저장한 뒤 열어 주세요.'); return d; };
  const header = await parse('Contents/header.xml'), sections = [];
  for (const n of names) sections.push({ name: n, xml: await parse(n) });
  const chars = {}, paras = {}, images = {};
  for (const c of header.getElementsByTagNameNS('*', 'charPr')) chars[c.getAttribute('id')] = { size: +c.getAttribute('height') / 100, color: c.getAttribute('textColor'), bold: kids(c, 'bold').length > 0 };
  for (const p of header.getElementsByTagNameNS('*', 'paraPr')) paras[p.getAttribute('id')] = { align: kids(p, 'align')[0]?.getAttribute('horizontal') || 'JUSTIFY' };
  if (files.has('Contents/content.hpf')) for (const i of (await parse('Contents/content.hpf')).getElementsByTagNameNS('*', 'item')) images[i.getAttribute('id')] = i.getAttribute('href');
  return new Doc(files, sections, chars, paras, images);
}

class Doc {
  constructor(files, sections, chars, paras, images) { Object.assign(this, { files, sections, chars, paras, images, changes: new Map() }); }
  // 문서에 나오는 순서대로 모든 문단(표 안의 문단 포함)
  all() { return this.sections.flatMap((s) => [...s.xml.getElementsByTagNameNS(HP, 'p')]); }
  look(p) {
    const run = kids(p, 'run').find((r) => kids(r, 't').some((t) => t.textContent)) || kids(p, 'run')[0], c = this.chars[run?.getAttribute('charPrIDRef')] || {};
    return { size: c.size || 10, bold: Boolean(c.bold), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#000000', align: { CENTER: 'center', RIGHT: 'right' }[this.paras[p.getAttribute('paraPrIDRef')]?.align] || 'left' };
  }
  async image(id) {
    const f = this.files.get(this.images[id]);
    if (!f) return null;
    const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' }[this.images[id].split('.').pop().toLowerCase()];
    return type ? { type, data: await unpack(f) } : null;
  }
  // 바뀐 부분만 갈아 끼워, 한 문단 안의 굵은 글씨나 색을 지킵니다.
  setText(p, next) {
    const list = atoms(p), old = list.map((a) => a.s).join('');
    next = next.replace(/\r\n?/g, '\n');
    if (old === next) return false;
    if (!this.changes.has(p)) this.changes.set(p, { type: 'edit', old, keep: ownTexts(p).map((t) => [t, t.cloneNode(true)]) });
    let a = 0, z = 0;
    while (a < old.length && a < next.length && old[a] === next[a]) a++;
    while (z < old.length - a && z < next.length - a && old[old.length - 1 - z] === next[next.length - 1 - z]) z++;
    const end = old.length - z, put = next.slice(a, next.length - z);
    // 넣을 자리: 바꾸는 글자가 있으면 그 글자의 서식, 끼워 넣기만 하면 바로 앞 글자의 서식
    let at = 0, spot = null, cut = 0;
    const want = end > a ? a : a - 1;
    for (const x of list) {
      const from = Math.max(a, at), to = Math.min(end, at + x.len);
      if (!spot && x.node.nodeType === 3 && want < at + x.len) { spot = x; cut = Math.max(0, a - at); }
      if (from < to) { if (x.node.nodeType === 3) x.gone = [from - at, to - at]; else x.node.remove(); }
      at += x.len;
    }
    spot ||= [...list].reverse().find((x) => x.node.nodeType === 3);
    if (spot && cut > spot.len) cut = spot.len;
    for (const x of list) if (x.gone && x !== spot) x.node.data = x.s.slice(0, x.gone[0]) + x.s.slice(x.gone[1]);
    if (spot) {
      const [g0, g1] = spot.gone || [cut, cut], doc = p.ownerDocument, tail = spot.s.slice(g1), bits = put.split('\n'), node = spot.node;
      node.data = spot.s.slice(0, g0) + bits[0] + (bits.length === 1 ? tail : '');
      let last = node;
      bits.slice(1).forEach((b, i) => { const br = doc.createElementNS(HP, 'hp:lineBreak'), t = doc.createTextNode(b + (i === bits.length - 2 ? tail : '')); last.after(br, t); last = t; });
    } else this.write(p, put);
    const c = this.changes.get(p);
    if (c.type === 'edit' && paraText(p) === c.old) this.revert(p);
    return true;
  }
  write(p, value) {
    const doc = p.ownerDocument;
    let run = kids(p, 'run').filter((r) => ![...r.children].some((c) => c.localName !== 't')).pop();
    if (!run) { run = doc.createElementNS(HP, 'hp:run'); run.setAttribute('charPrIDRef', kids(p, 'run').pop()?.getAttribute('charPrIDRef') || '0'); const seg = kids(p, 'linesegarray')[0]; if (seg) seg.before(run); else p.append(run); }
    let t = kids(run, 't')[0];
    if (!t) { t = doc.createElementNS(HP, 'hp:t'); run.append(t); }
    value.split('\n').forEach((b, i) => { if (i) t.append(doc.createElementNS(HP, 'hp:lineBreak')); if (b) t.append(doc.createTextNode(b)); });
  }
  addAfter(p, value) {
    const n = p.cloneNode(false), style = kids(p, 'run').find((r) => kids(r, 't').some((t) => t.textContent)) || kids(p, 'run').pop();
    n.setAttribute('id', '0');
    n.setAttribute('pageBreak', '0');
    const run = p.ownerDocument.createElementNS(HP, 'hp:run');
    run.setAttribute('charPrIDRef', style?.getAttribute('charPrIDRef') || '0');
    n.append(run);
    p.after(n);
    this.write(n, value);
    this.changes.set(n, { type: 'add', old: '' });
    return n;
  }
  // 표나 구역 설정이 든 문단, 칸의 마지막 문단은 지우지 않고 비웁니다.
  drop(p) {
    if (this.changes.get(p)?.type === 'add') { p.remove(); this.changes.delete(p); return true; }
    if (kids(p, 'run').some((r) => [...r.children].some((c) => c.localName !== 't')) || kids(p.parentNode, 'p').length < 2) { this.setText(p, ''); return false; }
    if (this.changes.get(p)) this.revert(p);
    const mark = p.ownerDocument.createComment('');
    this.changes.set(p, { type: 'del', old: paraText(p), mark });
    p.replaceWith(mark);
    return true;
  }
  revert(p) {
    const c = this.changes.get(p);
    if (!c) return;
    if (c.type === 'add') p.remove();
    else if (c.type === 'del') c.mark.replaceWith(p);
    else { const old = new Set(c.keep.map(([t]) => t)); ownTexts(p).forEach((t) => { if (!old.has(t)) t.remove(); }); c.keep.forEach(([t, k]) => t.replaceChildren(...k.cloneNode(true).childNodes)); }
    this.changes.delete(p);
  }
  async save() {
    const files = new Map(this.files);
    for (const s of this.sections) {
      const xml = s.xml.cloneNode(true);
      [...xml.getElementsByTagNameNS(HP, 'linesegarray')].forEach((n) => n.remove()); // 줄 위치는 한글이 열면서 다시 계산합니다
      const walk = xml.createTreeWalker(xml, 128), marks = [];
      while (walk.nextNode()) marks.push(walk.currentNode);
      marks.forEach((m) => m.remove());
      files.set(s.name, await pack(`<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>${new XMLSerializer().serializeToString(xml.documentElement)}`));
    }
    if (files.has('Preview/PrvText.txt')) files.set('Preview/PrvText.txt', await pack(this.all().map(paraText).filter(Boolean).join('\r\n').slice(0, 1000)));
    const out = new Map(); // mimetype은 압축하지 않고 맨 앞에 둡니다
    if (files.has('mimetype')) out.set('mimetype', await pack(await unpack(files.get('mimetype')), true));
    files.forEach((f, n) => { if (n !== 'mimetype') out.set(n, f); });
    return new Blob([zip(out)], { type: 'application/hwp+zip' });
  }
}

// ---------- 예전 한글(hwp) 문서: 비교할 때 글만 읽습니다 ----------
export async function readHwp(buffer) {
  const v = new DataView(buffer), b = new Uint8Array(buffer);
  if (v.byteLength < 512 || v.getUint32(0, true) !== 0xe011cfd0) throw new Error('한글 문서가 아닙니다.');
  const size = 1 << v.getUint16(30, true), at = (n) => (n + 1) * size, END = 0xfffffffa, per = size / 4, fatAt = [];
  for (let i = 0; i < 109; i++) { const n = v.getUint32(76 + i * 4, true); if (n < END) fatAt.push(n); }
  for (let n = v.getUint32(68, true), guard = 0; n < END && guard++ < 1000; n = v.getUint32(at(n) + size - 4, true)) for (let i = 0; i < per - 1; i++) { const x = v.getUint32(at(n) + i * 4, true); if (x < END) fatAt.push(x); }
  const next = (n) => v.getUint32(at(fatAt[Math.floor(n / per)]) + (n % per) * 4, true);
  const chain = (n) => { const out = []; for (; n < END && out.length < 1e6; n = next(n)) out.push(n); return out; };
  const join = (list, len) => { const o = new Uint8Array(list.length * size); list.forEach((n, i) => o.set(b.subarray(at(n), at(n) + size), i * size)); return o.subarray(0, len ?? o.length); };
  const dir = join(chain(v.getUint32(48, true))), dv = new DataView(dir.buffer, dir.byteOffset, dir.length), list = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) { const n = dv.getUint16(o + 64, true); if (n) list.push({ name: new TextDecoder('utf-16le').decode(dir.subarray(o, o + n - 2)), type: dir[o + 66], start: dv.getUint32(o + 116, true), size: dv.getUint32(o + 120, true) }); }
  const root = list.find((e) => e.type === 5), mini = join(chain(root.start)), miniFat = join(chain(v.getUint32(60, true))), mf = new DataView(miniFat.buffer, miniFat.byteOffset, miniFat.length);
  const read = (e) => { if (e.size >= 4096) return join(chain(e.start), e.size); const o = new Uint8Array(Math.ceil(e.size / 64) * 64); for (let n = e.start, i = 0; n < END && i * 64 < o.length; n = mf.getUint32(n * 4, true), i++) o.set(mini.subarray(n * 64, n * 64 + 64), i * 64); return o.subarray(0, e.size); };
  const flags = read(list.find((e) => e.name === 'FileHeader'))[36];
  if (flags & 2) throw new Error('암호가 걸린 문서입니다.');
  const out = [];
  for (const e of list.filter((x) => /^Section\d+$/.test(x.name)).sort((x, y) => x.name.slice(7) - y.name.slice(7))) {
    const raw = read(e), d = flags & 1 ? await inflate(raw.slice()) : raw, w = new DataView(d.buffer, d.byteOffset, d.length);
    for (let o = 0; o + 4 <= d.length;) {
      const h = w.getUint32(o, true);
      let len = h >>> 20;
      o += 4;
      if (len === 0xfff) { len = w.getUint32(o, true); o += 4; }
      if ((h & 0x3ff) === 67) { let s = ''; for (let i = 0; i + 1 < len; i += 2) { const c = w.getUint16(o + i, true); if (c > 31) s += String.fromCharCode(c); else if (![0, 10, 13].includes(c) && c < 24) { i += 14; if (c === 9) s += ' '; } } if (s.trim()) out.push(s); }
      o += len;
    }
  }
  return out;
}
