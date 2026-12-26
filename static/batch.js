// 새 문서 일괄 작성: 기존 문서를 양식으로 삼아 명령 한 줄로 여러 문서를 씁니다.
import { applyAnswer, factsOf, makePrompt, masker, readAnswer } from './ai.js';
import { isOpen, items, say as words, state } from './app.js';
import { ask, button, dialog, el, toast } from './common.js';
import { backup, makeYear, openDir, put } from './files.js';
import { openHwpx, paraText } from './hwpx.js';

const API_SIZE = 6000, PASTE_SIZE = 15000; // 한 번에 보내는 글자 수. 붙여 넣을 때는 횟수를 줄이려고 크게 나눕니다
const AI = [['Claude', 'https://claude.ai/new'], ['Gemini', 'https://gemini.google.com/app'], ['ChatGPT', 'https://chatgpt.com/']];
let running = false;
export const working = () => running;
const sizeOf = (list) => list.reduce((n, p) => n + paraText(p).length, 0);
function take(list, size) { let n = 0, i = 0; while (i < list.length && (i === 0 || n + paraText(list[i]).length <= size)) n += paraText(list[i++]).length; return list.slice(0, i); }

export function batchDialog(a, year, want, files, root, open, redraw) {
  const now = new Date(), month = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}`;
  const command = el('textarea', { rows: 2, maxlength: 1000, placeholder: `예: ${a.batch.examples[0]}` }), to = el('input', { inputmode: 'numeric', value: want || '' }), move = el('input', { type: 'checkbox', checked: true }), error = el('p', { class: 'm-error', role: 'alert', hidden: true }), lock = el('p', { class: 'warn' });
  const target = () => (year ? Number(to.value) : 0), locked = () => a.secret && !(isOpen(year) && isOpen(target()));
  const rename = (name) => (year && target() !== year ? name.replaceAll(String(year), String(target())) : name.replace(/20\d\d\.\s?\d{1,2}(?=\))/, month));
  const list = files.filter((f) => /\.hwpx$/i.test(f.name)).map((f) => ({ f, use: el('input', { type: 'checkbox', checked: a.folders ? f.path[1] === a.folders[0] : !f.path.some((p) => /참고|자료/.test(p)), 'aria-label': `${f.name}을 양식으로 쓰기` }), name: el('input', { value: rename(f.name), 'aria-label': '새 문서 이름' }), edited: false }));
  list.forEach((x) => x.name.addEventListener('input', () => { x.edited = true; }));
  const sync = () => {
    if (!year || /^20\d\d$/.test(to.value)) list.forEach((x) => { if (!x.edited) x.name.value = rename(x.f.name); });
    const no = locked();
    aiPart.hidden = no;
    lock.hidden = !no;
    if (no) lock.textContent = words(a, 'batch', target() || year);
    aiButtons.forEach((b) => { b.hidden = no; });
  };
  command.addEventListener('input', () => { const y = command.value.match(/20\d\d/g); if (year && y) { to.value = Math.max(...y); } sync(); });
  to.addEventListener('input', sync);
  const aiPart = el('div', {}, el('label', { class: 'm-field' }, el('span', {}, '명령'), command), el('div', { class: 'row' }, a.batch.examples.map((t) => button(t, () => { command.value = t; command.dispatchEvent(new Event('input')); }))));
  const start = (mode) => async () => {
    error.hidden = true;
    try {
      const jobs = list.filter((x) => x.use.checked).map((x) => ({ file: x.f, name: `${x.name.value.trim().replace(/\.hwpx$/i, '').replace(/[\\/:*?"<>|]/g, ' ')}.hwpx` })), y = target();
      if (!jobs.length) throw new Error('양식으로 쓸 문서를 하나 이상 골라 주세요.');
      if (year && !(y >= 2020 && y <= 2100 && y % 1 === 0)) throw new Error('학년도를 확인해 주세요.');
      if (mode !== 'copy' && !command.value.trim()) throw new Error('무엇을 쓸지 명령을 적어 주세요.');
      if (jobs.some((j) => j.name === '.hwpx')) throw new Error('새 문서 이름을 적어 주세요.');
      jobs.forEach((j) => { j.path = year ? [`${y}학년도`, ...j.file.path.slice(1)] : j.file.path; });
      if (new Set(jobs.map((j) => [...j.path, j.name].join('/'))).size < jobs.length) throw new Error('이름이 같은 새 문서가 있습니다. 이름을 다르게 적어 주세요.');
      if (mode === 'copy' && jobs.some((j) => j.name === j.file.name && y === (year || 0))) throw new Error(year ? '학년도나 파일 이름을 바꿔 주세요.' : '파일 이름을 바꿔 주세요.');
      if (year && y !== year) { if (!state.settings.years.includes(y)) state.settings = (await ask('settings', { year: y })).settings; await makeYear(root, a.folders, y, 0); }
      d.close();
      run({ a, year, to: y, jobs, root, mode, command: command.value.trim(), move: move.checked, open, redraw });
    } catch (e) { error.textContent = e.message; error.hidden = false; }
  };
  const aiButtons = [state.claude && button('Claude로 모두 작성', start('claude'), { class: 'm-main' }), button('명령문 복사해서 작성', start('paste'), { class: state.claude ? '' : 'm-main' })].filter(Boolean);
  const d = dialog('새 문서 일괄 작성', lock, aiPart, year && el('label', { class: 'm-field' }, el('span', {}, '새 문서의 학년도'), to),
    el('h3', {}, '양식으로 쓸 문서와 새 이름'), el('ul', { class: 'items batch' }, list.length ? list.map((x) => el('li', {}, x.use, el('div', { class: 'what' }, el('small', {}, [...x.f.path.slice(year ? 1 : 0), x.f.name].join(' > ')), x.name))) : el('li', {}, '한글(hwpx) 문서가 없습니다.')),
    el('label', { class: 'm-check' }, move, el('span', {}, '기존 문서는 백업 폴더로 옮기기', el('small', {}, '새 문서와 같은 폴더에 있을 때만 옮깁니다. 끄면 백업만 하고 그대로 둡니다.'))),
    error, el('div', { class: 'm-actions' }, button('취소', () => d.close()), button('AI 없이 양식만 복사', start('copy')), aiButtons));
  d.classList.add('big');
  sync();
}

