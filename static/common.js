// 화면이 함께 쓰는 기능
import { SERVER } from './config.js';
// 조금 오래된 브라우저(2022년 이전)에는 없는 기능을 채웁니다.
AbortSignal.timeout ??= (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
export const $ = (sel, root = document) => root.querySelector(sel);
if (window.top !== window) { document.documentElement.replaceChildren(); throw new Error('허용되지 않는 화면입니다.'); }

// 글자는 항상 텍스트로만 넣습니다.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat(Infinity).filter((c) => c != null && c !== false && c !== ''));
  return node;
}
export const button = (label, onclick, props = {}) => el('button', { type: 'button', onclick, ...props }, label);

const KEY = 'jinhak-admin', wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const session = { get: () => sessionStorage.getItem(KEY) || '', set: (v) => (v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY)), ended: () => {} };
function device() {
  const ua = navigator.userAgent;
  return `${/Windows/.test(ua) ? 'Windows PC' : /Android/.test(ua) ? '안드로이드' : /iPhone|iPad/.test(ua) ? '아이폰·아이패드' : '기타 기기'} ${/Edg\//.test(ua) ? 'Edge' : /Whale\//.test(ua) ? '웨일' : /Chrome/.test(ua) ? 'Chrome' : '브라우저'}`;
}
export async function ask(action, body = {}) {
  if (!SERVER) throw new Error('아직 서버 주소가 없습니다. 설치 안내에 따라 config.js에 주소를 넣어 주세요.');
  for (let left = action === 'state' || action === 'logs' ? 2 : 0; ; left--) {
    let data;
    try {
      data = await (await fetch(SERVER, { method: 'POST', body: JSON.stringify({ action, admin: session.get(), body: action === 'login' ? { ...body, device: device() } : body }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(action === 'state' || action === 'logs' ? 30000 : 330000) })).json();
    } catch {
      if (left > 0) { await wait(900); continue; }
      throw new Error('서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.');
    }
    if (data.error) { if (data.status === 401 && action !== 'login') session.ended(); throw Object.assign(new Error(data.error), { status: data.status }); }
    return data;
  }
}
let timer;
export function toast(message, label, action) {
  $('.m-toast')?.remove();
  const t = el('div', { class: 'm-toast', role: 'status' }, message, label && button(label, () => { t.remove(); action(); }));
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append(t);
  clearTimeout(timer);
  timer = setTimeout(() => t.remove(), label ? 9000 : 4500);
}
export function dialog(title, ...content) {
  const d = el('dialog', { class: 'm-dialog', 'aria-label': title }, el('h2', {}, title), ...content);
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}
// 입력 창. fields: [이름, 제목, 종류, 고를 값]
export function formDialog(title, fields, value, onsave, note) {
  const error = el('p', { class: 'm-error', role: 'alert', hidden: true }), ok = el('button', { class: 'm-main' }, '저장');
  let dirty = false;
  const inputs = fields.map(([key, label, type, options]) => {
    const t = type.replace('!', ''), need = type.endsWith('!');
    const input = t === 'long' ? el('textarea', { name: key, rows: 5, maxlength: 20000 }) : t === 'pick' ? el('select', { name: key }, !need && el('option', { value: '' }, '고르지 않음'), options.map((o) => el('option', {}, o))) : el('input', { name: key, type: t === 'date' ? 'date' : t === 'password' ? 'password' : 'text', maxlength: 500, inputmode: t === 'url' ? 'url' : t === 'year' ? 'numeric' : null, autocomplete: 'off' });
    input.value = value[key] ?? (t === 'pick' && need ? options[0] : '');
    input.required = need;
    return el('label', { class: 'm-field' }, el('span', {}, label), input);
  });
  const leave = () => { if (!dirty || confirm('저장하지 않은 내용이 사라집니다. 닫을까요?')) d.close(); };
  const form = el('form', { oninput: () => { dirty = true; }, onsubmit: async (e) => {
    e.preventDefault();
    error.hidden = true;
    ok.disabled = true;
    try { await onsave(Object.fromEntries(new FormData(form))); d.close(); } catch (err) { error.textContent = err.message; error.hidden = false; ok.disabled = false; }
  } }, note && el('p', { class: 'warn' }, note), inputs, error, el('div', { class: 'm-actions' }, button('취소', leave), ok));
  const d = dialog(title, form);
  d.addEventListener('cancel', (e) => { e.preventDefault(); leave(); });
  return d;
}
export function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
