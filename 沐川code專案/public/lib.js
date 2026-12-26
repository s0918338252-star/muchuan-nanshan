// 樣板字串自動跳脫，所有使用者資料都經過這裡才進入畫面
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const part = (v) => (v instanceof Html ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v));
export const html = (st, ...vs) => new Html(st.reduce((a, s, i) => a + part(vs[i - 1]) + s));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const put = (el, h) => { el.innerHTML = part(h); };

export const STATUS = { submitted: '已送件', reviewing: '審核中', need_info: '待補件', processing: '投保作業中', unpaid: '待繳費', paid: '繳費確認中', confirmed: '待完成', completed: '已完成', rejected: '退件', cancelled: '已取消' };
export const PRODUCT = { travel: '旅遊保險', vehicle: '汽機車保險' };
export const tag = (s) => html`<span class="tag ${s}">${STATUS[s]}</span>`;

export async function api(path, { method = 'GET', body, raw, headers } = {}) {
  if (window.MC_DEMO) return window.MC_DEMO(path, { method, body, raw, headers });
  let r;
  try {
    r = await fetch(`/api${path}`, { method, credentials: 'same-origin', headers: raw ? headers : body ? { 'Content-Type': 'application/json' } : undefined, body: raw || (body ? JSON.stringify(body) : undefined) });
  } catch { throw new Error('連不上伺服器，請檢查網路後再試。'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(d.error || (r.status === 503 ? '伺服器忙碌或超過資源上限，請稍後再試。' : `發生錯誤（${r.status}）。`));
    e.status = r.status;
    if (r.status === 401 && !['/login'].includes(path)) dispatchEvent(new Event('signed-out'));
    throw e;
  }
  return d;
}
const TZ = 'Asia/Taipei';
export const dt = (iso) => (iso ? new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : '—');
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(new Date());
export const day = (d) => (d ? d.replaceAll('-', '/') : '—');
export const money = (n) => (n == null ? '—' : `NT$ ${Number(n).toLocaleString('zh-TW')}`);
export const local = (v) => (v ? v.replaceAll('-', '/').replace('T', ' ') : '—');

let timer;
export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(timer); timer = setTimeout(() => t.classList.remove('show'), 3500);
}
// 彈窗：沿用學長帳戶申請視窗的版面。送出成功才關閉，失敗保留輸入內容
export function dialog({ title, kicker, intro, body, submit = '確定', danger, narrow = true, cancel = '取消', onSubmit, onClose }) {
  const d = $('#dialog'); d.classList.toggle('narrow', narrow);
  put(d, html`<button type="button" class="account-modal-close" data-close aria-label="關閉">×</button>${kicker ? html`<p class="kicker">${kicker}</p>` : ''}<h2>${title}</h2>${intro ? html`<p class="account-modal-intro">${intro}</p>` : ''}
    <form novalidate>${body}<p class="form-message error" role="alert"></p><div class="account-modal-actions"><button type="button" class="btn-ghost" data-close>${onSubmit ? cancel : '關閉'}</button>${onSubmit ? html`<button class="${danger ? 'btn-outline danger' : 'btn-primary'}">${submit}</button>` : ''}</div></form>`);
  $$('[data-close]', d).forEach((x) => { x.onclick = () => d.close(); });
  d.onclose = () => { d.onclose = null; onClose?.(); put(d, ''); };
  const f = $('form', d);
  f.onsubmit = (e) => {
    e.preventDefault(); if (!onSubmit) return d.close();
    busy(f, async () => {
      const bad = $$('[required]', f).find((x) => !x.value.trim() || !x.checkValidity());
      if (bad) { bad.focus(); throw new Error(bad.type === 'checkbox' ? '請先勾選同意事項。' : `請正確填寫「${bad.closest('.field').querySelector('span').textContent.replace('*', '').trim()}」。`); }
      const keep = await onSubmit(Object.fromEntries(new FormData(f))); if (keep !== true) { d.onclose = null; d.close(); }
    });
  };
  if (!d.open) d.showModal();
  $('input:not([type=checkbox]), textarea', f)?.focus();
}
export async function busy(form, fn) {
  const btn = $('button:not([type=button])', form), err = $('.error', form);
  if (err) err.textContent = '';
  if (btn) btn.disabled = true;
  try { await fn(); } catch (e) {
    if (err) { err.textContent = e.message; err.scrollIntoView({ block: 'nearest' }); } else toast(e.message);
  } finally { if (btn) btn.disabled = false; }
}
import { NOTICE, NOTICE_VERSION } from './notice.js';
export function noticeDialog() {
  dialog({ title: '個人資料告知書', narrow: false, intro: `依個人資料保護法第 8 條告知以下事項。版本：${NOTICE_VERSION}`, body: html`<dl class="notice-list">${NOTICE.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` });
}
export function linkDialog(title, text, r) {
  dialog({ title, intro: text, body: html`<label class="field mt"><span>一次性連結（${r.hours >= 48 ? `${r.hours / 24} 天` : `${r.hours} 小時`}內有效）</span><input readonly id="oneLink" value="${r.url}"></label><button type="button" class="btn-outline mt" id="copyLink">複製連結</button>` });
  $('#copyLink').onclick = async () => {
    try { await navigator.clipboard.writeText(r.url); toast('已複製連結'); } catch { $('#oneLink').select(); toast('請按 Ctrl+C 複製'); }
  };
}

