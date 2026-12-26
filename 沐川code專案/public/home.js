// 登入前的主頁：說明系統在做什麼、怎麼使用。這一頁任何人都看得到，不放案件資料或數據。
import { html, $, $$, put, noticeDialog, RIDE } from './lib.js';

// 主頁的聯絡方式，留空的項目不會顯示
export const COMPANY = { ceo: '呂洋豪', phone: '0918338252', email: 's0918338252@gmail.com', line: '', approveTime: '一天內' };

const PATH = 'M-10 40 C40 12 60 14 100 34 S220 78 300 50 S420 6 500 34 S620 76 700 46 S780 24 812 32';
const X = [80, 240, 400, 560, 720];
const STEPS = [
  { t: '送件', who: '公司夥伴', d: '填寫旅遊險或汽機車險報件。輸入證號就能帶入舊資料，團體名單可以用 Excel 匯入。', out: '產生 NS 開頭的案件編號，並通知公司負責人' },
  { t: '審核', who: '公司負責人', d: '檢查報件內容。資料不齊時要求補件，並寫明原因，公司夥伴補好後再送回。', out: '結果和原因會通知公司夥伴' },
  { t: '送交', who: '系統自動、公司負責人', d: '審核通過的報件會送到固定的合作夥伴帳號，也可以改派給其他人。只有收到的人看得到這筆資料。', out: '合作夥伴收到新報件通知' },
  { t: '繳費', who: '合作夥伴、公司夥伴', d: '合作夥伴上傳要保書並填寫保費，公司夥伴繳費後上傳收據。有問題可以在案件裡直接留言。', out: '合作夥伴確認收據，再通知公司負責人' },
  { t: '完成', who: '公司負責人', d: '合作夥伴確認繳費後，由公司負責人完成案件。保單號碼可以之後再登錄。', out: '保留文件、留言和完整歷程' },
];
const ROLES = [
  { k: '公司夥伴', img: 'agent', alt: '報件填寫畫面', for: '負責幫保戶報件的人', s: ['登入後在「報件中心」選擇險種，依四個步驟填寫', '送出後在「我的案件」查看進度，需要補件或繳費時會收到通知', '繳費後在案件裡上傳收據，合作夥伴會收到通知'] },
  { k: '合作夥伴', img: 'partner', alt: '收到的報件畫面', for: '接收報件、辦理投保的保險業務員', s: ['申請帳號時選「合作夥伴」，等公司負責人核准', '有報件送到你的帳號時會收到通知，在「收到的報件」查看', '上傳要保書並填寫保費，公司夥伴繳費後再確認收據，有疑問就在案件裡留言'] },
  { k: '公司負責人', img: 'admin', alt: '營運總覽畫面', for: '審核報件、管理帳號的人', s: ['在「總覽」查看等待處理的案件，在「帳號管理」核准新夥伴', '審核報件或要求補件，通過後自動送到合作夥伴', '合作夥伴確認繳費後，按「完成案件」結案'] },
];
const faq = () => [
  ['申請帳號後，為什麼不能登入？', `帳號要先由公司負責人核准。${COMPANY.approveTime ? `通常${COMPANY.approveTime}會完成。` : ''}核准後，用申請時的 Email 和密碼登入。`],
  ['忘記密碼怎麼辦？', '請用主頁下方的聯絡方式聯絡公司負責人。負責人會產生一組重設連結，由你自己設定新密碼。'],
  ['手機怎麼收到通知？', '登入後到「通知」分頁，按「開啟通知」。iPhone 要先用瀏覽器的「分享」把網站加入主畫面，再從主畫面打開。'],
  ['送出報件就完成投保了嗎？', '還沒有。送件只是把資料交給沐川處理，保障內容以保險公司核發的保單為準。'],
];
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

// 分頁鍵盤操作：左右鍵切換，Home／End 跳到頭尾
function tabs(list, show) {
  const set = (i, focus) => { list.forEach((b, j) => { b.setAttribute('aria-selected', i === j); b.tabIndex = i === j ? 0 : -1; }); if (focus) list[i].focus(); show(i); };
  list.forEach((b, i) => { b.onclick = () => set(i); b.onkeydown = (e) => { const n = { ArrowRight: (i + 1) % list.length, ArrowLeft: (i + list.length - 1) % list.length, Home: 0, End: list.length - 1 }[e.key]; if (n != null) { e.preventDefault(); set(n, true); } }; });
  return set;
}

