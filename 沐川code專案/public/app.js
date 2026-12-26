import { html, $, $$, put, api, tag, STATUS, PRODUCT, STAGES, PAYMENT, dt, day, money, local, today, toast, dialog, busy, linkDialog, noticeDialog, caseRiver, flowMap, placeFlow } from './lib.js';
import { wizard, loadEdit, resetDraft, resumeSend, fillSample } from './form.js';
import { startWater } from './water.js';
import { travelPage } from './travel.js';
import { savePublic } from './roster.js';
import { homePage } from './home.js';
import { retirePage } from './retire.js';
import { noticesPage, currentSub } from './notices.js';

const DEMO = !!window.MC_DEMO;
let me = null, view = 0;
const go = (h) => { if (location.hash === h || (h === '#/' && !location.hash)) render(); else location.hash = h; };
const formData = (f) => Object.fromEntries(new FormData(f));
const input = (label, name, type = 'text', auto = 'off', ph = '', full) => html`<label class="field ${full ? 'full' : ''}"><span>${label} <em>*</em></span><input name="${name}" type="${type}" required autocomplete="${auto}" placeholder="${ph}"></label>`;
const err = html`<p class="form-message error" role="alert"></p>`;

/* ---------- 登入、帳戶申請（彈窗） ---------- */
function loginDialog(intro) {
  if (DEMO) {
    dialog({ title: '選擇體驗身分', intro: '示範版不需要帳號密碼，選一個身分就能進入。', body: html`<div class="stack">${[['agent', '公司夥伴', '報件、補件、看自己的案件'], ['admin', '公司負責人', '審核、指派、看所有人的數據'], ['client', '合作夥伴', '接收公司指派的報件資料']].map(([r, l, d]) => html`<button type="button" class="btn-outline" data-role="${r}"><b>${l}</b>　${d}</button>`)}</div>` });
    $$('#dialog [data-role]').forEach((b) => { b.onclick = () => { $('#dialog').close(); demoAs(b.dataset.role); }; });
    return;
  }
  dialog({ kicker: 'MUCHUAN · SIGN IN', title: '登入', intro: intro || '公司負責人、公司夥伴和合作夥伴都從這裡登入。', submit: '登入', onClose: () => {},
    body: html`<div class="stack">${input('Email', 'email', 'email', 'username')}${input('密碼', 'password', 'password', 'current-password')}<p class="small muted">還沒有帳號請先申請。忘記密碼請聯絡公司負責人。</p></div>`,
    onSubmit: async (d) => { me = (await api('/login', { method: 'POST', body: d })).user; const blank = !location.hash.replace(/^#\/?/, ''); await render(); if (blank && !(me.role !== 'client' && resumeSend()) && !(me.role === 'admin' && intro)) go('#/apps'); } });
}
async function demoAs(r) {
  counts = null;
  me = r ? (await api('/demo-login', { method: 'POST', body: { role: r } })).user : null; if (!r) await api('/logout', { method: 'POST' });
  const wiz = ['', 'edit'].includes(location.hash.replace(/^#\/?/, '').split('/')[0]);
  dispatchEvent(new CustomEvent('demo-role', { detail: r || '' }));
  if (r === 'agent' && wiz) { await render(); if (resumeSend()) return; }
  go(r ? '#/apps' : '#/');
}
if (DEMO) { addEventListener('demo-as', (e) => demoAs(e.detail)); addEventListener('demo-fill', async (e) => { if (!me || me.role === 'client') me = (await api('/demo-login', { method: 'POST', body: { role: 'agent' } })).user; dispatchEvent(new CustomEvent('demo-role', { detail: me.role })); fillSample(e.detail); go('#/'); }); }
function applyDialog() {
  dialog({ narrow: false, kicker: 'MUCHUAN · ACCOUNT APPLICATION', title: '個人帳戶申請', intro: '填寫基本資料後，由沐川公司負責人審核。核准後才可登入。', submit: html`送出申請 <span>→</span>`,
    body: html`<div class="account-steps"><span>01 填寫資料</span><i></i><span>02 負責人審核</span><i></i><span>03 帳號啟用</span></div>
      <div class="account-form-grid"><label class="field full"><span>申請身分 <em>*</em></span><select name="role" required><option value="">請選擇</option><option value="agent">公司夥伴：負責報件</option><option value="client">合作夥伴：保險公司業務員，接收報件資料</option></select></label>${input('姓名', 'name', 'text', 'name', '請輸入真實姓名')}${input('Email', 'email', 'email', 'email', '作為日後登入帳號')}${input('手機號碼', 'phone', 'tel', 'tel', '請輸入聯絡電話', true)}${DEMO ? '' : html`${input('設定密碼', 'password', 'password', 'new-password', '至少 12 碼')}${input('確認密碼', 'confirm', 'password', 'new-password', '再次輸入密碼')}`}</div>
      <div class="account-apply-note"><b>帳號申請說明</b><p>公司夥伴核准後，系統會依序分配識別碼（自 002 起）。通常一天內完成審核，結果由公司負責人通知，核准後即可用 Email 和密碼登入。</p></div>
      <label class="checkline account-consent"><input type="checkbox" name="agree" id="agree"><span>我確認以上資料正確，並同意沐川為帳戶申請及審核目的處理所填資料。</span></label>`,
    onSubmit: async (d) => {
      if (d.password !== d.confirm) throw new Error('兩次輸入的密碼不一致。');
      if (!d.agree) throw new Error('請先勾選資料使用同意事項。');
      const r = await api('/register', { method: 'POST', body: { role: d.role, name: d.name, email: d.email, phone: d.phone, password: d.password, consent: true } });
      dialog({ title: '申請已送出', intro: r.message, body: '' }); return true;
    } });
}

/* ---------- 初始化、重設密碼（頁面） ---------- */
const formPage = (page, kicker, title, intro, body, submit, onSubmit) => {
  put(page, html`<section class="panel content"><div class="panel-heading"><div><p class="kicker">${kicker}</p><h2>${title}</h2><p>${intro}</p></div></div><form>${body}${err}<div class="form-footer"><span class="footer-spacer"></span><button class="btn-primary">${submit}</button></div></form></section>`);
  $('form', page).onsubmit = (e) => { e.preventDefault(); busy(e.target, () => onSubmit(formData(e.target))); };
};
async function setupView(page) {
  const s = await api('/setup');
  if (!s.needsSetup) return put(page, html`<section class="panel content center"><h2>公司負責人已建立</h2><p>初始化功能已經鎖定。</p><a class="btn-primary mt" href="#/">回到報件中心</a></section>`);
  formPage(page, 'FIRST-TIME SETUP', '建立第一位公司負責人', '完成後這個頁面會自動鎖定，夥伴識別碼為 001。', html`${!s.secretReady ? html`<p class="notice bad">Cloudflare 尚未設定 ADMIN_INIT_SECRET。</p>` : ''}${!s.dataKeyReady ? html`<div class="notice bad"><b>還沒設定資料加密金鑰（DATA_KEY），設定前不能新增案件。</b><ol><li>按下面的按鈕，產生一組金鑰。</li><li>先把金鑰存到安全的地方。遺失後，舊案件會打不開。</li><li>到 Cloudflare → Workers → muchuan-nanshan → Settings → Variables and Secrets，新增 Secret，名稱填 DATA_KEY，貼上金鑰並部署。</li><li>重新整理這一頁，這段提示消失就完成了。</li></ol><button type="button" class="btn-outline" data-key>產生加密金鑰</button> <code id="keyOut" class="keyout"></code></div>` : ''}
    <div class="field-grid">${input('初始化憑證（ADMIN_INIT_SECRET）', 'secret', 'password')}${input('姓名', 'name', 'text', 'name')}${input('Email', 'email', 'email', 'username')}${input('登入密碼', 'password', 'password', 'new-password', '至少 14 個字元')}</div>`, '建立公司負責人',
    async (d) => { await api('/setup', { method: 'POST', body: d }); go('#/'); loginDialog('公司負責人已建立，請登入。'); });
  const k = $('[data-key]', page); if (k) k.onclick = async () => { // 金鑰只在這個瀏覽器產生，不會傳送或保存
    const key = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join(''); $('#keyOut', page).textContent = key; k.disabled = true;
    try { await navigator.clipboard.writeText(key); toast('已複製金鑰，請馬上存好'); } catch { toast('請選取金鑰並複製'); }
  };
}
function tokenView(page, token) {
  formPage(page, 'RESET PASSWORD', '重設密碼', '設定新密碼後，其他裝置會自動登出。', html`<div class="field-grid">${input('新密碼', 'password', 'password', 'new-password', '至少 12 個字元，公司負責人為 14 個')}</div>`, '儲存新密碼',
    async (d) => { await api('/reset', { method: 'POST', body: { ...d, token } }); go('#/'); loginDialog('密碼已更新，請登入。'); });
}

/* ---------- 外框：頁首、選單、主視覺（版面同學長原版） ---------- */
const NAV = {
  admin: [['#/apps', '功能首頁'], ['#/', '南山產物報件中心'], ['#/overview', '總覽'], ['#/notices', '通知'], ['#/cases', '全部案件'], ['#/people', '保戶資料'], ['#/users', '帳號管理'], ['#/travel', '航班票價'], ['#/retire', '退休試算'], ['#/audit', '操作紀錄']],
  agent: [['#/apps', '功能首頁'], ['#/', '南山產物報件中心'], ['#/overview', '總覽'], ['#/notices', '通知'], ['#/cases', '我的案件'], ['#/people', '保戶資料'], ['#/travel', '航班票價'], ['#/retire', '退休試算']],
  client: [['#/apps', '功能首頁'], ['#/cases', '收到的報件'], ['#/notices', '通知'], ['#/travel', '航班票價'], ['#/retire', '退休試算']],
};
const ROLE = { admin: '公司負責人', agent: '公司夥伴', client: '合作夥伴' };
const HERO = { apps: ['MUCHUAN · WORKSPACE', '功能首頁', '選擇要使用的功能。'], retire: ['MUCHUAN · RETIREMENT PLANNER', '退休金試算', '勞保、勞退、國民年金一起算，看清楚退休後每月有多少。'], notices: ['MUCHUAN · NOTICES', '通知', '案件一有進度，就會通知到你的手機。'], people: ['MUCHUAN · CUSTOMERS', '保戶資料', '報件時自動保存，下次輸入證號就能帶入。'], '': ['MUCHUAN · SUBMISSION PORTAL', '南山產物報件中心', '集中管理報件流程，讓每一筆案件清楚、有效率地完成。'], overview: ['MUCHUAN · OVERVIEW', '營運總覽', '所有案件目前流到哪一站，一眼就看得到。'], cases: ['MUCHUAN · CASES', '案件管理', '查詢案件進度、補件與保單資料。'], case: ['MUCHUAN · CASE', '案件詳情', '進度、資料與歷程都在這裡。'], users: ['MUCHUAN · ACCOUNTS', '帳號管理', '核准公司夥伴，管理所有人的使用狀態。'], travel: ['MUCHUAN · TRAVEL DATA', '航班票價', '即時航班與近期票價，協助確認行程。'], audit: ['MUCHUAN · AUDIT LOG', '操作紀錄', '誰在何時查看或變更了資料。'] };
function chrome(seg) {
  put($('#actions'), me ? html`<span class="secure-dot">安全作業環境</span><button type="button" class="login-btn" id="acct">${me.name}　${ROLE[me.role]}${me.businessCode ? ` ${me.businessCode}` : ''}</button>`
    : html`<span class="secure-dot">安全作業環境</span><button type="button" class="account-apply-btn" id="openAccountApply">個人帳戶申請</button><button type="button" class="login-btn" id="login">登入</button><span class="internal-tag">夥伴專用</span>`);
  if (me) $('#acct').onclick = account; else { $('#openAccountApply').onclick = applyDialog; $('#login').onclick = () => loginDialog(); }
  drawNav(seg);
  const [k, t, d] = !me ? ['MUCHUAN · SUBMISSION PORTAL', '沐川產物報件系統', '從報件、審核到投保完成，每一步都看得到。'] : me.role === 'client' && seg === 'cases' ? ['MUCHUAN · RECEIVED CASES', '收到的報件', '公司指派給你的報件資料都在這裡。'] : HERO[seg] || HERO[''];
  $('#hero').classList.toggle('inner', !!seg && seg !== 'edit');
  put($('#heroText'), html`<p class="eyebrow">${k}</p><h1>${t}</h1><p>${d}</p>${me ? '' : html`<div class="row hero-go"><button type="button" class="account-apply-btn" id="heroLogin">登入</button><button type="button" class="login-btn" id="heroApply">申請帳號</button></div>`}`);
  if (!me) { $('#heroLogin').onclick = () => loginDialog(); $('#heroApply').onclick = applyDialog; }
  document.body.classList.toggle('guest', !me);
}
/* 左側欄（手機改為上方分頁）：分頁＋各狀態的即時件數 */
let counts = null, old = {};
function drawNav(seg = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0]) {
  const side = $('#side'), nav = $('#subnav'); $('#frame').classList.toggle('on', !!me); $('.topbar').classList.toggle('on', !!me); side.hidden = nav.hidden = !me;
  if (!me) { counts = null; old = {}; put(side, ''); put(nav, ''); return; }
  const st = seg === 'cases' ? new URLSearchParams(location.hash.split('?')[1]).get('status') : null, c = counts || {}, by = c.byStatus || {};
  const on = (h) => (h === '#/' ? ['', 'edit'].includes(seg) : h === `#/${seg}` ? !st : h === '#/cases' && seg === 'case');
  const num = { '#/notices': c.unread || null, '#/cases': c.total, '#/users': c.pending || null };
  const pill = (k, v, hot) => (v == null ? '' : html`<span class="n num ${hot && v ? 'hot' : ''} ${old[k] != null && old[k] !== v ? 'tick' : ''}">${v}</span>`);
  const pages = NAV[me.role].map(([h, l]) => html`<a href="${h}" ${on(h) ? html`aria-current="page"` : ''}>${l}${pill(h, num[h], ['#/users', '#/notices'].includes(h))}</a>`);
  put(side, html`<h2>分頁</h2><ul>${pages.map((x) => html`<li>${x}</li>`)}</ul><h2>案件水路</h2><ul>${(me.role === 'client' ? ['need_info', 'processing', ...PAYMENT, 'completed'] : ['submitted', 'reviewing', 'need_info', 'processing', ...PAYMENT, 'completed']).map((k) => html`<li><a href="#/cases?status=${k}" ${st === k ? html`aria-current="page"` : ''}>${STATUS[k]}${pill(k, by[k] || 0, ['need_info', { agent: 'unpaid', client: 'paid', admin: 'confirmed' }[me.role]].includes(k))}</a></li>`)}</ul><p>${counts ? html`件數更新於 ${dt(counts.at)}` : '讀取件數中…'}</p>`);
  put(nav, html`<div>${pages}</div>`);
  if (counts) old = { ...by, '#/cases': c.total, '#/users': c.pending || null };
}
async function refreshCounts() { if (!me || document.hidden) return; const who = me.id; try { const r = await api('/counts'); if (me?.id === who) { if (counts && r.unread > (counts.unread || 0)) toast('你有新的通知'); counts = { ...r, at: new Date().toISOString() }; drawNav(); } } catch { /* 件數只是輔助 */ } }
setInterval(refreshCounts, 60000); document.addEventListener('visibilitychange', refreshCounts);
function account() {
  if (DEMO) { dialog({ title: me.name, intro: `示範身分：${ROLE[me.role]}。可以用最上方的按鈕切換身分。`, body: '' }); return; }
  dialog({ title: me.name, intro: `${me.email}・${ROLE[me.role]}`, submit: '變更密碼', body: html`<div class="stack">${input('目前的密碼', 'current', 'password', 'current-password')}${input('新密碼', 'password', 'password', 'new-password', me.role === 'admin' ? '至少 14 個字元' : '至少 12 個字元')}</div><button type="button" class="link mt" id="logout">登出</button>`,
    onSubmit: async (d) => { await api('/password', { method: 'POST', body: d }); toast('密碼已更新'); } });
  $('#logout').onclick = async () => { const s = await currentSub(); await api('/logout', { method: 'POST', body: { endpoint: s?.endpoint || '' } }); await s?.unsubscribe().catch(() => {}); me = null; resetDraft(); $('#dialog').close(); go('#/'); };
}

/* ---------- 功能首頁：依帳號身分顯示功能磚 ---------- */
const TILE = { '#/': ['填寫旅遊險或汽機車險報件', '南山產物報件'], '#/overview': ['各階段件數與每月統計', '南山產物報件'], '#/cases': [{ client: '查看送到你帳號的報件、回填保單', agent: '自己經手的案件與進度', admin: '所有人的案件與審核' }, '南山產物報件'], '#/people': ['曾報件的保戶，下次可自動帶入', '南山產物報件'], '#/notices': ['案件進度與新留言', '工具'], '#/travel': ['即時航班、票價與 AI 找機票', '工具'], '#/retire': ['勞保、勞退與國民年金試算', '工具'], '#/users': ['核准帳號、設定固定合作夥伴', '管理'], '#/audit': ['誰在何時查看或變更資料', '管理'] };
function appsView(page) {
  const c = counts || {}, num = { '#/cases': c.total, '#/notices': c.unread, '#/users': c.pending }, group = {};
  NAV[me.role].filter(([h]) => TILE[h]).forEach(([h, l]) => { const [d, g] = TILE[h]; (group[g] ??= []).push([h, l, d[me.role] || d]); });
  put(page, html`<div class="content apps">${['南山產物報件', '工具', '管理'].filter((g) => group[g]).map((g) => html`<section><h2>${g}</h2><div class="tiles">${group[g].map(([h, l, d]) => html`<a class="tile" href="${h}"><b>${l}${num[h] ? html` <span class="n num">${num[h]}</span>` : ''}</b><span>${d}</span></a>`)}</div></section>`)}</div>`);
}

/* ---------- 總覽 ---------- */
const caseRows = (items, admin) => html`<div class="table"><table class="cards"><thead><tr><th>案件</th><th>狀態</th><th>內容</th>${admin ? html`<th>公司夥伴</th>` : ''}<th>更新</th></tr></thead><tbody>
  ${items.map((c) => html`<tr><td><a href="#/case/${c.id}" class="num nw">${c.case_no}</a></td><td>${tag(c.status)}</td><td>${c.title}<span class="muted small">　${c.subtitle}${c.people_count > 1 ? `・${c.people_count} 人` : ''}</span></td>
  ${admin ? html`<td data-l="公司夥伴">${c.agent_name} <span class="muted num">${c.agent_code}</span></td>` : ''}<td class="nw num small muted">${dt(c.updated_at)}</td></tr>`)}</tbody></table></div>`;
function monthBars(months) {
  if (!months.length) return html`<p class="empty">送出第一件後，這裡會顯示每月件數。</p>`;
  const max = Math.max(...months.map((m) => m.n)), w = 60;
  return html`<svg class="bars" viewBox="0 0 360 150" role="img" aria-label="${months.map((m) => `${m.m} ${m.n} 件`).join('、')}">${months.map((m, i) => {
    const h = Math.max(3, (m.n / max) * 95), x = i * w + 12;
    return html`<rect x="${x}" y="${120 - h}" width="36" height="${h}" rx="4" fill="#1d5f86"/><text x="${x + 18}" y="${112 - h}" text-anchor="middle" font-size="13" font-weight="700" fill="#0d2a44">${m.n}</text><text x="${x + 18}" y="140" text-anchor="middle" font-size="12" fill="#546b79">${Number(m.m.slice(5))} 月</text>`;
  })}<line x1="0" x2="360" y1="120.5" y2="120.5" stroke="#cddae1"/></svg>`;
}
const numbers = (c) => (c.status !== 'completed' && !c.policy_no && c.premium == null ? '' : html`<p class="mt">${c.serial_no ? html`沐川編號 <b class="num">${c.serial_no}</b>　` : ''}保險公司保單號碼 <b class="num">${c.policy_no || '尚未登錄'}</b>${c.premium != null ? html`　保費 <b class="num">${money(c.premium)}</b>` : ''}</p>`);
async function homeView(page) {
  const d = await api('/overview'), n = (s) => d.byStatus[s] || 0, admin = me.role === 'admin';
  const sum = (f) => (admin ? d.users.filter(f).reduce((a, u) => a + u.n, 0) : 0), pending = sum((u) => u.status === 'pending');
  const total = Object.values(d.byStatus).reduce((a, b) => a + b, 0), open = n('submitted') + n('reviewing') + n('need_info') + n('processing') + PAYMENT.reduce((a, k) => a + n(k), 0);
  put(page, html`<div class="content">${pending ? html`<p class="notice">有 ${pending} 個帳號等待核准。<a href="#/users">前往審核</a></p>` : ''}
    <div class="stones"><a href="#/cases"><span>${admin ? '全公司案件' : '我的案件'}</span><b class="num">${total}</b></a><div><span>進行中</span><b class="num">${open}</b></div><a href="#/cases?status=completed"><span>完成件數</span><b class="num">${d.done.n}</b></a><div><span>完成保費</span><b class="num">${money(d.done.premium)}</b></div></div>
    <section class="panel mt"><div class="row between"><h2>案件之河</h2><span class="muted small">點選任一站，下方清單會跟著切換</span></div>${flowMap(d.byStatus)}
      <div class="streams">${['need_info', 'rejected', 'cancelled'].map((k) => html`<button type="button" class="stream ${k === 'need_info' && n(k) ? 'hot' : ''}" data-stage="${k}" aria-pressed="false">${STATUS[k]} <b class="num">${n(k)}</b></button>`)}</div></section>
    <div class="cols"><div><section class="panel" id="stageList" aria-live="polite"></section>
      ${admin ? html`<section class="panel"><h2>公司夥伴狀態</h2><div class="table"><table><thead><tr><th>公司夥伴</th><th class="right">進行中</th><th class="right">完成</th><th class="right">總件數</th><th class="right">完成保費</th></tr></thead><tbody>
        ${d.agents.map((a) => html`<tr><td><a href="#/cases?agent=${a.id}">${a.name}</a> <span class="muted num">${a.business_code}</span></td><td class="right num">${a.open}</td><td class="right num">${a.done}</td><td class="right num">${a.total}</td><td class="right num nw">${money(a.premium)}</td></tr>`)}</tbody></table></div><p class="muted small">合作夥伴帳號 ${sum((u) => u.role === 'client' && u.status === 'active')} 個</p></section>` : ''}</div>
      <div><section class="panel"><h2>每月送件</h2>${monthBars(d.months)}</section>
      <section class="panel"><h2>即將出發</h2>${d.upcoming.length ? html`<ul class="list">${d.upcoming.map((c) => html`<li><a href="#/case/${c.id}">${c.title}・${c.subtitle}</a><br><span class="muted small num">${day(c.start_date)} 出發・${STATUS[c.status]}</span></li>`)}</ul>` : html`<p class="empty">沒有即將出發的旅遊案件。</p>`}</section></div></div></div>`);
  placeFlow(page);
  const box = $('#stageList', page), base = () => put(box, html`<h2>${admin ? '等你處理' : '等你補件或繳費'}</h2>${d.attention.length ? caseRows(d.attention, admin) : html`<p class="empty">${admin ? '沒有等待處理的案件。' : '沒有需要補件或繳費的案件。'}</p>`}`);
  let cur = null, turn = 0; base();
  $$('[data-stage]', page).forEach((b) => { b.onclick = async () => {
    const k = b.dataset.stage, t = ++turn; cur = cur === k ? null : k;
    $$('[data-stage][aria-pressed]', page).forEach((x) => x.setAttribute('aria-pressed', x.dataset.stage === cur));
    if (!cur) return base();
    try { const r = await api(`/cases?status=${k}`); if (t === turn) put(box, html`<div class="row between"><h2>${STATUS[k] || '繳費階段'}　<span class="muted small num">${r.total} 件</span></h2>${r.total > 8 ? html`<a href="#/cases?status=${k}">查看全部</a>` : ''}</div>${r.total ? caseRows(r.items.slice(0, 8), admin) : html`<p class="empty">這一站目前沒有案件。</p>`}`); } catch (e) { toast(e.message); }
  }; });
}

/* ---------- 案件清單 ---------- */
async function casesView(page, q) {
  const admin = me.role === 'admin', partner = me.role === 'client';
  const [d, users] = await Promise.all([api(`/cases?${q}`), admin ? api('/admin/users') : null]);
  const opt = (v, l, k) => html`<option value="${v}" ${(q.get(k) || '') === v ? html`selected` : ''}>${l}</option>`;
  const pages = Math.ceil(d.total / d.size), link = (p) => { const u = new URLSearchParams(q); u.set('page', p); return `#/cases?${u}`; };
  put(page, html`<section class="panel content"><div class="row between"><h2>${admin ? '全部案件' : partner ? '收到的報件' : '我的案件'}　<span class="muted small num">共 ${d.total} 件</span></h2>${partner ? '' : html`<a class="btn-primary" href="#/">新增報件</a>`}</div><form class="filters mt"><label class="field"><input type="search" name="q" aria-label="搜尋" placeholder="案件編號、姓名、地點或車牌" value="${q.get('q') || ''}"></label>
      <label class="field"><select name="status" aria-label="狀態">${opt('', '全部狀態', 'status')}${q.get('status') === 'payment' ? opt('payment', '繳費階段', 'status') : ''}${Object.entries(STATUS).map(([v, l]) => opt(v, l, 'status'))}</select></label>
      <label class="field"><select name="product" aria-label="險種">${opt('', '全部險種', 'product')}${Object.entries(PRODUCT).map(([v, l]) => opt(v, l, 'product'))}</select></label>
      ${admin ? html`<label class="field"><select name="agent" aria-label="公司夥伴">${opt('', '全部公司夥伴', 'agent')}${users.items.filter((u) => u.business_code).map((u) => opt(u.id, `${u.business_code} ${u.name}`, 'agent'))}</select></label>` : html`<button class="btn-outline">搜尋</button>`}</form>
      ${d.items.length ? caseRows(d.items, admin || partner) : html`<p class="empty">${partner && !q.toString() ? '目前沒有指派給你的報件。有新報件時會通知你。' : '沒有符合條件的案件。'}</p>`}
      ${pages > 1 ? html`<div class="row between mt">${d.page > 1 ? html`<a class="btn-outline btn-sm" href="${link(d.page - 1)}">上一頁</a>` : html`<span></span>`}<span class="num muted">${d.page}／${pages}</span>${d.page < pages ? html`<a class="btn-outline btn-sm" href="${link(d.page + 1)}">下一頁</a>` : html`<span></span>`}</div>` : ''}</section>`);
  const f = $('.filters'), apply = () => go(`#/cases?${new URLSearchParams([...new FormData(f)].filter(([, v]) => v))}`);
  f.onsubmit = (e) => { e.preventDefault(); apply(); };
  $$('select', f).forEach((s) => { s.onchange = apply; });
}

/* ---------- 案件詳情 ---------- */
const dl = (rows) => html`<dl class="dl">${rows.filter(([, v]) => v).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;
const eventText = (e) => (e.type === 'create' ? '送出案件' : e.type === 'edit' ? '更新案件內容' : e.type === 'memo' ? '內部備註' : e.type === 'doc' ? '上傳文件' : e.type === 'undoc' ? '刪除文件' : e.type === 'policy' ? '登錄保單資料' : `${STATUS[e.from_status]} → ${STATUS[e.to_status]}`);
async function caseView(page, id) {
  const { case: c, data: d, events, files, next, partners, docs, autoPartner } = await api(`/cases/${id}`);
  const client = me.role === 'client', editable = c.mine && ['submitted', 'need_info'].includes(c.status) && !client;
  const why = ['need_info', 'rejected'].includes(c.status) && events.find((e) => e.to_status === c.status)?.note;
  const who = d.applicant || d.owner;
  const canPolicy = me.role !== 'agent' && ['processing', 'completed', ...PAYMENT].includes(c.status), rosterBtn = d.insured ? html`<button class="btn-outline" data-act="roster">匯出公版名冊</button>` : '', docOpen = !['rejected', 'cancelled'].includes(c.status);
  const co = who.identity === '法人', people = d.insured;
  const hasForm = docs.some((x) => x.kind === '要保書'), money2 = c.premium != null ? money(c.premium) : '';
  // 每個階段只提示目前該做的一件事；公司負責人可以代替任何一方處理
  const nextStep = () => { const side = me.role !== 'agent', box = (t, x) => html`<div class="next-step no-print"><b>${t}</b>${x || ''}</div>`;
    if (c.status === 'processing') return !side ? box('合作夥伴辦理投保中，確認保費後會通知你繳費。') : !hasForm ? box('下一步：上傳要保書，再填寫保費。', html`<div class="row"><label class="upload-btn">上傳要保書<input type="file" data-up="要保書" accept=".pdf,.jpg,.jpeg,.png"></label></div>`)
      : box('下一步：填寫保費，通知公司夥伴繳費。', html`<form id="bill" class="row"><label class="field"><span>保費（元）</span><input name="premium" type="number" min="1" step="1" inputmode="numeric" required></label><label class="field"><span>保單號碼（可之後再填）</span><input name="policyNo" maxlength="40" autocomplete="off" value="${c.policy_no}"></label><button class="btn-primary">送出，改為待繳費</button><p class="form-message error" role="alert"></p></form>`);
    if (c.status === 'unpaid') return client ? box(`已通知公司夥伴繳費${money2 ? ` ${money2}` : ''}，等待上傳收據。`) : box(`請繳納保費 ${money2}，再上傳收據。`, html`<div class="row"><label class="upload-btn">上傳繳費收據<input type="file" data-up="繳費收據" accept=".pdf,.jpg,.jpeg,.png"></label></div>`);
    if (c.status === 'paid') return !side ? box('收據已送出，等待合作夥伴確認。') : box('公司夥伴已上傳收據，請在「文件」查看並確認。', html`<div class="row"><button type="button" class="btn-primary" data-pay="confirm">確認已繳費</button><button type="button" class="btn-outline" data-pay="return">收據有問題，退回</button></div>`);
    if (c.status === 'confirmed') return box(me.role === 'admin' ? '合作夥伴已確認繳費，可以按「完成案件」。' : '繳費已確認，等待公司負責人完成案件。');
    return ''; };
  const sendTo = me.role !== 'admin' ? '' : c.partner_name || partners.find((u) => u.id === autoPartner)?.name || ''; // 審核通過後要送給誰
  put(page, html`<div class="content">${why ? html`<p class="notice bad">${c.status === 'need_info' ? '需要補件' : '退件原因'}：${why}</p>` : ''}
    <section class="panel"><div class="panel-heading"><div><p class="kicker num">${c.case_no}</p><h2>${c.title}　${c.subtitle}</h2><p>${PRODUCT[c.product]}・公司夥伴 ${c.agent_name} ${c.agent_code}${client && c.agent_phone ? `・${c.agent_phone}` : ''}</p></div>${tag(c.status)}</div>
      ${caseRiver(c, events, d.vehicle?.type)}${numbers(c)}${nextStep()}
      ${client ? html`<div class="form-footer no-print"><div class="row">${canPolicy && c.status !== 'processing' ? html`<button class="btn-outline" data-act="policy">${c.policy_no ? '修改保單號碼' : '填寫保單號碼'}</button>` : ''}${rosterBtn}<button class="btn-outline" data-act="print">列印報件資料</button></div></div>` : html`<div class="form-footer no-print"><div class="row">${next.map((s) => html`<button class="${['rejected', 'cancelled'].includes(s) ? 'btn-outline danger' : s === next[0] && s !== 'need_info' ? 'btn-primary' : 'btn-outline'}" data-to="${s}">${{ reviewing: '開始審核', need_info: '要求補件', processing: sendTo ? `審核通過，送給${sendTo}` : '審核通過', completed: '完成案件', rejected: '退件', cancelled: '取消案件' }[s]}</button>`)}
        ${rosterBtn}${canPolicy && c.status !== 'processing' ? html`<button class="btn-outline" data-act="policy">${c.policy_no ? '修改保單資料' : '登錄保單號碼'}</button>` : ''}${editable ? html`<a class="${c.status === 'need_info' ? 'btn-primary' : 'btn-outline'}" href="#/edit/${id}">${c.status === 'need_info' ? '補件' : '修改內容'}</a>` : ''}${me.role === 'agent' && editable ? html`<button class="btn-outline danger" data-to="cancelled">取消案件</button>` : ''}${me.role === 'admin' && !['rejected', 'cancelled'].includes(c.status) ? html`<button class="btn-outline" data-act="assign">${c.client_linked ? '改派合作夥伴' : '指派合作夥伴'}</button>` : ''}<span class="muted">${c.client_linked ? `合作夥伴　${c.partner_name}` : '尚未指派合作夥伴'}</span></div></div>`}</section>
    <div class="cols"><div>
      ${d.product === 'travel' ? html`<section class="panel"><h2>投保設定</h2>${dl([['商品', d.trip.productName], ['專案別', d.trip.project], ['投保方式', d.trip.mode], ['旅遊地點', d.trip.destinations.join('、')], ['出發', local(d.trip.start)], ['結束', local(d.trip.end)], ['班機延誤通知', d.delayNotice && d.flights.map((f) => `${f.number}（${day(f.date)}）`).join('、')]])}</section>
        <section class="panel"><h2>要保人</h2>${dl([['姓名', who.name], ['證號', who.nationalId], ['國籍', who.nationality], ['性別', who.gender], ['出生年月日', day(who.birthDate)], ['代表人', who.representative && `${who.representative} ${who.representativeNationality}`], ['手機', who.phone], ['市話', who.landline], ['E-mail', who.email], ['地址', `${who.postalCode} ${who.city}${who.district}${who.address}`], ['與被保險人關係', who.relationship], ['職業', `${who.occupationType} ${who.occupation}`], ['電子保單', who.ePolicy]])}</section>`
      : html`<section class="panel"><h2>車主</h2>${dl([['身份', who.identity], [co ? '公司名稱' : '姓名', who.name], [co ? '統一編號' : '證號', who.nationalId], [co ? '設立日期' : '出生年月日', day(who.birthDate)], ['國籍／註冊地', who.nation === '外國' ? who.foreign : '本國']])}</section>
        <section class="panel"><h2>車籍與險種</h2>${dl([['車輛類型', d.vehicle.type], ['車種', d.vehicle.class], ['新／舊車', d.vehicle.age], ['車牌', d.vehicle.plate || '尚未領牌'], ['廠牌', d.vehicle.brand], ['引擎／車身號碼', d.vehicle.serial], ['純電動車', d.vehicle.electric], ['投保險種', d.coverage.join('、')]])}</section>`}
      ${people ? html`<section class="panel"><h2>被保險人（${people.length} 位）</h2>${people.map((p, i) => html`<details ${people.length < 4 ? html`open` : ''}><summary><b>${i + 1}．${p.name}</b>　${p.plan}</summary><div class="person-card">${dl([['證號', p.nationalId], ['出生年月日', day(p.birthDate)], ['性別', p.gender], ['國籍', p.nationality], ['受監護宣告', p.guardian], ['保險金額', p.amount ? `${p.amount} 萬元` : p.sumInsured], ['國家', p.country], ['身故受益人', p.ben ? `${p.ben.name}（${p.ben.rel}）` : p.beneficiary], ['受益人證號', p.ben?.nationalId], ['受益人出生年月日', p.ben?.birthDate && day(p.ben.birthDate)], ['受益人聯絡', p.ben && (p.ben.contact === '2' ? `${p.ben.address} ${p.ben.phone}` : p.ben.contact === '1' ? '不同意填寫' : '同要保人')], ['與要保人關係', p.relationship], ['護照號碼', p.passport], ['英文姓名', p.englishName], ['手機', p.phone], ['E-mail', p.email]])}</div></details>`)}</section>` : ''}
      ${files.length || editable ? html`<section class="panel"><h2>${c.product === 'vehicle' ? '行照照片' : '附件照片'}</h2><div class="photos">${files.map((f) => html`<a href="${f.url || `/api/cases/${id}/files/${f.id}`}" target="_blank" rel="noopener"><img src="${f.url || `/api/cases/${id}/files/${f.id}`}" alt="${f.name}" loading="lazy"></a>`)}</div>
        ${editable ? html`<label class="field mt"><span>上傳照片（最多 6 張，會自動縮小）</span><input type="file" accept="image/*" multiple id="photo"></label>` : ''}</section>` : ''}
      ${d.notes ? html`<section class="panel"><h2>其他備註</h2><p>${d.notes}</p></section>` : ''}${html`<p class="muted small mt">送件人 Email　${d.submitterEmail}${d.notice ? html`<br>個資告知　${d.notice.version} 版，${d.notice.by}於 ${dt(d.notice.at)} 確認` : ''}</p>`}</div>
    <div><section class="panel no-print"><h2>文件</h2>${docs.length ? html`<ul class="list docs">${docs.map((x) => html`<li><a href="${x.url || `/api/cases/${id}/docs/${x.id}`}" download="${x.name}">${x.name}</a>${x.mine ? html`<button type="button" class="link" data-doc="${x.id}" data-n="${x.name}">刪除</button>` : ''}<br><span class="muted small">${x.kind}・${(x.size / 1048576).toFixed(1)} MB・${x.uploader}・${dt(x.created_at)}</span></li>`)}</ul>` : html`<p class="muted">還沒有要保書或保單文件。</p>`}
      ${docOpen ? html`<div class="doc-up"><select id="docKind" aria-label="文件類型">${(client ? ['要保書', '保單', '其他文件'] : ['繳費收據', '要保書', '保單', '其他文件']).filter((x) => x !== '繳費收據' || PAYMENT.includes(c.status)).map((x) => html`<option>${x}</option>`)}</select><label class="upload-btn">上傳文件<input type="file" id="doc" accept=".pdf,.jpg,.jpeg,.png"></label></div><p class="muted small">PDF、JPG 或 PNG，每份 8 MB 以內，最多 10 份。</p>` : ''}</section>
    <section class="panel no-print"><h2>案件留言</h2><p class="muted small">公司夥伴、合作夥伴和公司負責人都看得到。</p><div id="msgs" class="msgs" aria-live="polite"></div><form id="msgForm" ${c.client_linked || client ? '' : html`hidden`}><textarea name="text" rows="2" maxlength="1000" required aria-label="留言內容" placeholder="輸入留言"></textarea><p class="form-message error" role="alert"></p><button class="btn-outline">送出留言</button></form></section>
    <section class="panel"><h2>歷程</h2>${client ? '' : html`<form id="memo" class="no-print"><label class="field"><span>內部備註（合作夥伴看不到）</span><input name="note" maxlength="500" required></label>${err}<button class="btn-outline">新增備註</button></form>`}
      <ul class="list log">${events.map((e) => html`<li><b>${eventText(e)}</b>${e.note ? html`<span>${e.note}</span>` : ''}<span class="muted small num">${dt(e.created_at)}・${e.actor}</span></li>`)}</ul></section></div></div></div>`);
  talk(page, id);
  liveFlights(d, page);
  const reload = () => render();
  const policyFields = () => html`<label class="field"><span>保險公司保單號碼（可留空，之後再登錄）</span><input name="policyNo" maxlength="40" autocomplete="off" value="${c.policy_no}"></label><label class="field"><span>保費（元）</span><input name="premium" type="number" min="0" step="1" inputmode="numeric" value="${c.premium}" ${client && ['paid', 'confirmed', 'completed'].includes(c.status) ? html`readonly` : ''}></label>`;
  if ($('[data-act=policy]')) $('[data-act=policy]').onclick = () => dialog({ title: '保單資料', submit: '儲存', body: html`<div class="stack">${policyFields()}</div>`, onSubmit: async (v) => { await api(`/cases/${id}/policy`, { method: 'POST', body: v }); toast('已儲存'); reload(); } });
  if ($('#bill')) $('#bill').onsubmit = (e) => { e.preventDefault(); busy(e.target, async () => { await api(`/cases/${id}/policy`, { method: 'POST', body: formData(e.target) }); toast('已改為待繳費，並通知公司夥伴'); reload(); }); };
  $$('[data-pay]').forEach((b) => { b.onclick = () => { const back = b.dataset.pay === 'return'; dialog({ title: b.textContent, submit: b.textContent, danger: back, intro: back ? '案件會回到待繳費，並通知公司夥伴重新上傳收據。' : '確認後會通知公司負責人完成案件。', body: back ? html`<label class="field"><span>收據的問題（公司夥伴會看到）</span><textarea name="note" maxlength="500" required></textarea></label>` : '', onSubmit: async (v) => { await api(`/cases/${id}/payment`, { method: 'POST', body: { ...v, action: b.dataset.pay } }); toast(back ? '已退回，並通知公司夥伴' : '已確認繳費，並通知公司負責人'); reload(); } }); }; });
  $$('[data-to]').forEach((b) => { b.onclick = () => {
    const to = b.dataset.to, must = ['need_info', 'rejected'].includes(to);
    dialog({ title: b.textContent, submit: b.textContent, danger: ['rejected', 'cancelled'].includes(to),
      body: html`<div class="stack">${to !== 'processing' ? '' : sendTo ? html`<p>${sendTo}會收到通知，並看到這筆報件的完整資料。要送給別人，請先按「${c.client_linked ? '改派' : '指派'}合作夥伴」。</p>` : pick()}${to === 'completed' ? html`${policyFields()}` : ''}<label class="field"><span>${must ? '原因（公司夥伴和合作夥伴都會看到）' : '說明（可留空，合作夥伴也會看到）'}</span><textarea name="note" maxlength="500" ${must ? html`required` : ''}></textarea></label></div>`,
      onSubmit: async (v) => { const r = await api(`/cases/${id}/status`, { method: 'POST', body: { ...v, status: to } }); toast(r.serialNo ? `已完成，沐川編號 ${r.serialNo}` : to === 'processing' && sendTo ? `審核通過，已送給${sendTo}` : `已改為「${STATUS[to]}」`); reload(); } });
  }; });
  const pick = () => html`<label class="field"><span>合作夥伴${partners.length ? '' : '（目前沒有已啟用的帳號）'}</span><select name="partnerId"><option value="">${c.client_linked ? '取消指派' : '先不指派'}</option>${partners.map((u) => html`<option value="${u.id}" ${u.id === c.partner_id || (!c.partner_id && u.id === autoPartner) ? html`selected` : ''}>${u.name}</option>`)}</select></label>`;
  if ($('[data-act=assign]')) $('[data-act=assign]').onclick = () => dialog({ title: '指派合作夥伴', submit: '儲存', intro: '被指派的合作夥伴會收到通知，並看到這筆報件的完整資料。改派後，原本的人就看不到。', body: html`<div class="stack">${pick()}</div>`, onSubmit: async (v) => { await api(`/cases/${id}/assign`, { method: 'POST', body: v }); toast(v.partnerId ? '已指派' : '已取消指派'); reload(); } });
  if ($('[data-act=roster]')) $('[data-act=roster]').onclick = () => savePublic(d.insured, `${c.case_no}_旅平險團體名冊.xls`).catch((e) => toast(e.message));
  $$('[data-doc]').forEach((b) => { b.onclick = () => dialog({ title: `刪除「${b.dataset.n}」？`, submit: '刪除', danger: true, intro: '刪除後無法復原。', body: '', onSubmit: async () => { await api(`/cases/${id}/docs/${b.dataset.doc}`, { method: 'DELETE' }); toast('已刪除'); reload(); } }); });
  const upload = (kindOf) => async (e) => {
    const f = e.target.files[0]; if (!f) return; if (f.size > 8e6) { e.target.value = ''; return toast('檔案請小於 8 MB'); }
    e.target.disabled = true; toast('上傳中…');
    try { const r = await api(`/cases/${id}/docs`, { method: 'POST', raw: f, headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(f.name.slice(0, 80)), 'X-Doc-Kind': encodeURIComponent(kindOf()) } }); toast(r.status === 'paid' ? '收據已上傳，並通知合作夥伴確認' : '文件已上傳'); } catch (x) { toast(x.message); }
    reload();
  };
  if ($('#doc')) $('#doc').onchange = upload(() => $('#docKind').value);
  $$('[data-up]').forEach((x) => { x.onchange = upload(() => x.dataset.up); });
  if ($('[data-act=print]')) $('[data-act=print]').onclick = () => print();
  if ($('#memo')) $('#memo').onsubmit = (e) => { e.preventDefault(); busy(e.target, async () => { await api(`/cases/${id}/memo`, { method: 'POST', body: formData(e.target) }); reload(); }); };
  if ($('#photo')) $('#photo').onchange = async (e) => {
    e.target.disabled = true; toast('上傳中…');
    try { await uploadPhotos(id, [...e.target.files]); toast('照片已上傳'); } catch (x) { toast(x.message); }
    reload();
  };
}
// 案件留言：開著頁面時每 20 秒更新
let talkTimer;
async function talk(page, id) {
  clearInterval(talkTimer); const box = $('#msgs', page), f = $('#msgForm', page); let last = null;
  const load = async () => {
    if (!box.isConnected) return clearInterval(talkTimer); if (document.hidden) return;
    try {
      const r = await api(`/cases/${id}/messages`), key = r.items.at(-1)?.id || ''; if (key === last) return; last = key;
      put(box, r.items.length ? r.items.map((m) => html`<div class="msg ${m.me ? 'me' : ''}"><span class="small muted">${m.name}　${ROLE[m.role]}・${dt(m.at)}</span><p>${m.text}</p></div>`) : html`<p class="muted">${r.open ? '還沒有留言。' : '報件送到合作夥伴後，就能在這裡溝通。'}</p>`); box.scrollTop = box.scrollHeight;
    } catch { /* 留言讀不到時不影響案件內容 */ }
  };
  f.onsubmit = (e) => { e.preventDefault(); busy(f, async () => { const text = f.text.value.trim(); if (!text) throw new Error('請輸入留言內容。'); await api(`/cases/${id}/messages`, { method: 'POST', body: { text } }); f.reset(); await load(); }); };
  await load(); talkTimer = setInterval(load, 20000);
}
// 搭乘日在昨天到明天之間時，查桃園機場的即時狀態
async function liveFlights(d, page) {
  const near = [-1, 0, 1].map((n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10));
  const want = (d.flights || []).filter((f) => near.includes(f.date)); if (!want.length) return;
  try {
    const all = (await Promise.all(['departure', 'arrival'].map((x) => api(`/flights?airport=TPE&dir=${x}`)))).flatMap((r, i) => (r.items || []).map((f) => ({ ...f, dep: !i })));
    const hit = want.map((w) => all.find((f) => f.plan.startsWith(w.date) && [f.no, ...(f.share || [])].includes(w.number))).filter(Boolean);
    const at = $('.cols section.panel', page); if (!hit.length || !at) return;
    const box = document.createElement('div'); box.className = 'notice mt';
    put(box, html`<b>桃園機場即時狀態</b>${hit.map((f) => html`<div class="num">${f.no}　${f.dep ? '往' : '自'}${f.city}　表定 ${f.plan.slice(11)}，最新 ${(f.act || f.est || f.plan).slice(11)}　${f.remark}　第 ${f.terminal || '—'} 航廈 ${f.gate}</div>`)}`); at.append(box);
  } catch { /* 即時狀態只是輔助，查不到不影響案件內容 */ }
}
async function uploadPhotos(id, list) {
  for (const f of list) {
    let bmp;
    try { bmp = await createImageBitmap(f); } catch { throw new Error(`「${f.name}」無法讀取，請改用 JPG 或 PNG。`); }
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height)), cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
    let blob;
    for (const q of [0.85, 0.7, 0.5]) { blob = await new Promise((r) => { cv.toBlob(r, 'image/jpeg', q); }); if (blob.size < 1.4e6) break; }
    await api(`/cases/${id}/files`, { method: 'POST', raw: blob, headers: { 'Content-Type': 'image/jpeg', 'X-File-Name': encodeURIComponent(f.name.slice(0, 60)) } });
  }
}

/* ---------- 管理：帳號、紀錄 ---------- */
const USTAT = { pending: '待核准', active: '使用中', disabled: '已停用', rejected: '已拒絕' };
async function peopleView(page, q) {
  const d = await api(`/people?page=${q.get('page') || 1}`), admin = me.role === 'admin', pages = Math.ceil(d.total / d.size);
  put(page, html`<section class="panel content"><h2>保戶資料　<span class="muted small num">共 ${d.total} 筆</span></h2><p class="muted">${admin ? '這裡是所有公司夥伴的保戶。' : '這裡是你經手過的保戶，其他公司夥伴看不到。'}保戶要求刪除時，請在這裡刪除；已送出的案件紀錄會另外保留。</p>
    ${d.items.length ? html`<div class="table"><table class="cards"><thead><tr><th>姓名</th><th>證號</th><th>電話</th>${admin ? html`<th>公司夥伴</th>` : ''}<th>更新</th><th></th></tr></thead><tbody>${d.items.map((p) => html`<tr><td><b>${p.name}</b></td><td class="num">${p.nationalId}</td><td class="num" data-l="電話">${p.phone || '—'}</td>${admin ? html`<td data-l="公司夥伴">${p.agent_name} <span class="muted num">${p.agent_code}</span></td>` : ''}<td class="num small nw" data-l="更新">${dt(p.updated_at)}</td><td class="right"><button class="btn-outline danger btn-sm" data-del="${p.id}" data-n="${p.name}">刪除</button></td></tr>`)}</tbody></table></div>` : html`<p class="empty">送出第一件報件後，保戶資料會自動保存在這裡。</p>`}
    ${pages > 1 ? html`<div class="row between mt">${d.page > 1 ? html`<a class="btn-outline btn-sm" href="#/people?page=${d.page - 1}">上一頁</a>` : html`<span></span>`}<span class="num muted">${d.page}／${pages}</span>${d.page < pages ? html`<a class="btn-outline btn-sm" href="#/people?page=${d.page + 1}">下一頁</a>` : html`<span></span>`}</div>` : ''}</section>`);
  $$('[data-del]', page).forEach((b) => { b.onclick = () => dialog({ title: `刪除「${b.dataset.n}」的保戶資料？`, submit: '刪除', danger: true, intro: '刪除後無法復原，下次報件需要重新輸入。', body: '', onSubmit: async () => { await api(`/people/${b.dataset.del}`, { method: 'DELETE' }); toast('已刪除'); render(); } }); });
}
async function usersView(page) {
  const [{ items }, set] = await Promise.all([api('/admin/users'), api('/admin/settings')]);
  const act = (u) => [u.status === 'pending' && ['approve', '核准', 'btn-primary'], u.status === 'pending' && ['reject', '拒絕', 'btn-outline danger'], u.status === 'active' && ['reset', '重設密碼', 'btn-outline'], u.status === 'active' && u.role !== 'admin' && ['disable', '停用', 'btn-outline danger'], u.status === 'disabled' && ['enable', '啟用', 'btn-outline']].filter(Boolean);
  put(page, html`<section class="panel content"><h2>固定合作夥伴</h2><p class="muted">按「審核通過」後，報件會自動送到這個帳號，不用逐件指派。個別案件仍可改派。</p><form id="auto" class="auto"><label class="field"><span>合作夥伴帳號</span><select name="partnerId"><option value="">自動（只有一位合作夥伴時，送給他）</option><option value="off" ${set.partnerId === 'off' ? html`selected` : ''}>不自動送出</option>${set.partners.map((u) => html`<option value="${u.id}" ${u.id === set.partnerId ? html`selected` : ''}>${u.name}</option>`)}</select></label><label class="field"><span>什麼時候送出</span><select name="when"><option value="approve">審核通過後送出</option><option value="submit" ${set.when === 'submit' ? html`selected` : ''}>公司夥伴送件後立即送出</option></select></label><button class="btn-primary">儲存</button><p class="form-message error" role="alert"></p></form></section><section class="panel"><h2>所有帳號</h2><p class="muted">公司夥伴負責報件；合作夥伴只看得到指派給他的報件。核准前請確認對方身分。</p><div class="table"><table class="cards"><thead><tr><th>姓名</th><th>狀態</th><th>聯絡方式</th><th class="right">案件</th><th>上次登入</th><th></th></tr></thead><tbody>
    ${items.map((u) => html`<tr><td><b>${u.name}</b><br><span class="muted small num">${ROLE[u.role]} ${u.business_code || ''}</span></td><td><span class="tag ${u.status}">${USTAT[u.status]}</span></td><td class="small">${u.email}<br>${u.phone}</td><td class="right num" data-l="案件">${u.cases}</td><td class="small num nw" data-l="上次登入">${dt(u.last_login_at)}</td>
      <td><div class="row">${act(u).map(([a, l, k]) => html`<button class="${k} btn-sm" data-u="${u.id}" data-a="${a}" data-n="${u.name}">${l}</button>`)}</div></td></tr>`)}</tbody></table></div></section>`);
  $('#auto').onsubmit = (e) => { e.preventDefault(); busy(e.target, async () => { const v = formData(e.target); await api('/admin/settings', { method: 'POST', body: v }); toast(v.partnerId === 'off' ? '已關閉自動送出' : '已儲存，審核通過的報件會自動送出'); }); };
  $$('[data-u]').forEach((b) => { b.onclick = async () => {
    const { u, a, n } = b.dataset, run = () => api(`/admin/users/${u}/${a}`, { method: 'POST' });
    if (['reject', 'disable'].includes(a)) return dialog({ title: `${b.textContent}「${n}」？`, submit: b.textContent, danger: true, intro: a === 'disable' ? '對方會立即登出，既有案件會保留。之後可以重新啟用。' : '對方將無法使用這個 Email 登入。', body: '', onSubmit: async () => { await run(); render(); } });
    b.disabled = true;
    try { const r = await run(); if (a === 'reset') { b.disabled = false; return linkDialog('重設密碼', `${r.sent ? `已寄到 ${r.to}。也可以` : ''}把連結傳給 ${n}，由本人設定新密碼。`, r); } toast(a === 'approve' ? `已核准，識別碼 ${r.businessCode}` : '已啟用'); render(); } catch (e) { toast(e.message); b.disabled = false; }
  }; });
}
async function auditView(page) {
  const [{ items }, src] = await Promise.all([api('/admin/audit'), api('/admin/sources')]);
  const s = (ok) => html`<span class="tag ${ok ? 'good' : 'warn'}">${ok ? '已設定' : '尚未設定'}</span>`;
  put(page, html`<section class="panel content"><h2>外部資料連線</h2><div class="row"><span>桃園機場航班 ${s(src.taoyuan)}</span><span>其他機場航班（TDX）${s(src.tdx)}</span><span>票價（Travelpayouts）${s(src.fares)}</span><span>Email 寄送（Resend）${s(src.mail)}</span></div></section>
    <section class="panel"><h2>最近 200 筆</h2><div class="table"><table class="cards"><thead><tr><th>時間</th><th>人員</th><th>動作</th><th>對象</th><th>IP</th></tr></thead><tbody>${items.map((l) => html`<tr><td class="num nw">${dt(l.at)}</td><td>${l.name || '—'} <span class="muted num">${l.business_code || ''}</span></td><td>${l.action}</td><td class="num small">${l.target}</td><td class="num small muted">${l.ip}</td></tr>`)}</tbody></table></div></section>`);
}

/* ---------- 路由 ---------- */
async function render() {
  const turn = ++view, [path, qs] = location.hash.replace(/^#\/?/, '').split('?'), q = new URLSearchParams(qs), [seg, arg] = path.split('/');
  const staff = me && me.role !== 'client', admin = me?.role === 'admin', page = document.createElement('div');
  if ($('#dialog').open && !$('#dialog form')?.contains(document.activeElement)) $('#dialog').close();
  chrome(seg);
  $('#view').replaceChildren(page);
  refreshCounts();
  const wiz = (isEdit) => wizard(page, { me, isEdit, upload: uploadPhotos, needLogin: () => loginDialog('登入後會自動送出這筆案件，填好的資料會保留。') });
  const run = { reset: () => arg && tokenView(page, arg), setup: () => setupView(page),
    '': () => (me.role === 'client' ? null : wiz()), travel: () => me && travelPage(page), retire: () => { retirePage(page); }, notices: () => me && noticesPage(page, refreshCounts), case: () => me && caseView(page, arg),
    apps: () => { appsView(page); }, overview: () => staff && homeView(page), cases: () => casesView(page, q), people: () => staff && peopleView(page, q), edit: () => staff && loadEdit(arg).then(() => turn === view && wiz(true)), users: () => admin && usersView(page), audit: () => admin && auditView(page) }[seg];
  if (!me && !['reset', 'setup'].includes(seg)) return homePage(page, { login: () => loginDialog(), apply: applyDialog });
  try {
    const r = run?.();
    if (r === false || r === null || (!run)) return go(me ? '#/apps' : '#/');
    if (r?.then) { const wait = setTimeout(() => { if (!page.firstChild) put(page, html`<p class="empty">載入中…</p>`); }, 250); try { await r; } finally { clearTimeout(wait); } }
  } catch (e) { if (turn === view) put(page, html`<section class="panel content"><h2>無法載入</h2><p class="notice bad">${e.message}</p><a class="btn-outline" href="#/">回到首頁</a></section>`); }
}
addEventListener('hashchange', () => { scrollTo(0, 0); render(); });
addEventListener('signed-out', () => { if (me) { me = null; chrome(''); if (location.hash.replace(/^#\/?/, '')) location.hash = '#/'; loginDialog('登入已過期，請重新登入。'); } });
$('#noticeLink').onclick = noticeDialog;
startWater($('#hero'));
api('/me').then((r) => { me = r.user; }).catch((e) => toast(e.message)).finally(async () => {
  await render();
  if (!me && !location.hash.replace(/^#\/?/, '') && (await api('/setup').catch(() => ({}))).needsSetup) $('#view').insertAdjacentHTML('afterbegin', '<p class="notice mt">系統還沒有公司負責人。<a href="#/setup">建立第一位公司負責人</a></p>');
});