/* 交通工具：飛機載旅遊險、汽車與機車載車險 */
export const RIDE = {
  plane: html`<svg width="46" height="30" viewBox="0 0 46 30"><path d="M3 12.500l3.500-.5 4 4 9.500-.8L12 3.500l3.500-.6L28 14l10.500-1c3-.2 5 .9 5 2.200s-1.900 2.600-4.800 2.900L15 20.500c-4 .4-6.500-.6-8-2.500z" fill="currentColor"/><path d="M24 18l-7 8.500 3.200-.3L31 17.500z" fill="#c89a48"/><path d="M38 13.800l3.500.3" stroke="#f3dfa9" stroke-width="1.500" stroke-linecap="round"/></svg>`,
  car: html`<svg width="46" height="30" viewBox="0 0 46 30"><path d="M2 21v-5c0-1.500 1-2.500 3-3l5-1 5-6c1-1.200 2-1.500 4-1.500h8c2 0 3 .5 4.200 1.700L36 11.500l5 1c2 .4 3 1.500 3 3.500v5z" fill="currentColor"/><path d="M14 11.500l3.500-4.300c.5-.5 1-.7 2-.7H22v5zM24.500 6.500H27c1 0 1.800.3 2.500 1l3.500 4h-8.500z" fill="#bfe0ea"/><path d="M2 21.500h42" stroke="#c89a48" stroke-width="2.500"/><circle cx="12" cy="22" r="4.500" fill="#1b130d" stroke="#e9cd8b" stroke-width="1.800"/><circle cx="34" cy="22" r="4.500" fill="#1b130d" stroke="#e9cd8b" stroke-width="1.800"/></svg>`,
  moto: html`<svg width="46" height="30" viewBox="0 0 46 30"><path d="M11 21l5-8h12l3-6h5M28 13l6 9M16 13l6 8h7" fill="none" stroke="currentColor" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 11.500h10" stroke="#c89a48" stroke-width="3.500" stroke-linecap="round"/><circle cx="10" cy="22" r="5.500" fill="#1b130d" stroke="#e9cd8b" stroke-width="1.800"/><circle cx="35" cy="22" r="5.500" fill="#1b130d" stroke="#e9cd8b" stroke-width="1.800"/></svg>`,
};
export const rideOf = (product, type) => (product === 'travel' ? 'plane' : type === '機車' ? 'moto' : 'car');
/* 互動水路圖：點選停靠站，直接在同一頁看該階段的案件 */
export function flowMap(count, on) {
  const by = { ...count, payment: PAYMENT.reduce((a, k) => a + (count[k] || 0), 0) };
  const max = Math.max(1, ...STAGES.map(([k]) => by[k] || 0));
  return html`<div class="flow"><svg viewBox="0 0 800 96" aria-hidden="true"><g transform="translate(0 6)"><path d="${PATH}" fill="none" stroke="#3a86a8" stroke-width="22" stroke-linecap="round"/><path d="${PATH}" fill="none" stroke="#8ccbdc" stroke-width="13" stroke-linecap="round" opacity=".55"/><path class="moving" d="${PATH}" fill="none" stroke="#e8f6fa" stroke-width="1.6" stroke-linecap="round" transform="translate(0 -4)"/><path class="moving slow" d="${PATH}" fill="none" stroke="#bfe3ee" stroke-width="1.3" stroke-linecap="round" transform="translate(6 4)"/></g></svg>
    ${STAGES.map(([k, l], i) => html`<button type="button" class="st num" data-stage="${k}" aria-pressed="${on === k}" aria-label="${l} ${by[k] || 0} 件" data-x="${STOPS[i][0] / 8}" data-y="${(STOPS[i][1] + 6) / 0.96}" data-k="${(by[k] || 0) / max}">${by[k] || 0}</button>`)}</div>
    <div class="stops">${STAGES.map(([k, l]) => html`<button type="button" data-stage="${k}" tabindex="-1">${l}</button>`)}</div>`;
}
export function placeFlow(root) { const s = matchMedia('(max-width:760px)').matches ? 40 : 52; $$('.flow .st', root).forEach((b) => { b.style.left = `${b.dataset.x}%`; b.style.top = `${b.dataset.y}%`; b.style.setProperty('--d', `${s + b.dataset.k * s * 0.45}px`); }); }

