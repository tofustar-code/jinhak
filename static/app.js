// 진학관리: 로그인, 첫 화면, 업무별 화면, 설정
import { batchDialog, working } from './batch.js';
import { $, ask, button, dialog, download, el, formDialog, session, toast } from './common.js';
import { closeEditor, openEditor, unsaved } from './editor.js';
import { backup, canOpenFolder, forget, known, list, makeYear, pick, reopen, stamp } from './files.js';

export let state = null;
let turn = 0, here = '';
const DONE = new Set(['끝남', '완료', '확정']), view = $('#view');
const areaOf = (id) => state.areas.find((a) => a.id === id);
export const items = (area, list) => state.items.filter((i) => i.area === area && (!list || i.list === list));
const yearOf = (a) => { const y = +sessionStorage.getItem(`year-${a.id}`); return state.settings.years.includes(y) ? y : state.settings.years[0]; };
const daysLeft = (d) => Math.round((Date.parse(d) - Date.parse(state.today)) / 864e5);
const dueText = (d) => { const n = daysLeft(d), [, m, day] = d.split('-').map(Number); return `${m}월 ${day}일 (${n === 0 ? '오늘' : n > 0 ? `${n}일 남음` : `${-n}일 지남`})`; };
// 잠긴 업무의 문서는 정한 날의 다음 날부터 AI로 보낼 수 있습니다.
export const say = (a, key, year, day) => a.words[key].replace('{year}', year).replace('{day}', day);
export const isOpen = (year) => Boolean(state.settings.openAfter[year]) && state.today > state.settings.openAfter[year];

function show(on) { $('#login').hidden = on; $('#app').hidden = !on; }
session.ended = () => { session.set(''); if (unsaved() || working()) { toast('로그인 시간이 끝났습니다. 고치던 문서를 먼저 저장한 뒤 화면을 새로 고쳐 주세요.'); return; } state = null; closeEditor(); view.replaceChildren(); document.querySelectorAll('dialog').forEach((d) => d.remove()); show(false); };
function start(s) {
  state = s;
  $('#areas').replaceChildren(...s.areas.map((a) => el('a', { href: `#${a.id}` }, a.name)));
  show(true);
  route();
}
addEventListener('hashchange', () => {
  if (location.hash === here) return;
  if (unsaved() && !confirm('저장하지 않은 문서가 있습니다. 나갈까요?')) { history.replaceState(null, '', here || '#'); return; }
  route();
  scrollTo(0, 0);
});
addEventListener('beforeunload', (e) => { if (unsaved() || working()) e.preventDefault(); });

