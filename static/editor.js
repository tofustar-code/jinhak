// 한글 문서 편집 화면
import { makePrompt, masker, readAnswer } from './ai.js';
import { isOpen, items, route, say as words, state } from './app.js';
import { inspect, similar, years } from './check.js';
import { $, ask, button, dialog, download, el, toast } from './common.js';
import { toDocx } from './docx.js';
import { list, save, stamp } from './files.js';
import { openHwpx, ownTexts, paraText } from './hwpx.js';

const HEAD = /^\s*([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]\s*\.|\d{1,2}\s*\.\s*(?!\d)|[가-하]\s*\.\s|▣|■|【|제\s*\d+\s*[장절])/;
const isHead = (b, s) => s.length > 1 && s.length < 60 && HEAD.test(s) && !b.closest('td');
const level = (s) => (/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ제]/.test(s) ? 1 : /^[\d【]/.test(s) ? 2 : /^[가-하]/.test(s) ? 3 : 4);
const kids = (n, name) => [...n.children].filter((c) => c.localName === name);
let doc = null, cur = null, boxes = new Map(), urls = [], savedMark = '';
const mark = () => [...doc.changes].map(([p, c]) => c.type + paraText(p)).join('|');
export const unsaved = () => Boolean(doc && mark() !== savedMark);
export function closeEditor() { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; doc = cur = null; boxes = new Map(); document.body.classList.remove('editing'); }

export async function openEditor(target) {
  const f = target.file.file || await target.file.handle.getFile();
  if (f.size > 80e6) throw new Error('파일이 너무 큽니다.');
  const next = await openHwpx(await f.arrayBuffer());
  closeEditor();
  doc = next;
  cur = target;
  cur.file.modified = f.lastModified;
  savedMark = '';
  paint();
  scrollTo(0, 0);
}

