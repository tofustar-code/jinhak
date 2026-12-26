// AI 없이 이 PC에서 하는 점검
import { openHwpx, paraText, readHwp } from './hwpx.js';

export function inspect(doc, name) {
  const out = [], seen = new Map(), add = (p, what) => out.push({ p, what });
  const form = name.match(/([A-Z])형/)?.[1], year = name.match(/(20\d\d)\s*학년도/)?.[1];
  for (const p of doc.all()) {
    const t = paraText(p), s = t.trim();
    if (!s) continue;
    if (form) for (const m of new Set([...s.matchAll(/(?<![A-Za-z])([A-Z])형/g)].map((x) => x[1]))) if (m !== form) add(p, `파일은 ${form}형인데 ${m}형이라고 적혀 있습니다.`);
    if (year) for (const m of new Set([...s.matchAll(/(20\d\d)\s*학년도/g)].map((x) => x[1]))) if (m !== year) add(p, `파일은 ${year}학년도인데 ${m}학년도가 있습니다.`);
    if (/확인 필요|자료 넣기|○○○|\?\?/.test(s)) add(p, '아직 채우거나 확인할 곳이 있습니다.');
    if (/\S {2,}\S/.test(t)) add(p, '빈칸이 두 번 이상 이어집니다.');
    for (const [a, b] of ['()', '[]', '「」', '『』', '‘’', '“”', '<>']) if (s.split(a).length !== s.split(b).length && !/^\d+\)|^[가-힣]\)/.test(s)) { add(p, `${a}${b} 짝이 맞지 않습니다.`); break; }
    if (s.length > 25) { if (seen.has(s)) add(p, '같은 문장이 앞에도 있습니다.'); seen.set(s, p); }
  }
  return out;
}
export function years(doc) {
  const n = {};
  for (const p of doc.all()) for (const [y] of paraText(p).matchAll(/20[1-4]\d(?=[년학.\s~～-]|$)/g)) n[y] = (n[y] || 0) + 1;
  return Object.entries(n).sort();
}
const grams = (s) => { const t = s.replace(/[^가-힣A-Za-z0-9]/g, ''), g = new Set(); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; };
const sentences = (lines) => lines.flatMap((l) => l.split(/(?<=[.?!])\s+|\n/)).map((s) => s.trim()).filter((s) => s.replace(/\s/g, '').length >= 15);
// 다른 문서와 비슷한 문장을 찾습니다. 여러 문서에 똑같이 나오는 문장은 양식으로 보고 뺍니다.
export async function similar(doc, files, say) {
  const others = [], count = new Map();
  let failed = 0;
  for (const [i, f] of files.entries()) {
    say(`${i + 1} / ${files.length} 문서를 읽고 있습니다.`);
    try {
      const buf = await (await f.handle.getFile()).arrayBuffer(), lines = /\.hwpx$/i.test(f.name) ? (await openHwpx(buf)).all().map(paraText) : await readHwp(buf);
      const list = [...new Set(sentences(lines))];
      list.forEach((s) => count.set(s, (count.get(s) || 0) + 1));
      others.push({ f, list: list.map((s) => ({ s, g: grams(s) })) });
    } catch { failed++; }
  }
  const out = [];
  for (const p of doc.all()) for (const s of sentences([paraText(p)])) {
    if ((count.get(s) || 0) >= 3) continue;
    const g = grams(s);
    let best = null;
    for (const o of others) for (const x of o.list) {
      if (count.get(x.s) >= 3 || Math.min(g.size, x.g.size) / Math.max(g.size, x.g.size) < 0.55) continue;
      let same = 0;
      for (const k of g) if (x.g.has(k)) same++;
      const score = (2 * same) / (g.size + x.g.size);
      if (score >= 0.7 && (!best || score > best.score)) best = { score, other: x.s, f: o.f };
    }
    if (best) out.push({ p, s, ...best });
  }
  return { list: out.sort((a, b) => b.score - a.score), failed };
}
