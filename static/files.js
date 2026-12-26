// 외장하드의 업무 폴더를 브라우저에서 바로 엽니다. 파일은 이 PC 밖으로 나가지 않습니다.
export const canOpenFolder = 'showDirectoryPicker' in window;
const BACKUP = '백업', SKIP = new Set([BACKUP, '이전 버전']), roots = {}; // SKIP: 문서 목록에 넣지 않는 폴더

function store(mode, fn) {
  return new Promise((done, fail) => {
    const open = indexedDB.open('jinhak', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('folders');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => { const db = open.result, r = fn(db.transaction('folders', mode).objectStore('folders')); r.onsuccess = () => { done(r.result); db.close(); }; r.onerror = () => { fail(r.error); db.close(); }; };
  });
}
// 전에 연 폴더를 기억합니다. 다시 쓸 때는 브라우저가 허락을 한 번 묻습니다.
export async function known(area) {
  if (roots[area.id]) return { root: roots[area.id], ready: true };
  try {
    const root = await store('readonly', (s) => s.get(area.id));
    if (!root) return {};
    const ready = (await root.queryPermission({ mode: 'readwrite' })) === 'granted';
    if (ready) roots[area.id] = root;
    return { root, ready };
  } catch { return {}; }
}
export async function reopen(area, root) {
  if ((await root.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('폴더를 열 수 있게 허용해 주세요.');
  return (roots[area.id] = root);
}
export async function pick(area) {
  const root = await window.showDirectoryPicker({ id: area.id, mode: 'readwrite' });
  if (root.name.normalize('NFC') !== area.folder && !confirm(`고른 폴더는 '${root.name}'입니다. '${area.folder}' 폴더가 맞나요?`)) return null;
  await store('readwrite', (s) => s.put(root, area.id)).catch(() => {});
  return (roots[area.id] = root);
}
export const forget = () => { Object.keys(roots).forEach((k) => delete roots[k]); return store('readwrite', (s) => s.clear()).catch(() => {}); };

export async function list(root, pattern = /\.hwpx?$/i) {
  const out = [];
  async function walk(dir, path) {
    for await (const h of dir.values()) {
      if (h.name.startsWith('~') || h.name.startsWith('.')) continue;
      if (h.kind === 'directory') { if (!SKIP.has(h.name.normalize('NFC'))) await walk(h, [...path, h.name]); } else if (pattern.test(h.name)) out.push({ name: h.name.normalize('NFC'), path: path.map((p) => p.normalize('NFC')), handle: h, dir });
    }
  }
  try { await walk(root, []); } catch (e) { throw new Error(e.name === 'NotFoundError' ? '폴더를 찾을 수 없습니다. 외장하드를 확인하고 폴더를 다시 골라 주세요.' : '폴더를 읽지 못했습니다. 폴더를 다시 골라 주세요.'); }
  return out.sort((a, b) => [...a.path, a.name].join('/').localeCompare([...b.path, b.name].join('/'), 'ko', { numeric: true }));
}
export const stamp = () => { const t = new Date(), n = (v) => String(v).padStart(2, '0'); return `${t.getFullYear()}-${n(t.getMonth() + 1)}-${n(t.getDate())} ${n(t.getHours())}${n(t.getMinutes())}`; };
async function write(dir, name, data) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try { await w.write(data); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; }
}
// 문서가 있는 폴더의 '백업 > 날짜'에 사본을 둡니다. 같은 날 내용이 다른 사본이 있으면 이름에 시각을 붙입니다.
export async function backup(file) {
  const now = await file.handle.getFile(), [day, time] = stamp().split(' ');
  const dir = await (await file.dir.getDirectoryHandle(BACKUP, { create: true })).getDirectoryHandle(day, { create: true });
  for (let n = 0; ; n++) {
    const name = n ? file.name.replace(/(\.\w+)$/, `_${time}${n > 1 ? `-${n}` : ''}$1`) : file.name;
    let old = null;
    try { old = await (await dir.getFileHandle(name)).getFile(); } catch (e) { if (e.name !== 'NotFoundError') throw e; }
    if (old && await same(old, now)) return false;
    if (old) continue;
    await write(dir, name, now);
    if (!await same(await (await dir.getFileHandle(name)).getFile(), now)) throw new Error('백업하지 못했습니다. 외장하드의 남은 공간을 확인해 주세요.');
    return true;
  }
}
async function same(a, b) {
  if (a.size !== b.size) return false;
  const [x, y] = (await Promise.all([a.arrayBuffer(), b.arrayBuffer()])).map((v) => new Uint8Array(v));
  return x.every((v, i) => v === y[i]);
}
export async function openDir(root, path) { let dir = root; for (const p of path) dir = await dir.getDirectoryHandle(p, { create: true }); return dir; }
// 새 문서 쓰기. 같은 이름의 문서가 있으면 먼저 백업합니다.
export async function put(dir, name, blob, path) {
  try { await backup({ name, dir, handle: await dir.getFileHandle(name) }); } catch (e) { if (e.name !== 'NotFoundError') throw e; }
  await write(dir, name, blob);
  return { name, path, dir, handle: await dir.getFileHandle(name) };
}
// 고치기 전 파일을 백업한 뒤 저장합니다. 그사이 한글에서 고친 파일은 덮어쓰지 않습니다.
export async function save(file, blob) {
  const now = await file.handle.getFile();
  if (file.modified && now.lastModified !== file.modified) throw new Error('파일을 연 뒤에 다른 프로그램에서 고쳤습니다. 내려받기로 따로 저장한 뒤 비교해 주세요.');
  await backup(file);
  try { await write(file.dir, file.handle.name, blob); } catch { throw new Error('저장하지 못했습니다. 한글에서 이 파일을 닫고 다시 눌러 주세요.'); }
  file.modified = (await file.handle.getFile()).lastModified;
}
// 새 학년도 폴더. from을 주면 그 학년도의 첫 폴더 문서를 이름만 바꿔 복사합니다.
export async function makeYear(root, folders, year, from) {
  const top = await root.getDirectoryHandle(`${year}학년도`, { create: true }), dirs = {};
  for (const n of folders) dirs[n] = await top.getDirectoryHandle(n, { create: true });
  if (!from) return 0;
  let n = 0;
  for (const f of (await list(root, /\.hwpx$/i)).filter((x) => x.path[0] === `${from}학년도` && x.path[1] === folders[0])) {
    let dir = dirs[folders[0]];
    for (const p of f.path.slice(2)) dir = await dir.getDirectoryHandle(p, { create: true });
    const name = f.name.replaceAll(String(from), String(year));
    try { await dir.getFileHandle(name); } catch { await write(dir, name, await f.handle.getFile()); n++; } // 이미 있는 파일은 그대로 둡니다
  }
  return n;
}