export function homePage(page, { login, apply }) {
  const contact = [['公司負責人（CEO）', COMPANY.ceo], ['電話', COMPANY.phone && html`<a class="num" href="tel:${COMPANY.phone}">${COMPANY.phone.replace(/^(09\d\d)(\d{3})(\d{3})$/, '$1-$2-$3')}</a>`], ['Email', COMPANY.email && html`<a href="mailto:${COMPANY.email}">${COMPANY.email}</a>`], ['LINE', COMPANY.line]].filter(([, v]) => v);
  put(page, html`<div class="home content">
    <section class="panel" id="how"><div class="home-head"><h2>一筆報件怎麼走</h2><p>點河上的任一站，看這一步由誰處理。</p></div>
      <div class="trip"><svg viewBox="0 -20 800 104" aria-hidden="true"><path d="${PATH}" fill="none" stroke="#dde5e9" stroke-width="15" stroke-linecap="round"/><path id="flowed" d="${PATH}" fill="none" stroke="#3a86a8" stroke-width="9" stroke-linecap="round"/><g id="boat" color="#0d2a44"><g transform="translate(-25 -40) scale(1.1)">${RIDE.plane}</g></g></svg>
        <div class="trip-stops" role="tablist" aria-label="報件流程">${STEPS.map((s, i) => html`<button type="button" role="tab" id="st${i}" aria-controls="stepBox">${i + 1}<span>${s.t}</span></button>`)}</div></div>
      <div id="stepBox" role="tabpanel" aria-live="polite"></div></section>
    <section class="panel" id="roles"><div class="home-head"><h2>選你的身分，看怎麼使用</h2></div>
      <div class="role-tabs" role="tablist" aria-label="身分">${ROLES.map((r, i) => html`<button type="button" role="tab" id="ro${i}" aria-controls="roleBox">${r.k}</button>`)}</div><div id="roleBox" role="tabpanel"></div></section>
    <section class="panel safe"><div class="home-head"><h2>保戶資料怎麼保護</h2></div>
      <ul><li><b>加密保存</b>身分證字號、生日、地址等保戶資料與照片，都加密後才存進資料庫。</li><li><b>只給相關的人</b>公司夥伴只看得到自己經手的案件，合作夥伴只看得到指派給他的報件。</li><li><b>查看留紀錄</b>負責人和合作夥伴查看案件、帶入保戶資料，以及每次狀態變更，都會記下時間和人員。</li></ul><button type="button" class="link" id="homeNotice">查看個人資料告知書</button></section>
    <div class="home-two"><section class="panel"><h2>常見問題</h2>${faq().map(([q, a]) => html`<details><summary>${q}</summary><p>${a}</p></details>`)}</section>
      <section class="panel about"><h2>關於沐川</h2><p class="motto">讓閒置資產創造價值，<br>讓資產經營走向智慧化。</p><p>沐川以智慧資產管理為發展方向，從智慧停車、閒置土地活化到 AI 收益分析，逐步建立可以複製的管理方式。</p><p>這個網站是沐川的內部工作平台，產物報件是其中一項功能，之後會陸續加入公司其他工作需要的功能。</p>
        ${contact.length ? html`<dl class="dl">${contact.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` : ''}</section></div>
    <section class="home-end"><h2>準備好了嗎？</h2><div class="row"><button type="button" class="btn-primary" data-go="login">登入</button><button type="button" class="btn-outline" data-go="apply">申請帳號</button></div></section></div>`);
  $$('[data-go]', page).forEach((b) => { b.onclick = b.dataset.go === 'login' ? login : apply; }); $('#homeNotice').onclick = noticeDialog;

  const path = $('#flowed'), boat = $('#boat'), len = path.getTotalLength();
  const at = X.map((x) => { let a = 0, b = len; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (path.getPointAtLength(m).x < x) a = m; else b = m; } return a; });
  path.setAttribute('stroke-dasharray', `0 ${len}`);
  let cur = at[0], raf = 0;
  const place = (l) => { cur = l; const p = path.getPointAtLength(l), q = path.getPointAtLength(Math.min(len, l + 6)), r = Math.atan2(q.y - p.y, q.x - p.x) * 57.3; boat.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${r * 0.5})`); path.setAttribute('stroke-dasharray', `${l} ${len}`); };
  const sail = (to) => { cancelAnimationFrame(raf); if (calm()) return place(to); const from = cur, t0 = performance.now(), ms = 500 + Math.abs(to - from) * 1.4; const f = (t) => { if (!path.isConnected) return; const k = Math.min(1, (t - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2; place(from + (to - from) * e); if (k < 1) raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); };
  const step = tabs($$('.trip-stops button', page), (i) => { const s = STEPS[i]; $('#stepBox').setAttribute('aria-labelledby', `st${i}`); put($('#stepBox'), html`<div class="step-card"><div><p class="who">${s.who}</p><h3>${s.t}</h3></div><p>${s.d}</p><p class="out"><b>接下來</b>${s.out}</p></div>`); sail(at[i]); });
  place(at[0]); step(0);
  const role = tabs($$('.role-tabs button', page), (i) => { const r = ROLES[i]; $('#roleBox').setAttribute('aria-labelledby', `ro${i}`); put($('#roleBox'), html`<div class="role-card"><div><p class="who">${r.for}</p><ol>${r.s.map((x) => html`<li>${x}</li>`)}</ol></div><figure><img src="./img/home-${r.img}.webp" width="960" height="600" alt="${r.alt}" loading="lazy"><figcaption>${r.alt}（示範資料）</figcaption></figure></div>`); });
  role(0);
}
