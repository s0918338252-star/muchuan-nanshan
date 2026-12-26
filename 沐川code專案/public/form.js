// 報件精靈：沿用學長原版的四步驟、區塊順序與欄位。草稿只留在記憶體，登出即清除。
import { toIso } from './dates.js';
import { CITIES, districts, cityName } from './zips.js';
import { readXls, isPublic, fromPublic, savePublic, RELS, CONTACT } from './roster.js';
import { html, $, $$, put, api, today, toast, day, RIDE, rideOf, noticeDialog } from './lib.js';

const NAT = ['本國籍', '外國籍'], SEX = ['男', '女'], REL = ['本人', '配偶', '父母', '子女', '其他'];
const CLASSES = { 汽車: ['03－自用小客車', '04－自用小貨車', '22－客貨兩用車'], 機車: ['01－普通重型機車', '02－普通輕型機車', '32－大型重型機車'] };
const person = () => ({ name: '', nationalId: '', birthDate: '', gender: '', nationality: '', guardian: '', plan: '', sumInsured: '', passport: '', englishName: '', phone: '', beneficiary: '', email: '', relationship: '', country: '', amount: '', ben: ben() });
const ben = () => ({ rel: '', name: '', nationalId: '', birthDate: '', nation: '', contact: '0', address: '', phone: '' });
const bulk = { plan: '', guardian: '', sumInsured: '', amount: '' };
const fresh = () => ({ product: 'travel', submitterEmail: '', trip: { region: '', mode: '單人投保', productName: '海外旅行綜合保險', project: '金平安PRO6', destinations: ['', '', ''], startDate: '', startTime: '', endDate: '', endTime: '' },
  applicant: { name: '', nationalId: '', nationality: '', gender: '', birthDate: '', representative: '', representativeNationality: '', email: '', phone: '', landline: '', postalCode: '', city: '', district: '', address: '', relationship: '', occupationType: '', occupation: '', ePolicy: '是' },
  insured: [person()], same: false, flights: [], delayNotice: false, owner: { identity: '自然人', nationalId: '', name: '', birthText: '', nation: '本國', foreign: '' }, vehicle: { type: '汽車', age: '已有車號', plate: '', class: '', electric: '', serial: '', brand: '' }, privacy: false, coverage: [], notes: '', consent: false });
let rideX = null, s = fresh(), step = 1, photos = [], editId = null, editNo = '', done = null, pending = false, sender = null;
export const resetDraft = () => { s = fresh(); step = 1; photos = []; editId = null; done = null; pending = false; };
// 登入後由新的畫面接手送出
export const resumeSend = () => { const go = pending; pending = false; if (go) sender?.(); return go; };

const at = (p) => p.split('.').reduce((a, k) => a?.[k], s);
const set = (p, v) => { const k = p.split('.'), l = k.pop(); k.reduce((a, x) => a[x], s)[l] = v; };
const empty = (p) => !p.name && !p.nationalId;
const lab = (l, req) => html`<span>${l}${req ? html` <em>*</em>` : ''}</span>`;
const inp = (l, p, { type = 'text', ph = '', req = true, full, note, dis, extra = '' } = {}) => html`<label class="field ${full ? 'full' : ''}">${lab(l, req)}<input data-p="${p}" type="${type}" value="${at(p) ?? ''}" placeholder="${ph}" autocomplete="off" ${req ? html`required` : ''} ${dis ? html`disabled` : ''} ${extra}>${note ? html`<small class="muted">${note}</small>` : ''}</label>`;
const sel = (l, p, list, { req = true, blank = true } = {}) => html`<label class="field">${lab(l, req)}<select data-p="${p}" ${req ? html`required` : ''}>${blank ? html`<option value="">請選擇</option>` : ''}${list.map((x) => html`<option ${at(p) === x ? html`selected` : ''}>${x}</option>`)}</select></label>`;
// 下拉選單；舊資料裡不在清單上的值仍會保留
const pickSel = (l, p, list, ph = '請選擇') => { const v = at(p); return html`<label class="field">${lab(l, false)}<select data-p="${p}"><option value="">${ph}</option>${(v && !list.includes(v) ? [v, ...list] : list).map((x) => html`<option ${v === x ? html`selected` : ''}>${x}</option>`)}</select></label>`; };
const radio = (l, p, list, full) => html`<div class="field ${full ? 'full' : ''}">${lab(l, true)}<div class="choice-group">${list.map(([v, t]) => html`<label class="choice-option"><input type="radio" name="${p}" data-p="${p}" value="${v}" ${at(p) === v ? html`checked` : ''}><span>${t || v}</span></label>`)}</div></div>`;
const chk = (l, p, cls = '') => html`<label class="checkline ${cls}"><input type="checkbox" data-p="${p}" ${at(p) ? html`checked` : ''}><span>${l}</span></label>`;
const info = (t) => html`<div class="info-strip"><span class="info-icon">i</span><span>${t}</span></div>`;
const PLANE = html`<svg viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M31 6c-1.500-2-4-1.500-6 .5L20 11 6 7 3.500 9.500 15 16l-5 6-5-.5L3 23.500l6 2.500 2.500 6 2-2-.5-5 6-5 6.500 11.500L28 29l-4-14 5-5c1.500-1.500 2.500-3 2-4z"/></svg>`;
const CAR = html`<svg viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M3 24v-6l4-2 3-7h14l3 7 4 2v6H3zM7 16h20M6 24v3M28 24v3"/><circle cx="9" cy="20" r="1.500"/><circle cx="25" cy="20" r="1.500"/></svg>`;