export function route() {
  if (!state) return;
  here = location.hash;
  closeEditor();
  const [id, tab] = here.slice(1).split('/'), a = areaOf(id);
  document.title = a ? `${a.name} | 진학관리` : '진학관리';
  $('#areas').querySelectorAll('a').forEach((x) => { if (x.hash === `#${id}`) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
  if (a) area(a, tab); else home();
}

// ---------- 첫 화면 ----------
function home() {
  const due = state.items.filter((i) => i.data.due && /^\d{4}-\d\d-\d\d$/.test(i.data.due) && !DONE.has(i.data.state)).sort((x, y) => x.data.due.localeCompare(y.data.due)).slice(0, 8);
  view.replaceChildren(
    el('h1', {}, '업무'),
    el('ul', { class: 'cards' }, state.areas.map((a) => {
      const left = items(a.id).filter((i) => i.data.state && !DONE.has(i.data.state)).length;
      return el('li', {}, el('h2', {}, a.name), el('p', {}, a.text), el('p', { class: 'count' }, left ? `남은 일 ${left}개` : '남은 일이 없습니다.'),
        el('div', { class: 'row' }, a.links ? linkButtons(a.links.slice(0, 2)) : el('a', { class: 'btn main', href: `#${a.id}/docs` }, '문서 고치기'), el('a', { class: 'btn', href: `#${a.id}/${a.lists[0].id}` }, a.lists[0].name)));
    })),
    el('section', { class: 'panel' }, el('h2', {}, '다가오는 마감'), due.length ? el('ul', { class: 'items' }, due.map((i) => el('li', {}, el('div', { class: 'what' }, el('b', {}, i.data.title), el('small', {}, areaOf(i.area).name)), el('span', { class: daysLeft(i.data.due) < 0 ? 'late' : '' }, dueText(i.data.due)), el('a', { class: 'btn', href: `#${i.area}/${i.list}` }, '열기')))) : el('p', { class: 'hint' }, '마감을 적은 일이 없습니다. 각 업무의 할 일에 마감을 적으면 여기에 모입니다.')));
}
const linkButtons = (links) => links.map((l) => el('a', { class: `btn ${l.main ? 'main' : ''}`, href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.name));

// ---------- 업무 화면 ----------
function area(a, tab) {
  const tabs = [...(a.docs ? [['docs', '문서']] : []), ...a.lists.map((l) => [l.id, l.name])], now = tabs.some(([t]) => t === tab) ? tab : tabs[0][0];
  const body = el('div'), year = a.years && yearOf(a);
  const chooser = a.years && el('div', { class: 'row' }, el('label', { class: 'year' }, '학년도', el('select', { onchange: (e) => { sessionStorage.setItem(`year-${a.id}`, e.target.value); route(); } }, state.settings.years.map((y) => el('option', { value: y, selected: y === year }, y)))), button('새 학년도', () => addYear(a)));
  view.replaceChildren(el('div', { class: 'title' }, el('div', {}, el('h1', {}, a.name), el('p', {}, a.text)), chooser, a.links && el('div', { class: 'row' }, linkButtons(a.links))),
    el('nav', { class: 'tabs', 'aria-label': `${a.name} 메뉴` }, tabs.map(([t, name]) => el('a', { href: `#${a.id}/${t}`, 'aria-current': t === now && 'page' }, name))), body);
  if (now === 'docs') docs(a, year, body); else listView(a, a.lists.find((l) => l.id === now), year, body);
}

// ---------- 목록 ----------
// across: 학년도와 관계없이 모두 보이고, 묶음마다 접었다 폅니다.
const unfolded = new Set();
function listView(a, def, year, body) {
  const all = items(a.id, def.id).filter((i) => !year || def.across || +i.data.year === year).sort((x, y) => (def.across ? y.data.year - x.data.year : 0) || (def.sort ? DONE.has(x.data.state) - DONE.has(y.data.state) || (x.data.due || '9').localeCompare(y.data.due || '9') : 0) || (def.id === 'form' ? x.data.title.localeCompare(y.data.title, 'ko') : 0) || (def.id === 'source' ? (y.data.date || '').localeCompare(x.data.date || '') : 0));
  const label = (i) => def.fields.filter(([k, , t]) => !['title', 'year', 'state'].includes(k) && !/long|url/.test(t) && i.data[k]).map(([k, name, t]) => (def.labels ? `${name} ` : '') + (t === 'date' && k === 'due' ? dueText(i.data[k]) : i.data[k])).join(', ') || null;
  const states = def.fields.find(([k]) => k === 'state')?.[3], long = def.fields.filter(([, , t]) => t.startsWith('long')).map(([k]) => k);
  const edit = (i) => formDialog(i ? `${def.one} 수정` : `${def.one} 추가`, def.fields.filter(([k]) => k !== 'year' || def.across || !year), i?.data || (def.across ? { year: String(year) } : {}), (v) => save({ ...(i || { area: a.id, list: def.id }), data: { ...v, ...(year && !def.across ? { year: String(year) } : {}) } }), def.warn);
  const row = (i) => el('li', { class: DONE.has(i.data.state) && 'done' }, el('div', { class: 'what' }, el('b', {}, def.across ? `${i.data.year}학년도` : i.data.title), label(i) && el('small', {}, label(i)), long.map((k) => i.data[k] && el('p', {}, i.data[k])), i.data.url && el('a', { href: i.data.url, target: '_blank', rel: 'noopener noreferrer' }, '자료 열기')),
    states && el('select', { 'aria-label': `${i.data.title} 상태`, onchange: async (e) => { e.target.disabled = true; try { await save({ ...i, data: { ...i.data, state: e.target.value } }); } catch (err) { toast(err.message); route(); } } }, !i.data.state && el('option', { value: '' }, '상태'), states.map((s) => el('option', { selected: s === i.data.state }, s))),
    el('div', { class: 'row' }, button('수정', () => edit(i)), button('삭제', () => removeItem(i), { class: 'danger' })));
  const groups = def.group ? [...new Set(all.map((i) => i.data[def.group] || '그 밖'))] : [null];
  body.replaceChildren(el('section', { class: 'panel' }, el('div', { class: 'head' }, el('h2', {}, year && !def.across ? `${year}학년도 ${def.name}` : def.name), button(`${def.one} 추가`, () => edit(), { class: 'main' })),
    def.warn && el('p', { class: 'warn' }, def.warn), def.ai && el('p', { class: 'hint' }, '문서를 AI로 고칠 때 참고 자료로 함께 넣을 수 있습니다.'),
    all.length ? groups.map((g) => { const ul = el('ul', { class: 'items' }, all.filter((i) => !g || (i.data[def.group] || '그 밖') === g).map(row)); return def.across ? el('details', { open: unfolded.has(g), ontoggle: (e) => (e.target.open ? unfolded.add(g) : unfolded.delete(g)) }, el('summary', {}, g), ul) : [g && el('h3', {}, g), ul]; }) : el('p', { class: 'hint' }, '아직 없습니다.')));
}
async function save(i) {
  const { item } = await ask('save', i), n = state.items.findIndex((x) => x.id === item.id);
  if (n < 0) state.items.push(item); else state.items[n] = item;
  route();
  toast('저장했습니다.');
}
async function removeItem(i) {
  if (!confirm(`'${i.data.title}'을(를) 삭제할까요?`)) return;
  try {
    await ask('remove', { id: i.id });
    state.items = state.items.filter((x) => x.id !== i.id);
    route();
    toast('삭제했습니다.', '되돌리기', () => save({ area: i.area, list: i.list, data: i.data }).catch((e) => toast(e.message)));
  } catch (err) { toast(err.message); }
}

// ---------- 문서 ----------
async function docs(a, year, body) {
  const my = ++turn, paint = (...c) => { if (my === turn && body.isConnected) body.replaceChildren(...c.flat().filter(Boolean)); };
  const one = el('input', { type: 'file', accept: '.hwpx', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (f) open(a, { name: f.name.normalize('NFC'), path: [], file: f }, year); } });
  const single = [button('파일 하나 열기', () => one.click()), one], lock = a.secret && lockNote(a, year);
  const go = (fn) => async () => { try { if (await fn()) docs(a, year, body); } catch (e) { if (e.name !== 'AbortError') toast(e.message); } };
  if (!canOpenFolder) return paint(lock, el('section', { class: 'panel' }, el('h2', {}, '문서 열기'), el('p', {}, '이 브라우저에서는 폴더를 열 수 없습니다. 파일을 하나씩 열고 내려받아 저장해 주세요. Edge, Chrome, 웨일에서는 폴더를 바로 엽니다.'), el('div', { class: 'row' }, single)));
  const { root, ready } = await known(a);
  if (!ready) return paint(lock, el('section', { class: 'panel' }, el('h2', {}, '업무 폴더 열기'), el('p', {}, `외장하드의 4. 진학 > ${a.folder} 폴더를 고릅니다. 문서는 이 PC에서만 열리고 인터넷으로 보내지 않습니다.`), el('div', { class: 'row' }, root && button('전에 쓰던 폴더 열기', go(() => reopen(a, root)), { class: 'main' }), button('폴더 고르기', go(() => pick(a)), { class: root ? '' : 'main' }), single)));
  paint(lock, el('p', { class: 'hint' }, '문서를 찾고 있습니다…'));
  try {
    const all = await list(root), files = all.filter((f) => !year || f.path[0] === `${year}학년도`), groups = Map.groupBy ? Map.groupBy(files, (f) => f.path.join(' > ')) : files.reduce((m, f) => m.set(f.path.join(' > '), [...(m.get(f.path.join(' > ')) || []), f]), new Map());
    // 고른 학년도에 문서가 없으면 문서가 있는 가장 최근 학년도를 양식으로 씁니다
    const from = year && !files.length ? Math.max(0, ...all.map((f) => +(f.path[0]?.match(/^(\d{4})학년도$/)?.[1] || 0)).filter((y) => y < year)) || year : year, forms = from === year ? files : all.filter((f) => f.path[0] === `${from}학년도`);
    paint(lock, el('section', { class: 'panel' }, el('div', { class: 'head' }, el('h2', {}, `문서 ${files.length}개`), a.batch && button('새 문서 일괄 작성', () => batchDialog(a, from, year, forms, root, (f) => open(a, f, year), () => { if (body.isConnected) route(); }), { class: 'main' }), button('모두 백업', backupAll(files)), single, button('폴더 바꾸기', go(() => pick(a)))),
      files.length ? [...groups].map(([path, list], n) => el('details', { open: n < 3 || groups.size < 6 }, el('summary', {}, path || a.folder), el('ul', { class: 'items' }, list.map((f) => el('li', {}, el('div', { class: 'what' }, f.name), /\.hwpx$/i.test(f.name) ? button('열기', () => open(a, f, year)) : el('small', {}, '비교할 때만 읽습니다')))))) : el('p', { class: 'hint' }, year ? `'${year}학년도' 폴더에 한글 문서가 없습니다.` : '한글 문서가 없습니다.')));
  } catch (e) { paint(lock, el('section', { class: 'panel' }, el('p', { class: 'm-error' }, e.message), el('div', { class: 'row' }, button('폴더 다시 고르기', go(() => pick(a)), { class: 'main' }), single))); }
}
const backupAll = (files) => async (e) => {
  const b = e.target;
  b.disabled = true;
  try { let n = 0; for (const [i, f] of files.entries()) { b.textContent = `백업 ${i + 1} / ${files.length}`; if (await backup(f)) n++; } toast(n ? `문서 ${n}개를 각 폴더의 백업 폴더에 저장했습니다.` : '오늘 백업한 뒤로 바뀐 문서가 없습니다.'); } catch (err) { toast(err.message); }
  b.textContent = '모두 백업';
  b.disabled = false;
};
async function open(a, f, year) {
  const owner = !a.secret && state.areas.find((x) => x.secret && x.marks && new RegExp(x.marks).test(f.name));
  if (owner) return toast(owner.words.elsewhere);
  const { root } = a.docs && canOpenFolder ? await known(a) : {};
  try { await openEditor({ area: a, file: f, root, year: a.years ? +(f.path[0]?.match(/^(\d{4})학년도$/)?.[1] || 0) : year }); } catch (e) { toast(e.message); }
}
function lockNote(a, year) {
  const day = state.settings.openAfter[year], free = isOpen(year);
  return el('p', { class: free ? 'hint box' : 'warn' }, el('span', {}, say(a, free ? 'open' : day ? 'locked' : 'noDay', year, day)),
    button(a.words.day, () => formDialog(`${year}학년도 ${a.words.day}`, [['day', '날짜', 'date']], { day }, async (v) => { state.settings = (await ask('settings', { year, openAfter: v.day })).settings; route(); }, a.words.dayHint)));
}
function addYear(a) {
  const last = state.settings.years[0];
  const copy = el('input', { type: 'checkbox' }), num = el('input', { inputmode: 'numeric', value: last + 1, required: true }), error = el('p', { class: 'm-error', hidden: true });
  const d = dialog('새 학년도', el('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      const { root, ready } = canOpenFolder ? await known(a) : {}, y = Number(num.value);
      state.settings = (await ask('settings', { year: y })).settings;
      sessionStorage.setItem(`year-${a.id}`, y);
      const n = ready ? await makeYear(root, a.folders, y, copy.checked && y !== last ? last : 0) : 0;
      d.close();
      route();
      toast(ready ? `${y}학년도 폴더를 만들었습니다.${n ? ` 문서 ${n}개를 복사했습니다.` : ''}` : `${y}학년도를 추가했습니다. 문서 폴더를 먼저 열면 폴더도 함께 만듭니다.`);
    } catch (err) { error.textContent = err.message; error.hidden = false; }
  } }, el('label', { class: 'm-field' }, el('span', {}, '학년도'), num), el('label', { class: 'm-check' }, copy, el('span', {}, say(a, 'copy', last), el('small', {}, a.words.copyHint))), error, el('div', { class: 'm-actions' }, button('취소', () => d.close()), el('button', { class: 'm-main' }, '추가'))));
}