// ---------- 그리기 ----------
function paint() {
  const paper = el('div', { class: 'paper', lang: 'ko' });
  boxes = new Map();
  for (const s of doc.sections) paper.append(...kids(s.xml.documentElement, 'p').map(block));
  $('#view').replaceChildren(
    el('div', { class: 'bar' }, button('목록', () => { if (!unsaved() || confirm('저장하지 않은 내용이 사라집니다. 나갈까요?')) route(); }), el('b', { class: 'file' }, cur.file.name),
      button('찾아 바꾸기', replaceDialog), button('점검', checkDialog), button('AI로 작업', aiDialog), button('바뀐 곳 0', changesDialog, { id: 'changed' }), button('내려받기', exportDialog), cur.file.handle && button('저장', saveNow, { class: 'main', id: 'save' })),
    el('div', { class: 'editor' }, el('nav', { class: 'outline', 'aria-label': '차례' }), paper));
  document.body.classList.add('editing');
  outline();
  count();
}
function outline() {
  const heads = [...boxes].filter(([p, b]) => isHead(b, paraText(p).trim()));
  $('.outline').replaceChildren(el('p', {}, '표시한 부분만 AI로 보냅니다.'), ...heads.map(([p, b]) => el('div', { class: `l${level(paraText(p).trim())}` }, el('input', { type: 'checkbox', 'aria-label': `${paraText(p).trim()} 부분을 AI로 보내기`, onchange: (e) => { b.classList.toggle('picked', e.target.checked); } }), button(paraText(p).trim(), () => flash(p)))));
  $('.outline').hidden = !heads.length;
}
function flash(p) { const b = boxes.get(p); if (!b) return; b.scrollIntoView({ block: 'center' }); b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
function block(p) {
  const wrap = el('div', { class: 'block' }), look = doc.look(p), objects = kids(p, 'run').flatMap((r) => [...r.children]).filter((c) => !['t', 'secPr', 'ctrl'].includes(c.localName));
  if (ownTexts(p).length || !objects.length) {
    const t = el('div', { class: 'para', contenteditable: 'plaintext-only', role: 'textbox', 'aria-label': '문단', spellcheck: 'false' });
    t.textContent = paraText(p);
    t.style.cssText = `font-size:${Math.min(26, Math.max(13, look.size * 1.25))}px;font-weight:${look.bold ? 700 : 400};color:${readable(look.color)};text-align:${look.align}`;
    t.addEventListener('input', () => { doc.setText(p, t.textContent); count(); });
    t.addEventListener('keydown', (e) => keys(e, p, t));
    boxes.set(p, wrap);
    wrap.append(t, el('div', { class: 'tools' }, button('문단 추가', () => insert(p, '').focus()), button('삭제', () => dropPara(p))));
  }
  for (const o of objects) {
    if (o.localName === 'tbl') wrap.append(el('div', { class: 'table' }, el('table', {}, kids(o, 'tr').map((tr) => el('tr', {}, kids(tr, 'tc').map((tc) => { const s = kids(tc, 'cellSpan')[0]; return el('td', { colspan: s?.getAttribute('colSpan'), rowspan: s?.getAttribute('rowSpan') }, kids(tc, 'subList').flatMap((l) => kids(l, 'p')).map(block)); }))))));
    else if (o.localName === 'pic') { const img = el('img', { alt: '문서에 든 그림' }); wrap.append(img); picture(o, img); } else { const inner = [...o.getElementsByTagNameNS('*', 'subList')].flatMap((l) => kids(l, 'p')); if (inner.length) wrap.append(el('div', { class: 'shape' }, inner.map(block))); }
  }
  return wrap;
}
// 흰 글씨처럼 화면에서 안 보이는 색은 검게 보여 줍니다. 저장할 때 원래 색은 그대로입니다.
function readable(c) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return r * 0.3 + g * 0.6 + b * 0.1 > 150 ? '#1d2125' : c; }
async function picture(o, img) {
  const d = doc, data = await d.image([...o.getElementsByTagNameNS('*', 'img')][0]?.getAttribute('binaryItemIDRef')).catch(() => null);
  if (!data || d !== doc) return;
  const u = URL.createObjectURL(new Blob([data.data], { type: data.type }));
  urls.push(u);
  img.src = u;
}
function keys(e, p, t) {
  if (e.isComposing) return;
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    const s = getSelection(), r = s.getRangeAt(0), pre = r.cloneRange();
    pre.selectNodeContents(t);
    pre.setEnd(r.startContainer, r.startOffset);
    const at = pre.toString().length, len = r.toString().length, all = t.textContent;
    t.textContent = all.slice(0, at);
    doc.setText(p, t.textContent);
    insert(p, all.slice(at + len)).focus();
  } else if (e.key === 'Backspace' && !t.textContent && doc.changes.get(p)?.type === 'add') { e.preventDefault(); const prev = boxes.get(p).previousElementSibling; dropPara(p); $('.para', prev || undefined)?.focus(); }
}
function insert(p, value) { const n = doc.addAfter(p, value), b = block(n); boxes.get(p).after(b); count(); return $('.para', b); }
function dropPara(p) {
  if (doc.drop(p)) { boxes.get(p)?.remove(); boxes.delete(p); } else sync(p);
  count();
}
const sync = (p) => { const t = boxes.get(p) && $('.para', boxes.get(p)); if (t && t.textContent !== paraText(p)) t.textContent = paraText(p); };
function count() {
  const n = doc.changes.size;
  $('#changed').textContent = `바뀐 곳 ${n}`;
  boxes.forEach((b, p) => b.classList.toggle('changed', doc.changes.has(p)));
}

// ---------- 저장과 내려받기 ----------
async function saveNow() {
  const b = $('#save');
  if (!unsaved()) return toast('바뀐 내용이 없습니다.');
  b.disabled = true;
  try { const m = mark(); await save(cur.file, await doc.save()); savedMark = m; toast("저장했습니다. 고치기 전 파일은 '이전 버전' 폴더에 있습니다."); } catch (e) { toast(e.message); }
  if (b.isConnected) b.disabled = false;
}
function exportDialog() {
  const base = `${cur.file.name.replace(/\.hwpx$/i, '')}_${stamp()}`;
  const go = (make, ext, word) => async (e) => { e.target.disabled = true; try { download(await make(), `${base}.${ext}`); if (!word) savedMark = mark(); d.close(); toast('내려받았습니다.'); } catch (err) { toast(err.message); e.target.disabled = false; } };
  const d = dialog('내려받기', el('p', {}, '한글 파일은 원래 서식을 그대로 지킵니다. 워드 파일은 글, 표, 그림만 옮기므로 모양이 조금 다릅니다.'),
    cur.area.secret && el('p', { class: 'warn' }, '워드 파일을 구글 문서로 열면 문서가 구글에 올라갑니다. 보안이 풀리기 전의 문서는 올리지 마세요.'),
    el('div', { class: 'row' }, button('한글(hwpx)', go(() => doc.save(), 'hwpx'), { class: 'm-main' }), button('워드(docx)', go(() => toDocx(doc), 'docx', true))),
    !cur.area.secret && el('p', { class: 'hint' }, '구글 문서로 쓰려면 워드 파일을 구글 드라이브에 올린 뒤 구글 문서로 엽니다.'), closer());
}
const closer = () => el('form', { method: 'dialog', class: 'm-actions' }, el('button', {}, '닫기'));