const pages = {
  1: () => html`<div class="product-grid">${[['travel', PLANE, '旅遊保險', '旅遊平安險＋旅遊不便險（同一路徑填寫）'], ['vehicle', CAR, '汽機車保險', '先選擇汽車或機車，再填寫車主及車籍資料']].map(([k, i, t, d]) => html`<button type="button" class="product-card ${s.product === k ? 'selected' : ''}" data-product="${k}" aria-pressed="${s.product === k}" ${editId ? html`disabled` : ''}><span class="product-icon">${i}</span><span class="product-title">${t}</span><span class="product-desc">${d}</span><span class="selected-mark">✓</span></button>`)}</div>
    ${info('旅平險及旅遊不便險支援單人與團體投保；團體案件可線上逐筆建立名冊，亦可匯入 Excel。')}`,
  2: (me) => (s.product === 'travel' ? html`<div class="setup-block"><div class="field-grid">
      ${sel('投保地區', 'trip.region', ['國內', '海外'])}${sel('投保方式', 'trip.mode', ['單人投保', '多人團體投保'], { blank: false })}
      <label class="field">${lab('被保險人總人數', true)}<input id="count" type="number" min="1" max="100" value="${s.insured.length}" ${s.trip.mode === '單人投保' ? html`disabled` : ''}><small class="muted">單人投保為 1 人；多人投保可直接輸入總人數（最多 100 人），也可在下一步逐筆新增。</small></label>
      ${sel('商品名稱', 'trip.productName', ['海外旅行綜合保險', '國內旅行綜合保險'], { blank: false })}${sel('專案別', 'trip.project', ['金平安PRO6'], { blank: false })}
      ${inp('主要旅遊地點（1）', 'trip.destinations.0', { ph: '請輸入第一個旅遊地點' })}${inp('主要旅遊地點（2）', 'trip.destinations.1', { ph: '選填', req: false })}${inp('主要旅遊地點（3）', 'trip.destinations.2', { ph: '選填', req: false })}
      ${inp('出發日期', 'trip.startDate', { type: 'date' })}${inp('出發時間', 'trip.startTime', { type: 'time' })}${inp('返國日期', 'trip.endDate', { type: 'date' })}${inp('結束時間', 'trip.endTime', { type: 'time' })}</div>
      <div class="same-person-row mt">${chk('投保含有「班機延誤保險」，可申請班機延誤通知服務（需填寫要保人手機或 Email）', 'delayNotice')}</div>
      ${s.delayNotice ? html`<div class="applicant-box"><h3>航班資訊</h3><p class="subdesc">請依機票資料填寫搭乘日期及航班編號；可按「＋」新增多筆。</p>${info('請確認搭乘日期位於本次保障期間內，航班編號請依機票正確填寫。')}
        ${s.flights.map((f, i) => html`<div class="person-card mt"><div class="person-card-head"><b>航班 ${String(i + 1).padStart(2, '0')}</b>${s.flights.length > 1 ? html`<button type="button" data-act="delFlight" data-i="${i}">移除此筆</button>` : ''}</div><div class="field-grid">${inp('搭乘日期', `flights.${i}.date`, { type: 'date' })}${inp('航班編號', `flights.${i}.number`, { ph: '例如：BR198' })}</div></div>`)}
        <button type="button" class="btn-outline mt" data-act="addFlight">＋ 新增航班資訊</button></div>` : ''}
      ${info('保障期間需包含實際搭乘日期及時間；主要旅遊地點最多三個。人數不包含要保人。')}</div>`
    : html`<div id="vehicleSetup" class="setup-block"><div class="applicant-box"><h3>車主資料</h3><div class="field-grid">${sel('身份', 'owner.identity', ['自然人', '法人'], { blank: false })}${inp('身分證字號／統一編號', 'owner.nationalId', { ph: '請輸入', note: me && '曾報件的保戶會自動帶入資料' })}${inp('姓名／公司名稱', 'owner.name', { ph: '請輸入' })}${inp('出生年月日／設立日期', 'owner.birthText', { ph: '例如：0850809' })}
        ${radio('國籍／註冊地', 'owner.nation', [['本國'], ['外國']])}${inp('國籍／註冊地區', 'owner.foreign', { ph: '外國人士／法人請填寫', req: s.owner.nation === '外國', dis: s.owner.nation !== '外國' })}</div></div>
      <div class="applicant-box"><h3>車籍資料</h3><div class="field-grid">${radio('車輛類型', 'vehicle.type', [['汽車'], ['機車']], true)}${radio('新／舊車', 'vehicle.age', [['已有車號'], ['新車', '新車（即將領牌之全新車）']], true)}
        ${inp('車牌號碼', 'vehicle.plate', { ph: s.vehicle.age === '新車' ? '新車尚未領牌可暫不填' : '例如：AGS-8888', req: s.vehicle.age !== '新車' })}${sel('車種', 'vehicle.class', CLASSES[s.vehicle.type])}${sel('是否為純電動車（不含油電混合車）', 'vehicle.electric', ['否', '是'])}${inp('引擎號碼／車身號碼', 'vehicle.serial', { ph: '請依行照填寫' })}${inp('廠牌', 'vehicle.brand', { ph: '請輸入廠牌' })}</div></div>
      <div class="same-person-row">${chk('已提供車主個人資料告知書，並取得同意', 'privacy')}<button type="button" class="link" data-act="notice">查看告知書</button></div></div>`),
  3: (me) => html`${s.product === 'vehicle' ? html`<div class="applicant-box"><h3>選擇投保險種</h3><p class="subdesc">可單選或複選，至少選擇一項。</p><div class="same-person-row mt">${['強制險', '任意險'].map((x) => html`<label class="checkline"><input type="checkbox" data-cov="${x}" ${s.coverage.includes(x) ? html`checked` : ''}><span>${x}</span></label>`)}</div></div>` : ''}
    <div class="agent-box"><h3>送件資料</h3><div class="field-grid"><label class="field"><span>夥伴識別碼</span><input disabled value="${me?.businessCode ? `${me.businessCode}　${me.name}` : '登入後由系統自動帶入'}"></label>${inp('送件人 Email', 'submitterEmail', { type: 'email', full: true, ph: '承辦人員聯絡用' })}</div></div>
    ${s.product === 'travel' ? html`<div class="applicant-box"><div class="subhead"><div><p class="kicker">APPLICANT</p><h3>要保人資料｜基本資料</h3></div><span class="count-pill">固定 1 位</span></div><div class="field-grid">
        ${inp('要保人／投保代理人姓名', 'applicant.name', { ph: '請輸入姓名' })}${inp('統編／證號', 'applicant.nationalId', { ph: '身分證字號或居留證號', note: me && '曾報件的保戶會自動帶入資料' })}${sel('國籍／註冊地', 'applicant.nationality', NAT)}${sel('性別', 'applicant.gender', SEX)}${inp('出生年月日', 'applicant.birthDate', { type: 'date' })}${inp('代表人', 'applicant.representative', { req: false, ph: '請輸入代表人姓名' })}${sel('代表人國籍', 'applicant.representativeNationality', NAT, { req: false })}
        ${inp('E-mail', 'applicant.email', { type: 'email', ph: '請輸入 Email' })}${inp('聯絡電話（手機）', 'applicant.phone', { type: 'tel', ph: '請輸入手機' })}${inp('聯絡電話（市話）', 'applicant.landline', { req: false, ph: '區碼／市話／分機' })}${pickSel('縣市', 'applicant.city', CITIES)}${pickSel('行政區', 'applicant.district', districts(s.applicant.city).map((x) => x[0]), s.applicant.city ? '請選擇' : '請先選擇縣市')}${inp('郵遞區號', 'applicant.postalCode', { req: false, ph: '選擇行政區後自動帶入' })}${inp('詳細地址', 'applicant.address', { ph: '請輸入詳細地址' })}
        ${sel('與被保險人關係', 'applicant.relationship', REL)}${sel('職業類別', 'applicant.occupationType', ['一般', '註一所列職業'])}${inp('職業名稱', 'applicant.occupation', { req: false, ph: '請輸入職業名稱' })}${sel('是否索取電子保單', 'applicant.ePolicy', ['是', '否'], { req: false, blank: false })}</div></div>
      <div class="insured-box"><div class="subhead"><div><p class="kicker">INSURED PERSONS</p><h3>被保險人資料｜單筆輸入／整批匯入</h3><p class="subdesc">共 ${s.insured.length} 位被保險人</p></div><button type="button" class="btn-outline" data-act="template">下載團體公版名冊</button></div>
        <div class="same-person-row">${chk('要保人同時為第 1 位被保險人（自動帶入資料，可再修改）', 'same')}</div>
        <div class="import-row"><div><b>已有 Excel 名冊？</b><small>可匯入旅平險團體公版（.xls），也支援 .xlsx 和 .csv。會加在現有名單後面，證號重複的自動略過。</small></div><label class="upload-btn">匯入名冊<input type="file" id="xl" accept=".xls,.xlsx,.csv"></label></div>
        ${s.insured.length > 1 ? html`<div class="import-row bulk"><div><b>整批設定</b><small>套用到所有還沒填的人，已填的不會改變。</small></div><div class="row">${[['plan', '投保計劃別', ['計劃一', '計劃二', '計劃三', '計劃四', '小三通計劃A']], ['guardian', '受監護宣告', ['否', '是']], ['sumInsured', '保險金額', ['依計劃別', '自訂／待確認']]].map(([k, l, o]) => html`<select data-bulk="${k}" aria-label="${l}"><option value="">${l}</option>${o.map((x) => html`<option ${bulk[k] === x ? html`selected` : ''}>${x}</option>`)}</select>`)}<button type="button" class="btn-outline" data-act="bulk">套用</button></div></div>` : ''}
        <div class="insured-list">${s.insured.map((p, i) => { const k = `insured.${i}.`; return html`<article class="person-card" data-n="${i + 1}"><div class="person-card-head"><b>被保險人 ${String(i + 1).padStart(2, '0')}</b>${s.insured.length > 1 ? html`<button type="button" data-act="del" data-i="${i}">移除此人</button>` : ''}</div><div class="field-grid">
          ${inp('姓名', `${k}name`, { ph: '請輸入姓名' })}${inp('身分證字號／證號', `${k}nationalId`, { ph: '請輸入證號' })}${inp('出生年月日', `${k}birthDate`, { type: 'date' })}${sel('性別', `${k}gender`, SEX)}${sel('國籍', `${k}nationality`, NAT)}${sel('受監護宣告？', `${k}guardian`, ['是', '否'])}${sel('投保計劃別', `${k}plan`, ['計劃一', '計劃二', '計劃三', '計劃四', '小三通計劃A'])}${sel('身故及失能保險金額', `${k}sumInsured`, ['依計劃別', '自訂／待確認'])}${p.sumInsured === '自訂／待確認' ? inp('主約投保保額（萬元）', `${k}amount`, { req: false, type: 'number', ph: '例如：1200', extra: html`min="1" max="9999"` }) : ''}${p.nationality === '外國籍' ? inp('國籍（國家）', `${k}country`, { req: false, ph: '例如：新加坡' }) : ''}
          ${inp('護照號碼', `${k}passport`, { req: false, ph: '外籍人士請填寫' })}${inp('英文姓名', `${k}englishName`, { req: false, ph: '依護照英文姓名' })}${inp('聯絡電話（手機）', `${k}phone`, { req: false, type: 'tel', ph: '請輸入手機' })}${sel('身故受益人', `${k}beneficiary`, ['法定繼承人', '指定受益人'])}${inp('E-mail', `${k}email`, { req: false, type: 'email', ph: '索取英文投保證明時必填' })}${inp('與要保人關係', `${k}relationship`, { req: false, ph: '例如：本人、配偶、子女' })}</div>
          ${p.beneficiary === '指定受益人' ? html`<div class="ben-box"><b>身故受益人</b><div class="field-grid">${sel('與被保險人關係', `${k}ben.rel`, RELS)}${inp('姓名', `${k}ben.name`, { ph: '第 1 位受益人' })}${inp('證號', `${k}ben.nationalId`, { req: false, ph: '外國人填護照號碼' })}${inp('出生年月日', `${k}ben.birthDate`, { req: false, type: 'date' })}${inp('國籍', `${k}ben.nation`, { req: false, ph: '中華民國籍免填' })}<label class="field">${lab('聯絡方式', true)}<select data-p="${k}ben.contact">${Object.entries(CONTACT).map(([v, t]) => html`<option value="${v}" ${p.ben.contact === v ? html`selected` : ''}>${t}</option>`)}</select></label>${p.ben.contact === '2' ? html`${inp('聯絡地址', `${k}ben.address`)}${inp('聯絡電話', `${k}ben.phone`, { type: 'tel' })}` : ''}</div><p class="muted small">有第 2 位以上受益人時，請寫在要保書或其他備註。</p></div>` : ''}</article>`; })}</div>
        <div class="list-actions">${s.trip.mode === '單人投保' ? html`<span></span>` : html`<button type="button" class="btn-outline" data-act="add">＋ 新增一位被保險人</button>`}<span class="muted small">已建立 ${s.insured.length} 組欄位</span></div></div>` : ''}
    <div class="applicant-box"><h3>其他備註</h3><label class="field full"><span>其他需要提醒承辦人員的事項</span><textarea data-p="notes" rows="2" maxlength="500" placeholder="其他備註">${s.notes}</textarea></label></div>`,
  4: () => { const t = s.trip, a = s.applicant, o = s.owner, v = s.vehicle, card = (h, rows) => html`<div class="review-card"><h3>${h}</h3><div class="review-grid">${rows.filter((r) => r[1]).map(([k, x]) => html`<div class="review-item"><small>${k}</small><b>${x}</b></div>`)}</div></div>`;
    return html`<div class="review-summary">${s.product === 'travel' ? html`${card('報件摘要', [['商品', '旅遊保險'], ['送件人 Email', s.submitterEmail], ['商品／專案', `${t.productName}／${t.project}`], ['旅遊地區／目的地', `${t.region}／${t.destinations.filter(Boolean).join('、')}`], ['保障期間', `${day(t.startDate)} ${t.startTime} 至 ${day(t.endDate)} ${t.endTime}`], ['班機延誤通知', s.delayNotice && s.flights.map((f) => f.number.toUpperCase()).join('、')]])}
        ${card('要保人資料', [['姓名', a.name], ['證號', a.nationalId], ['出生年月日', day(a.birthDate)], ['手機', a.phone], ['E-mail', a.email], ['地址', `${a.postalCode} ${a.city}${a.district}${a.address}`], ['與被保險人關係', a.relationship], ['電子保單', a.ePolicy]])}
        ${card(`被保險人名冊（${s.insured.length} 位）`, s.insured.map((p, i) => [`被保險人 ${i + 1}`, `${p.name}｜${day(p.birthDate)}｜${p.plan}`]))}`
      : html`${card('報件摘要', [['車輛類型', v.type], ['車種', v.class], ['送件人 Email', s.submitterEmail]])}${card('車主資料', [['身份', o.identity], ['姓名／公司', o.name], ['證號', o.nationalId], ['出生／設立日期', day(toIso(o.birthText))], ['國籍／註冊地', o.nation === '外國' ? o.foreign : '本國']])}${card('投保險種', [['已選擇', s.coverage.join('、')]])}${card('車籍資料', [['車牌', v.plate || '新車未領牌'], ['新／舊車', v.age], ['純電動車', v.electric], ['引擎／車身號碼', v.serial], ['廠牌', v.brand]])}`}</div>
      ${s.product === 'vehicle' ? html`<div class="applicant-box"><h3>行照照片上傳</h3><p class="subdesc">請選擇行車執照照片，最多 6 張。照片會自動縮小並加密儲存。</p><label class="field mt"><span>行照照片（可選擇多張）${editId ? '' : html` <em>*</em>`}</span><input id="ph" type="file" accept="image/*" multiple></label><p class="small muted">${photos.length ? `已選擇 ${photos.length} 張照片：${photos.map((f) => f.name).join('、')}` : editId ? '已上傳的照片會保留，可再補充。' : '尚未選擇照片'}</p></div>` : ''}
      <div class="privacy-note"><b>個人資料保護提醒</b><p>送出後，案件資料會加密儲存，只有公司負責人、經手的公司夥伴和被指派的合作夥伴可以查看。保戶資料會保留在系統，下次報件輸入證號就能自動帶入。送件不代表已承保。</p><button type="button" class="link" data-act="notice">查看個人資料告知書</button></div>
      ${chk('我已向所有當事人提供個人資料告知書並取得同意，且已檢查本次報件內容。', 'consent', 'consent')}`; },
};
const META = () => ({ 1: ['選擇報件險種', '請先選擇本次要辦理的商品類別。'], 2: s.product === 'vehicle' ? ['車主及車籍資料', '請依車主身分證明及行照正確填寫。'] : ['設定投保內容', '設定投保方式、人數及行程。'], 3: s.product === 'vehicle' ? ['選擇投保險種', '強制險與任意險可單選或複選。'] : ['填寫報件資料', '填寫送件人、要保人及被保險人資料。'], 4: ['確認報件內容', '確認資料摘要後送出案件。'] }[step]);