/* 案件之河：四個停靠點，水流到目前的階段 */
const PATH = 'M-10 40 C40 12 60 14 100 34 S220 78 300 50 S420 6 500 34 S620 76 700 46 S780 24 812 32';
const STOPS = [[80, 25], [240, 62], [400, 21], [560, 54], [720, 39]];
export const STAGES = [['submitted', '送件'], ['reviewing', '審核'], ['processing', '投保'], ['payment', '繳費'], ['completed', '完成']];
export const PAYMENT = ['unpaid', 'paid', 'confirmed']; // 三個狀態都屬於「繳費」這一站
const stageOf = (s) => STAGES.findIndex(([k]) => k === (PAYMENT.includes(s) ? 'payment' : s));
export function riverSvg(at, stopped, ride) {
  const reach = [11.2, 30.7, 50.2, 69.6, 100][at] ?? 0;
  const bed = '#dde5e9', water = stopped ? '#b5533f' : '#1d5f86', gold = '#b98a3c';
  return html`<svg viewBox="0 -16 800 100" aria-hidden="true"><path d="${PATH}" fill="none" stroke="${bed}" stroke-width="15" stroke-linecap="round"/>
    ${reach ? html`<path d="${PATH}" fill="none" stroke="${water}" stroke-width="9" stroke-linecap="round" pathLength="100" stroke-dasharray="${reach} 200"/><path d="${PATH}" fill="none" stroke="#e9cd8b" stroke-width="1.6" pathLength="100" stroke-dasharray="${reach} 200" transform="translate(0 -2.5)"/>` : ''}
    ${STOPS.map(([x, y], i) => html`<circle cx="${x}" cy="${y}" r="${i === at ? 13 : 9}" fill="${i === at && !stopped ? '#f3dfa9' : '#fff'}" stroke="${i > at ? '#aebdc6' : stopped && i === at ? water : gold}" stroke-width="${i === at ? 5 : 3.5}"/>`)}${ride ? html`<g transform="translate(${STOPS[at][0] - 25} ${STOPS[at][1] - 47}) scale(1.1)" color="#0d2a44">${RIDE[ride]}</g>` : ''}</svg>`;
}
export function caseRiver(c, events = [], type = '') {
  const idx = stageOf(c.status);
  const stopped = ['need_info', 'rejected', 'cancelled'].includes(c.status);
  let at = idx;
  if (stopped) at = Math.max(0, stageOf(events.find((e) => e.to_status === c.status && e.from_status !== c.status)?.from_status));
  const words = { need_info: '水流暫停在這裡，等待補件。', rejected: '這筆案件已退件。', cancelled: '這筆案件已取消。' };
  return html`<div class="river" role="img" aria-label="目前進度：${STATUS[c.status]}">${riverSvg(at, stopped, rideOf(c.product, type))}
    <div class="stops">${STAGES.map(([, l], i) => html`<span class="${i === at ? 'on' : ''}">${l}</span>`)}</div>${stopped ? html`<p class="small muted mt">${words[c.status]}</p>` : ''}</div>`;
}