// ---------- 바뀐 곳 ----------
function changesDialog() {
  const box = el('ul', { class: 'items diff' }), draw = () => {
    box.replaceChildren(...[...doc.changes].map(([p, c]) => el('li', {}, el('div', { class: 'what' }, c.old && el('del', {}, c.old), c.type !== 'del' && el('ins', {}, paraText(p) || '(빈 문단)')), button('되돌리기', () => { const add = c.type === 'add'; doc.revert(p); if (c.type === 'del') { paint(); } else if (add) { boxes.get(p)?.remove(); boxes.delete(p); } else sync(p); count(); draw(); }))));
    if (!doc.changes.size) box.replaceChildren(el('li', {}, '바뀐 곳이 없습니다.'));
  };
  draw();
  dialog('바뀐 곳', box, closer()).classList.add('big');
}

// ---------- 찾아 바꾸기 ----------
function replaceDialog() {
  const a = el('input', { required: true, autocomplete: 'off' }), b = el('input', { autocomplete: 'off' }), info = el('p', { class: 'hint', role: 'status' });
  const hits = () => (a.value ? doc.all().filter((p) => paraText(p).includes(a.value)) : []);
  const tell = () => { const h = hits(); info.textContent = a.value ? `${h.reduce((n, p) => n + paraText(p).split(a.value).length - 1, 0)}곳에 있습니다.` : ''; };
  a.addEventListener('input', tell);
  const table = years(doc), d = dialog('찾아 바꾸기', table.length > 0 && el('div', {}, el('p', {}, '문서에 나온 연도'), el('div', { class: 'row' }, table.map(([y, n]) => button(`${y} (${n})`, () => { a.value = y; tell(); })))),
    el('form', { onsubmit: (e) => { e.preventDefault(); const h = hits(); if (!h.length) return; h.forEach((p) => { doc.setText(p, paraText(p).replaceAll(a.value, b.value)); sync(p); }); count(); d.close(); toast(`문단 ${h.length}개를 고쳤습니다. '바뀐 곳'에서 하나씩 되돌릴 수 있습니다.`); } },
      el('label', { class: 'm-field' }, el('span', {}, '찾을 말'), a), el('label', { class: 'm-field' }, el('span', {}, '바꿀 말'), b), info, el('div', { class: 'm-actions' }, button('첫 번째로 이동', () => { const [p] = hits(); if (p) { d.close(); flash(p); } }), button('취소', () => d.close()), el('button', { class: 'm-main' }, '모두 바꾸기'))));
}

// ---------- 점검 ----------
function checkDialog() {
  const found = inspect(doc, cur.file.name), more = el('div');
  const go = (p) => button('보기', () => { d.close(); flash(p); });
  const d = dialog('점검', el('p', {}, '이 PC에서만 살펴봅니다. 인터넷으로 보내지 않습니다.'),
    el('ul', { class: 'items' }, found.length ? found.slice(0, 200).map((x) => el('li', {}, el('div', { class: 'what' }, el('b', {}, x.what), el('small', {}, paraText(x.p).trim().slice(0, 90))), go(x.p))) : el('li', {}, '걸린 곳이 없습니다.')),
    cur.root && el('section', {}, el('h3', {}, '다른 문서와 비슷한 문장'), el('p', {}, '업무 폴더의 다른 문서와 70% 넘게 비슷한 문장을 찾습니다. 같은 폴더에 있는 문서와 양식 문구는 뺍니다.'), button('비교하기', async (e) => {
      e.target.disabled = true;
      try {
        const files = (await list(cur.root)).filter((f) => f.path.join('/') !== cur.file.path.join('/')), r = await similar(doc, files, (t) => { more.textContent = t; });
        more.replaceChildren(el('p', { class: 'hint' }, `문서 ${files.length - r.failed}개와 비교했습니다.${r.failed ? ` ${r.failed}개는 읽지 못했습니다.` : ''}`), el('ul', { class: 'items' }, r.list.length ? r.list.slice(0, 100).map((x) => el('li', {}, el('div', { class: 'what' }, el('b', {}, `${Math.round(x.score * 100)}% 비슷함`), el('p', {}, x.s), el('small', {}, `${[...x.f.path, x.f.name].join(' > ')}: ${x.other}`)), go(x.p))) : el('li', {}, '비슷한 문장이 없습니다.')));
      } catch (err) { more.textContent = err.message; }
      e.target.disabled = false;
    }), more), closer());
  d.classList.add('big');
}