// 示範版用：填入一份虛構資料，方便體驗後面的步驟
export function fillSample(kind) {
  resetDraft(); const d = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10), who = { name: '林示範', nationalId: 'A100000010', nationality: '本國籍', gender: '女', birthDate: '1990-05-20', phone: '0900000000', email: 'demo@example.com' };
  s.product = kind; s.submitterEmail = 'agent@example.com';
  Object.assign(s.trip, { region: '海外', destinations: ['東京', '', ''], startDate: d(14), startTime: '08:50', endDate: d(19), endTime: '20:00' });
  Object.assign(s.applicant, who, { city: '臺中市', district: '西區', postalCode: '403', address: '示範路 1 號', relationship: '本人', occupationType: '一般' });
  s.insured = [{ ...person(), ...who, guardian: '否', plan: '計劃二', sumInsured: '依計劃別', beneficiary: '法定繼承人', relationship: '本人' }]; s.same = true; s.delayNotice = true; s.flights = [{ date: d(14), number: 'BR198' }];
  Object.assign(s.owner, { nationalId: 'A100000010', name: '林示範', birthText: '0790520' }); Object.assign(s.vehicle, { plate: 'ABC-1234', class: '03－自用小客車', electric: '否', serial: 'DEMO123456', brand: '示範牌' }); s.privacy = true; s.coverage = ['強制險', '任意險'];
}
export async function loadEdit(id) {
  if (editId === id && !done) return;
  const { case: c, data: d } = await api(`/cases/${id}`);
  if (!c.mine || !['submitted', 'need_info'].includes(c.status)) throw new Error('這筆案件目前不能修改。');
  resetDraft(); editId = id; editNo = c.case_no; step = 2;
  s = { ...s, ...d, trip: s.trip, owner: s.owner };
  if (d.trip) { const [sd, st] = d.trip.start.split('T'), [ed, et] = d.trip.end.split('T'); s.trip = { ...s.trip, ...d.trip, destinations: [0, 1, 2].map((i) => d.trip.destinations[i] || ''), startDate: sd, startTime: st, endDate: ed, endTime: et }; }
  if (d.insured) s.insured = d.insured.map((p) => ({ ...person(), ...p, amount: p.amount ?? '', ben: p.ben ? { ...ben(), ...p.ben } : ben() }));
  if (d.applicant) s.applicant = { ...d.applicant, city: cityName(d.applicant.city) };
  if (d.owner) { const [y, m, x] = d.owner.birthDate.split('-'); s.owner = { ...d.owner, birthText: y > 1911 ? `${String(y - 1911).padStart(3, '0')}${m}${x}` : d.owner.birthDate }; s.privacy = true; }
}
export function wizard(root, { me, needLogin, upload, isEdit }) {
  if (done || (!isEdit && editId)) resetDraft();
  if (me && !s.submitterEmail) s.submitterEmail = me.email;
  const draw = (top) => {
    if (done) {
      put(root, html`<section class="panel wizard-panel mt center"><div class="done-mark">✓</div><h2>${done.edit ? '已更新並重新送件' : '送件完成'}</h2><p>案件編號 <b class="num">${done.no}</b></p>${done.warn ? html`<p class="notice bad mt">${done.warn}</p>` : ''}<p class="muted">此為送件紀錄，不代表已承保。</p><div class="row mt" id="after"><span class="footer-spacer"></span><a class="btn-primary" href="#/case/${done.id}">查看案件</a><button type="button" class="btn-ghost" id="again">再送一件</button><span class="footer-spacer"></span></div></section>`);
      $('#again').onclick = () => { resetDraft(); if (location.hash.replace('#/', '')) location.hash = '#/'; else wizard(root, { me, needLogin, upload }); };
      return;
    }
    const [t, d] = META(), y = scrollY;
    put(root, html`<div class="progress" aria-label="報件步驟">${['選擇險種', '投保設定', '報件資料', '確認送件'].map((l, i) => html`${i ? html`<i class="${i < step ? 'sailed' : ''}"></i>` : ''}<div class="progress-step ${i + 1 === step ? 'active' : i + 1 < step ? 'done' : ''}" ${i + 1 === step ? html`aria-current="step"` : ''}><span>0${i + 1}</span><b>${l}</b></div>`)}<span class="rider" aria-hidden="true">${RIDE[rideOf(s.product, s.vehicle.type)]}</span></div>
      <section class="panel wizard-panel"><div class="panel-heading"><div><p class="kicker">STEP 0${step}${editId ? `・修改 ${editNo}` : ''}</p><h2>${t}</h2><p>${d}</p></div><span class="required-hint">＊必填欄位</span></div>
      <form id="wizardForm" novalidate><section class="wizard-page active">${pages[step](me)}</section>
      <div class="form-footer">${step > 1 ? html`<button type="button" class="btn-ghost" data-act="back">← 上一步</button>` : ''}<span class="footer-spacer"></span><button class="btn-primary">${step === 4 ? '確認送件' : html`下一步 <span>→</span>`}</button></div><p id="formMessage" class="form-message" role="alert"></p></form></section>`);
    ride(); bind(); if (top) root.scrollIntoView({ block: 'start' }); else scrollTo(0, y);
  };
  // 交通工具從上一站開到目前這一站
  function ride() {
    const el = $('.rider', root), c = $('.progress-step.active span', root); if (!el || !c) return;
    const x = c.offsetLeft + c.offsetWidth / 2; el.style.transition = 'none'; el.style.transform = `translateX(${rideX ?? x}px)`; el.getBoundingClientRect(); el.style.transition = ''; el.style.transform = `translateX(${x}px)`; rideX = x;
  }
  onresize = ride;
  const fail = (m) => { const e = $('#formMessage'); if (e) { e.textContent = m; if (m) toast(m); } };
  const resize = (n) => {
    n = Math.max(2, Math.min(100, Math.round(n) || 2));
    while (s.insured.length > n && empty(s.insured.at(-1))) s.insured.pop();
    const kept = s.insured.length > n;
    while (s.insured.length < n) s.insured.push(person());
    if (kept) fail(`已有 ${s.insured.length} 位填過資料，請到下一步移除不需要的人。`);
  };
  const COPY = ['name', 'nationalId', 'nationality', 'gender', 'birthDate', 'phone', 'email'];
  function copyApplicant() {
    const a = s.applicant, f = s.insured[0], mine = empty(f) || (a.nationalId && f.nationalId === a.nationalId);
    if (!mine && s.trip.mode !== '單人投保') { if (s.insured.length >= 100) return fail('最多 100 位被保險人。'); s.insured.unshift(person()); }
    COPY.forEach((k) => { s.insured[0][k] = a[k]; }); s.insured[0].relationship = '本人'; a.relationship ||= '本人';
  }
  // 輸入證號後，帶入曾經報件的保戶資料。只補空白欄位，不覆蓋已填的內容
  async function autofill(path) {
    const pre = path.replace(/\.?nationalId$/, ''), id = at(path).trim().toUpperCase();
    if (!me || me.role === 'client' || !(/^[A-Z][A-Z0-9]\d{8}$/.test(id) || /^\d{8}$/.test(id))) return;
    let r; try { r = await api('/people/lookup', { method: 'POST', body: { nationalId: id } }); } catch (e) { return toast(e.message); }
    const t = at(pre); if (!r.found || !t || t.nationalId.trim().toUpperCase() !== id || !root.isConnected) return;
    const p = { ...r.person }; if (p.city) p.city = cityName(p.city); let n = 0;
    if (pre === 'owner') { if (p.birthDate) { const [y, m, d] = p.birthDate.split('-'); p.birthText = y > 1911 ? `${String(y - 1911).padStart(3, '0')}${m}${d}` : p.birthDate; } delete p.identity; delete p.nation; }
    else if (!p.nationality && p.nation) p.nationality = p.nation === '外國' ? '外國籍' : '本國籍';
    for (const k of Object.keys(t)) if (k !== 'nationalId' && p[k] && !t[k]) { t[k] = p[k]; n++; }
    if (pre === 'applicant' && s.same) COPY.forEach((k) => { s.insured[0][k] ||= s.applicant[k]; });
    if (!n) return;
    const f = document.activeElement?.dataset?.p; draw(); if (f) $(`[data-p="${f}"]`)?.focus({ preventScroll: true });
    toast(`已帶入${p.name}的 ${n} 項資料，請核對是否仍正確`);
  }
  function check() {
    const bad = $$('#wizardForm [required]').find((e) => !e.disabled && (!e.value.trim() || !e.checkValidity())) || $$('#wizardForm input[type=email]').find((e) => e.value && !e.checkValidity());
    if (bad) { bad.focus(); const c = bad.closest('[data-n]'); return `${c ? `第 ${c.dataset.n} 位被保險人：` : ''}請正確填寫「${bad.closest('.field').querySelector('span').textContent.replace('*', '').trim()}」。`; }
    const t = s.trip;
    if (step === 2 && s.product === 'travel') {
      if (!t.productName.startsWith(t.region)) return '商品名稱與投保地區不一致。';
      if (t.startDate < today()) return '出發日期不能早於今天。';
      if (`${t.endDate}T${t.endTime}` <= `${t.startDate}T${t.startTime}`) return '結束時間必須晚於出發時間。';
      const f = s.delayNotice && s.flights.find((x) => x.date < t.startDate || x.date > t.endDate); if (f) return `航班 ${f.number} 的搭乘日期不在保障期間內。`;
      if (s.delayNotice && s.flights.some((x) => !/^[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/i.test(x.number))) return '航班編號格式不正確，例如 BR198。';
    }
    if (step === 2 && s.product === 'vehicle') { if (!toIso(s.owner.birthText)) return '出生年月日／設立日期請填民國年月日，例如 0850809。'; if (!s.privacy) return '請確認同意個人資料保護法告知事項。'; }
    if (step === 3 && s.product === 'travel') { const ids = s.insured.map((p) => p.nationalId.trim().toUpperCase()), i = ids.findIndex((v, n) => ids.indexOf(v) !== n); if (i >= 0) return `第 ${i + 1} 位與第 ${ids.indexOf(ids[i]) + 1} 位被保險人的證號重複。`; }
    if (step === 3 && s.product === 'vehicle' && !s.coverage.length) return '強制險與任意險至少選擇一種。';
    if (step === 4 && s.product === 'vehicle' && !editId && !photos.length) return '請先上傳至少一張行照照片。';
    if (step === 4 && !s.consent) return '請勾選確認項目。';
    return '';
  }
  async function send() {
    const btn = $('.form-footer .btn-primary'); btn.disabled = true; btn.textContent = '送出中…';
    try {
      const body = { ...s, owner: { ...s.owner, birthDate: toIso(s.owner.birthText) }, flights: s.delayNotice ? s.flights : [] };
      const r = await api(editId ? `/cases/${editId}` : '/cases', { method: editId ? 'PUT' : 'POST', body });
      let warn = '';
      if (photos.length) try { await upload(r.id, photos); } catch (e) { warn = `案件已送出，但照片沒有全部上傳（${e.message}）請到案件頁補傳。`; }
      const out = { id: r.id, no: r.caseNo, edit: !!editId, warn }; resetDraft(); done = out; draw(true);
    } catch (e) {
      btn.disabled = false; btn.textContent = '確認送件';
      if (e.status === 401) { pending = true; needLogin(); } else fail(e.message);
    }
  }
  function bind() {
    const f = $('#wizardForm');
    f.oninput = (e) => {
      const el = e.target, p = el.dataset.p; if (!p || el.type === 'radio') return;
      set(p, el.type === 'checkbox' ? el.checked : el.value);
      const k = p.split('.');
      if (k[0] === 'applicant' && s.same && COPY.includes(k[1])) { s.insured[0][k[1]] = el.value; const x = $(`[data-p="insured.0.${k[1]}"]`); if (x) x.value = el.value; }
    };
    f.onchange = async (e) => {
      const el = e.target, p = el.dataset.p;
      if (/nationalId$/.test(p || '')) autofill(p);
      if (el.dataset.bulk) { bulk[el.dataset.bulk] = el.value; return; }
      const redo = () => { draw(); $(`[data-p="${p}"]`)?.focus({ preventScroll: true }); };
      if (p === 'applicant.city') { s.applicant.district = s.applicant.postalCode = ''; return redo(); }
      if (p === 'applicant.district') { s.applicant.postalCode = districts(s.applicant.city).find((x) => x[0] === el.value)?.[1] || ''; return redo(); }
      if (/^insured\.\d+\.(sumInsured|beneficiary|nationality|ben\.contact)$/.test(p || '')) return redo();
      if (el.type === 'radio') { set(p, el.value); if (p === 'vehicle.type') s.vehicle.class = ''; return draw(); }
      if (el.dataset.cov) s.coverage = $$('[data-cov]').filter((x) => x.checked).map((x) => x.dataset.cov);
      if (p === 'trip.region' && el.value) { s.trip.productName = `${el.value}旅行綜合保險`; draw(); }
      if (p === 'trip.mode') {
        if (el.value === '單人投保') { if (s.insured.slice(1).some((x) => !empty(x))) { s.trip.mode = '多人團體投保'; draw(); return fail('名冊已有多人資料，請先移除後再改為單人投保。'); } s.insured.length = 1; } else resize(2);
        draw();
      }
      if (el.id === 'count') { resize(el.value); const m = $('#formMessage').textContent; draw(); if (m) fail(m); }
      if (p === 'delayNotice') { if (el.checked && !s.flights.length) s.flights.push({ date: s.trip.startDate, number: '' }); draw(); }
      if (p === 'same') { if (el.checked) copyApplicant(); draw(); }
      if (el.id === 'ph') { photos = [...el.files].slice(0, 6); draw(); }
      if (el.id === 'xl' && el.files[0]) importRoster(el.files[0]);
    };
    f.onsubmit = (e) => { e.preventDefault(); const m = check(); if (m) return fail(m); if (step < 4) { step++; return draw(true); } if (!me) { pending = true; return needLogin(); } send(); };
    f.onclick = (e) => {
      const b = e.target.closest('button[type=button]'); if (!b) return;
      if (b.dataset.product) { s.product = b.dataset.product; return draw(); }
      const a = b.dataset.act, i = +b.dataset.i;
      if (a === 'notice') return noticeDialog();
      if (a === 'template') return savePublic([], '旅平險團體名冊_公版.xls').catch((x) => fail(x.message));
      if (a === 'bulk') { let n = 0; for (const p of s.insured) for (const k of ['plan', 'guardian', 'sumInsured']) if (bulk[k] && !p[k]) { p[k] = bulk[k]; n++; } draw(); return toast(n ? `已填入 ${n} 個欄位` : '沒有需要填的空白欄位'); }
      if (a === 'back') { step--; return draw(true); }
      if (a === 'addFlight' && s.flights.length < 10) s.flights.push({ date: s.trip.startDate, number: '' });
      if (a === 'delFlight') s.flights.splice(i, 1);
      if (a === 'add') { if (s.insured.length >= 100) return fail('最多 100 位被保險人。'); s.insured.push(person()); }
      if (a === 'del') { s.insured.splice(i, 1); if (i === 0) s.same = false; if (s.insured.length === 1) s.trip.mode = '單人投保'; }
      draw();
    };
  }
  async function readRows(file) {
    if (/\.xls$/i.test(file.name)) return readXls(file);
    if (!/\.csv$/i.test(file.name)) { const r = await window.readXlsxFile(file); return r[0]?.data || r; }
    const buf = await file.arrayBuffer(); let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('big5').decode(buf); }
    const rows = [[]]; let c = '', q = false; t = t.replace(/^\ufeff/, '');
    for (let i = 0; i < t.length; i++) { const x = t[i]; if (q) { if (x === '"' && t[i + 1] === '"') { c += x; i++; } else if (x === '"') q = false; else c += x; } else if (x === '"') q = true; else if (x === ',') { rows.at(-1).push(c); c = ''; } else if (x === '\n') { rows.at(-1).push(c.replace(/\r$/, '')); c = ''; rows.push([]); } else c += x; }
    rows.at(-1).push(c.replace(/\r$/, '')); return rows;
  }
  async function importRoster(file) {
    try {
      const rows = await readRows(file), map = { 姓名: 'name', 被保險人姓名: 'name', 身分證字號: 'nationalId', 證號: 'nationalId', 身分證: 'nationalId', 出生日期: 'birthDate', 出生年月日: 'birthDate', 性別: 'gender', 國籍: 'nationality', 受監護宣告: 'guardian', 投保計劃別: 'plan', 身故及失能保險金額: 'sumInsured', 護照號碼: 'passport', 英文姓名: 'englishName', 聯絡電話: 'phone', 電話: 'phone', 手機: 'phone', 身故受益人: 'beneficiary', Email: 'email', 與要保人關係: 'relationship', 關係: 'relationship' };
      const pub = isPublic(rows) ? fromPublic(rows) : null;
      const head = pub ? [] : (rows[0] || []).map((h) => map[String(h ?? '').replace(/[*＊\s]/g, '')]);
      if (!pub && (!head.includes('name') || !head.includes('nationalId'))) throw new Error('找不到「姓名」和「身分證字號」欄位，請使用團體公版名冊。');
      const val = (v, k) => { if (v == null) return ''; if (v instanceof Date) return v.toISOString().slice(0, 10); const x = String(v).trim(); return k === 'birthDate' ? toIso(x) : k === 'phone' && /^9\d{8}$/.test(x) ? `0${x}` : x; };
      const list = s.insured.filter((p) => !empty(p)), had = new Set(list.map((p) => p.nationalId.toUpperCase()).filter(Boolean)); let add = 0, dup = 0, over = 0;
      for (const r of pub || rows.slice(1)) {
        const p = pub ? { ...person(), ...r, ben: r.ben || ben() } : person(); head.forEach((k, i) => { const v = k && val(r[i], k); if (v) p[k] = v; });
        if (empty(p)) continue; const id = p.nationalId.toUpperCase();
        if (id && had.has(id)) { dup++; continue; } if (list.length >= 100) { over++; continue; }
        had.add(id); list.push(p); add++;
      }
      if (!add && !dup) throw new Error('這份檔案沒有名冊資料。');
      s.insured = list.length ? list : [person()]; if (list.length > 1) s.trip.mode = '多人團體投保'; draw();
      toast(`加入 ${add} 位${dup ? `，略過 ${dup} 位重複` : ''}${over ? `，${over} 位超過 100 人上限` : ''}，請逐筆檢查`);
    } catch (e) { fail(`無法匯入：${e.message}`); const x = $('#xl'); if (x) x.value = ''; }
  }
  sender = send;
  draw();
}