function run(o) {
  const { a, year, to, jobs, root, open, redraw } = o, mask = masker(state.settings.hide), facts = factsOf(a, a.batch.use, items), step = el('div'), now = el('p', { class: 'hint', role: 'status' });
  let mode = o.mode, stop = false, giveUp = () => {};
  jobs.forEach((j) => { j.say = el('small', {}, '기다리는 중'); j.act = el('span'); });
  const end = button('그만두기', () => { if (!running) { d.close(); return; } if (!confirm('작성을 멈출까요? 다 쓴 문서는 남고, 쓰던 문서는 사라집니다.')) return; stop = true; end.disabled = true; now.textContent = '멈추는 중입니다…'; giveUp(); });
  const d = dialog('새 문서 일괄 작성', now, el('ul', { class: 'items' }, jobs.map((j) => el('li', {}, el('div', { class: 'what' }, el('b', {}, j.name), j.say), j.act))), step, el('div', { class: 'm-actions' }, end));
  d.classList.add('big');
  d.addEventListener('cancel', (e) => { e.preventDefault(); end.click(); });

  // 명령문을 복사해 다른 AI에서 답을 받아 오는 단계. 답, 'skip', 'claude' 가운데 하나를 돌려줍니다.
  const paste = (prompt, why, paras) => new Promise((done) => {
    giveUp = () => { step.replaceChildren(); done(null); };
    const finish = (v) => { step.replaceChildren(); giveUp = () => {}; done(v); };
    const box = el('textarea', { rows: 6, readonly: true, 'aria-label': '보낼 명령문' }), answer = el('textarea', { rows: 6, 'aria-label': 'AI의 답' }), tell = el('p', { class: 'hint', role: 'status' });
    box.value = prompt;
    const send = ([name, url]) => button(`복사하고 ${name} 열기`, async () => { try { await navigator.clipboard.writeText(prompt); } catch { box.select(); document.execCommand('copy'); } window.open(url, '_blank', 'noopener'); tell.textContent = '복사했습니다. 열린 창에 붙여 넣고, 받은 답을 아래에 붙여 주세요.'; });
    step.replaceChildren(why && el('p', { class: 'warn' }, why), el('label', { class: 'm-field' }, el('span', {}, '보낼 명령문'), box), el('div', { class: 'row' }, AI.map(send)), tell, el('label', { class: 'm-field' }, el('span', {}, 'AI의 답'), answer),
      el('div', { class: 'row' }, button('답 넣고 계속', () => { if (readable(answer.value, paras)) finish(answer.value); else toast('고칠 문단을 찾지 못했습니다. 답을 처음부터 끝까지 붙여 넣어 주세요.'); }, { class: 'm-main' }), button('이 부분은 그대로 두기', () => finish('skip')), state.claude && button('Claude로 다시 시도', () => finish('claude'))));
    step.scrollIntoView({ block: 'nearest' });
  });
  const readable = (t, paras) => /고칠 것 없음/.test(t) || readAnswer(mask.show(t), paras).length > 0;

  async function write(j, n) {
    const doc = await openHwpx(await (await j.file.handle.getFile()).arrayBuffer());
    if (mode === 'copy') { if (year && to !== year) doc.all().forEach((p) => doc.setText(p, paraText(p).replaceAll(`${year}학년도`, `${to}학년도`))); return doc; }
    let rest = doc.all().filter((p) => paraText(p).trim()), size = API_SIZE, before = '', why = '';
    const total = sizeOf(rest);
    while (rest.length) {
      if (stop) return null;
      const part = take(rest, mode === 'claude' ? size : PASTE_SIZE), pct = Math.round((1 - sizeOf(rest) / Math.max(1, total)) * 100);
      now.textContent = `문서 ${n + 1} / ${jobs.length}, ${pct}% ${mode === 'claude' ? '썼습니다. Claude가 쓰고 있습니다.' : '썼습니다. 아래 명령문을 AI에 붙여 넣어 주세요.'}`;
      j.say.textContent = `쓰는 중 ${pct}%`;
      const prompt = mask.hide(makePrompt(a.batch, part, [facts, before && `바로 앞부분의 새 글(이어지게 쓰고, 다시 적지는 마세요)\n${before}`].filter(Boolean).join('\n\n'),
        `${o.command}${year ? `\n새 문서의 학년도: ${to}학년도` : ''}\n새 문서의 이름: ${j.name.replace(/\.hwpx$/, '')}${part.length < rest.length || before ? '\n긴 문서를 나누어 보냅니다. 여기 있는 문단만 쓰세요.' : ''}`));
      let text;
      if (mode === 'claude') {
        try {
          const r = await ask('claude', { area: a.id, year: to || undefined, from: year || undefined, prompt });
          if (r.cut) throw Object.assign(new Error('Claude의 답이 길어 끝이 잘렸습니다.'), { status: 504 });
          if (!readable(r.text, part)) throw new Error('Claude의 답에서 고칠 문단을 찾지 못했습니다.');
          text = r.text;
        } catch (e) {
          if (stop) return null;
          if (e.status === 504 && size > 1500 && part.length > 1) { size = Math.ceil(size / 2); continue; } // 답이 늦거나 잘리면 더 작게 나누어 다시 보냅니다
          why = `${e.message} 다른 AI로 이어서 쓸 수 있습니다. 지금까지 쓴 내용은 그대로 있습니다.`;
          mode = 'paste';
          continue;
        }
      } else {
        text = await paste(prompt, why, part);
        why = '';
        if (text === null) return null;
        if (text === 'claude') { mode = 'claude'; size = API_SIZE; continue; }
      }
      const made = text === 'skip' ? part : applyAnswer(doc, readAnswer(mask.show(text), part), part);
      before = made.map(paraText).join('\n').slice(-600);
      rest = rest.slice(part.length);
    }
    return doc;
  }

  (async () => {
    running = true;
    let ok = 0;
    for (const [n, j] of jobs.entries()) {
      if (stop) { j.say.textContent = '쓰지 않았습니다.'; continue; }
      try {
        const doc = await write(j, n);
        if (!doc) { j.say.textContent = '쓰지 않았습니다.'; continue; }
        const same = (year || 0) === to, checks = doc.all().filter((p) => /확인 필요|자료 넣기/.test(paraText(p))).length, blob = await doc.save();
        await backup(j.file);
        const made = await put(await openDir(root, j.path), j.name, blob, j.path);
        if (same && o.move && j.name !== j.file.name) await j.file.dir.removeEntry(j.file.handle.name);
        ok++;
        j.say.textContent = `저장했습니다. 바뀐 문단 ${doc.changes.size}개${checks ? `, 확인할 곳 ${checks}개` : ''}`;
        j.act.replaceChildren(button('열기', () => { d.close(); open(made); }));
      } catch (e) { j.say.textContent = e.name === 'NoModificationAllowedError' ? '저장하지 못했습니다. 한글에서 이 파일을 닫고 다시 해 주세요.' : e.message; j.say.className = 'm-error'; }
    }
    running = false;
    step.replaceChildren();
    now.textContent = `새 문서 ${ok}개를 저장했습니다.${ok ? ' 기존 문서는 같은 폴더의 백업 폴더에 날짜별로 있습니다.' : ''}${ok && mode !== 'copy' ? ' 수치와 사실은 문서를 열어 확인해 주세요.' : ''}`;
    end.disabled = false;
    end.textContent = '닫기';
    if (year && ok) sessionStorage.setItem(`year-${a.id}`, to);
    d.addEventListener('close', () => { if (!document.body.classList.contains('editing')) redraw(); });
  })();
}