// ---------- AI ----------
function scope() {
  const all = [...$('.paper').querySelectorAll('.para')], pOf = new Map([...boxes].map(([p, b]) => [$('.para', b), p])), picked = $('.outline input:checked');
  if (picked) {
    const out = [];
    let on = 0; // 표시한 제목부터, 같거나 더 큰 다음 제목 앞까지
    for (const t of all) {
      const s = t.textContent.trim();
      if (isHead(t.parentElement, s)) { if (on && level(s) <= on) on = 0; if (!on && t.parentElement.classList.contains('picked')) on = level(s); }
      if (on) out.push(pOf.get(t));
    }
    return { name: '차례에서 표시한 부분', paras: out };
  }
  return { name: '문서 전체', paras: all.map((t) => pOf.get(t)) };
}
function aiDialog() {
  const a = cur.area, locked = a.secret && !isOpen(cur.year), { name, paras } = scope(), jobs = locked ? a.plain : a.jobs, mask = masker(state.settings.hide);
  const pick = el('select', {}, jobs.map((j) => el('option', { value: j.id }, j.name))), extra = el('input', { maxlength: 1000, placeholder: '예: 2027학년도 모집 결과 부분을 특히 자세히' }), prompt = el('textarea', { rows: 9, 'aria-label': '보낼 명령문' }), info = el('p', { class: 'hint' }), answer = el('textarea', { rows: 7, 'aria-label': 'AI의 답' }), hide = el('input', { type: 'checkbox', checked: true }), facts = el('input', { type: 'checkbox', checked: true }), say = el('p', { role: 'status', class: 'hint' });
  prompt.readOnly = locked;
  const job = () => jobs.find((j) => j.id === pick.value);
  const build = () => {
    const j = job();
    facts.closest('label')?.toggleAttribute('hidden', locked || !j.use);
    if (locked) { prompt.value = j.text; info.textContent = '문서의 글은 들어 있지 않습니다.'; return; }
    const use = facts.checked && j.use ? j.use.map((id) => { const l = a.lists.find((x) => x.id === id), rows = items(a.id, id); return rows.length ? `${l.name}\n${rows.map((i) => `- ${l.fields.map(([k]) => i.data[k]).filter(Boolean).join(' / ')}`).join('\n')}` : ''; }).filter(Boolean).join('\n\n') : '';
    const full = makePrompt(j, paras, use, extra.value.trim());
    prompt.value = hide.checked ? mask.hide(full) : full;
    info.textContent = `${name}, ${prompt.value.length.toLocaleString()}자.${hide.checked ? ` 이름 ${mask.count(full)}곳을 가렸습니다.` : ' 이름을 가리지 않았습니다.'}${prompt.value.length > 40000 ? ' 길어서 답이 끊길 수 있습니다. 차례에서 부분만 표시해 나누어 보내 주세요.' : ''}`;
  };
  [pick, extra, hide, facts].forEach((x) => x.addEventListener('input', build));
  const send = (label, url) => button(label, async () => { try { await navigator.clipboard.writeText(prompt.value); } catch { prompt.select(); document.execCommand('copy'); } window.open(url, '_blank', 'noopener'); say.textContent = '명령문을 복사했습니다. 열린 창에 붙여 넣고, 받은 답을 아래에 붙여 주세요.'; });
  const review = () => {
    const text = mask.show(answer.value), j = job();
    if (!text.trim()) return toast('AI의 답을 먼저 붙여 넣어 주세요.');
    if (locked || j.opinion) return dialog('검토 의견', el('div', { class: 'opinion' }, text.split(/(\[\d+\])/).map((s) => { const m = s.match(/^\[(\d+)\]$/), p = !locked && m && paras[m[1] - 1]; return p ? button(s, () => { document.querySelectorAll('dialog').forEach((x) => x.close()); flash(p); }) : s; })), closer()).classList.add('big');
    const list = readAnswer(text, paras);
    if (!list.length) return toast('고칠 문단을 찾지 못했습니다. 답을 처음부터 끝까지 붙여 넣었는지 확인해 주세요.');
    applyDialog(list, () => d.close());
  };
  const d = dialog('AI로 작업', locked && el('p', { class: 'warn' }, words(a, cur.year ? 'ai' : 'outside', cur.year)),
    el('label', { class: 'm-field' }, el('span', {}, '할 일'), pick), !locked && el('label', { class: 'm-field' }, el('span', {}, '덧붙일 요청'), extra),
    !locked && el('label', { class: 'm-check' }, hide, el('span', {}, '이름 가리기', el('small', {}, '가릴 이름은 설정에서 고칩니다.'))), el('label', { class: 'm-check' }, facts, el('span', {}, '지표, 새 자료, 과제를 함께 보내기')),
    el('label', { class: 'm-field' }, el('span', {}, '보낼 명령문'), prompt), info,
    el('div', { class: 'row' }, state.claude && button('Claude로 바로 작업', async (e) => {
      const b = e.target;
      b.disabled = true;
      say.textContent = 'Claude가 작업하고 있습니다. 길면 1분쯤 걸립니다.';
      try { const r = await ask('claude', { area: a.id, year: cur.year, plain: locked ? job().id : undefined, prompt: prompt.value }); answer.value = r.text; say.textContent = r.cut ? '답이 길어 끝이 잘렸습니다. 부분을 나누어 보내 주세요.' : '답을 받았습니다. 내용을 확인하고 적용해 주세요.'; if (!r.cut) review(); } catch (err) { say.textContent = err.message; }
      b.disabled = false;
    }, { class: 'm-main' }), send('복사하고 Claude 열기', 'https://claude.ai/new'), send('복사하고 Gemini 열기', 'https://gemini.google.com/app'), send('복사하고 ChatGPT 열기', 'https://chatgpt.com/')), say,
    el('label', { class: 'm-field' }, el('span', {}, 'AI의 답'), answer), el('div', { class: 'm-actions' }, button('닫기', () => { if (!answer.value.trim() || confirm('받은 답이 사라집니다. 닫을까요?')) d.close(); }), button(locked ? '답 보기' : '답 확인하기', review, { class: 'm-main' })));
  d.classList.add('big');
  build();
}
function applyDialog(list, after) {
  const checks = list.map(() => el('input', { type: 'checkbox', checked: true, 'aria-label': '이 내용 적용' })), name = { edit: '수정', add: '추가', del: '삭제' };
  const d = dialog(`고칠 곳 ${list.length}개`, el('p', {}, '수치와 사실은 직접 확인한 뒤 적용해 주세요.'), el('ul', { class: 'items diff' }, list.map((c, i) => el('li', {}, checks[i], el('div', { class: 'what' }, el('small', {}, name[c.kind]), c.kind !== 'add' && el('del', {}, paraText(c.p)), c.kind !== 'del' && el('ins', {}, c.text))))),
    el('div', { class: 'm-actions' }, button('취소', () => d.close()), button('표시한 것 적용', () => {
      const use = list.filter((_, i) => checks[i].checked), tail = new Map();
      use.filter((c) => c.kind === 'edit').forEach((c) => { doc.setText(c.p, c.text); sync(c.p); });
      use.filter((c) => c.kind === 'add').forEach((c) => { const n = doc.addAfter(tail.get(c.p) || c.p, c.text); boxes.get(tail.get(c.p) || c.p)?.after(block(n)); tail.set(c.p, n); });
      use.filter((c) => c.kind === 'del').forEach((c) => dropPara(c.p));
      count();
      d.close();
      after();
      toast(`${use.length}곳을 고쳤습니다. 저장을 눌러야 파일에 남습니다.`);
    }, { class: 'm-main' })));
  d.classList.add('big');
}