// ---------- 설정과 백업 ----------
$('#settings').addEventListener('click', () => {
  const names = el('textarea', { rows: 6 }), file = el('input', { type: 'file', accept: '.json', hidden: true, onchange: async (e) => {
    try {
      const b = JSON.parse(await e.target.files[0].text());
      if (b.kind !== 'jinhak') throw new Error('진학관리 백업 파일이 아닙니다.');
      if (!confirm(`지금 목록을 모두 지우고 백업 파일의 내용 ${b.items.length}개로 바꿀까요?`)) return;
      start(await ask('restore', { items: b.items, settings: b.settings }));
      d.close();
      toast('되살렸습니다.');
    } catch (err) { toast(err instanceof SyntaxError ? '진학관리 백업 파일이 아닙니다.' : err.message); }
  } });
  names.value = state.settings.hide.join('\n');
  const d = dialog('설정',
    el('label', { class: 'm-field' }, el('span', {}, 'AI에 보낼 때 가릴 이름'), names, el('small', {}, '한 줄에 하나씩 적습니다. 보낼 때 {이름1}처럼 바꾸고, 답을 받으면 원래 이름으로 되돌립니다.')),
    el('div', { class: 'm-actions' }, button('이름 저장', async () => { try { state.settings = (await ask('settings', { hide: names.value.split('\n') })).settings; toast('저장했습니다.'); } catch (e) { toast(e.message); } }, { class: 'm-main' })),
    el('h3', {}, '목록 백업'), el('p', {}, '과제, 지표, 할 일을 파일로 남깁니다. 문서는 들어 있지 않습니다.'),
    el('div', { class: 'row' }, button('내려받기', () => download(new Blob([JSON.stringify({ kind: 'jinhak', items: state.items, settings: state.settings }, null, 1)], { type: 'application/json' }), `진학관리-백업-${stamp().slice(0, 10)}.json`)), button('백업 파일로 복원', () => file.click()), file),
    el('h3', {}, '이 PC'), el('p', {}, `Claude 바로 작업: ${state.claude ? '사용할 수 있습니다.' : 'API 키가 없어 명령문을 복사해서 씁니다.'}`),
    el('div', { class: 'row' }, button('접속 기록', async () => { try { const { logs } = await ask('logs'); dialog('접속 기록', el('ul', { class: 'items logs' }, logs.map((l) => el('li', {}, el('span', {}, new Date(l.at).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })), el('span', { class: 'what' }, [l.kind, l.detail].filter(Boolean).join(', '))))), el('form', { method: 'dialog', class: 'm-actions' }, el('button', {}, '닫기'))); } catch (e) { toast(e.message); } }), button('기억한 폴더 지우기', async () => { await forget(); route(); toast('이 PC에서 기억한 폴더를 지웠습니다.'); })),
    el('form', { method: 'dialog', class: 'm-actions' }, el('button', {}, '닫기')));
});
$('#logout').addEventListener('click', async () => { if (unsaved() && !confirm('저장하지 않은 문서가 있습니다. 로그아웃할까요?')) return; closeEditor(); try { await ask('logout'); } catch { /* 이미 끊긴 상태 */ } session.set(''); location.reload(); });
$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target, error = $('.m-error', form), b = $('button', form);
  error.hidden = true;
  b.disabled = true;
  b.textContent = '확인하는 중…';
  try { const r = await ask('login', { password: form.password.value }); session.set(r.admin); form.reset(); start(r.state); } catch (err) { error.textContent = err.message; error.hidden = false; }
  b.disabled = false;
  b.textContent = '로그인';
});
if (session.get()) ask('state').then(start, (e) => toast(e.message));
