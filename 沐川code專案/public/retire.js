// 退休金試算。沿用學長「退休金試算中心」的欄位與公式，全部在瀏覽器計算，不會儲存或傳送。
// 參數有調整時，只改 PARAM。
import { html, $, $$, put, today } from './lib.js';
export const PARAM = { year: 115, nationalBase: 21103, nationalAddon: 5000 }; // 國保月投保金額、A 式加計金額（115 年 7 月起）
export const statutory = (birth) => (birth <= 46 ? 60 : birth >= 51 ? 65 : 60 + (birth - 46)); // 民國出生年次
const DEF = { birthYear: 75, claimAge: 65, statutoryAge: 65, laborSalary: 45800, laborYears: 15, laborFutureYears: 25, balance: 500000, contribSalary: 45800, employerRate: 6, selfRate: 0, contribYears: 25, nationalYears: 5, aExcluded: false, nationalBase: PARAM.nationalBase, nationalAddon: PARAM.nationalAddon, g0: 1, g1: 3, g2: 5, y0: 2, y1: 5, y2: 8 };
const rate = (a) => (1 + a) ** (1 / 12) - 1;
const fv = (pv, pmt, a, y) => { const n = Math.round(y * 12), r = rate(a); return !n ? pv : !r ? pv + pmt * n : pv * (1 + r) ** n + pmt * ((1 + r) ** n - 1) / r; };
export function retire(v) {
  const years = v.laborYears + v.laborFutureYears, std = v.statutoryAge || 65, adjust = Math.max(-5, Math.min(5, v.claimAge - std));
  const raw = Math.max(v.laborSalary * years * 0.00775 + 3000, v.laborSalary * years * 0.0155);
  const direct = years >= 15 && v.claimAge >= Math.max(60, std - 5), combined = years < 15 && years + v.nationalYears >= 15 && v.claimAge >= 65;
  const labor = direct || combined ? Math.max(0, raw * (1 + adjust * 0.04)) : 0;
  const a = v.nationalBase * v.nationalYears * 0.0065 + v.nationalAddon, b = v.nationalBase * v.nationalYears * 0.013;
  // 領取勞保老年年金的人，國保只能用 B 式
  const onlyB = v.aExcluded || labor > 0, national = v.nationalYears > 0 ? (onlyB ? b : Math.max(a, b)) : 0;
  const pmt = v.contribSalary * (v.employerRate + v.selfRate) / 100;
  // 帳戶用退休前的累積報酬率估算；退休後每月領取＝帳戶金額 × 年化報酬率 ÷ 12，本金不動用
  const cases = ['保守', '一般', '樂觀'].map((name, i) => { const amount = fv(v.balance, pmt, v[`g${i}`] / 100, v.contribYears), monthly = amount * v[`y${i}`] / 100 / 12; return { name, grow: v[`g${i}`], pay: v[`y${i}`], amount, monthly, total: labor + national + monthly }; });
  return { years, adjust, eligible: direct || combined, labor, a, b, onlyB, national, cases };
}

const nt = (n) => `NT$ ${Math.round(n).toLocaleString('zh-TW')}`;
let v = { ...DEF }, adv = false; // 離開頁面再回來，輸入的內容還在；重新整理就清空
export function retirePage(page) {
  const f = (label, k, min, max, step = 1, note) => html`<label class="field"><span>${label}</span><input type="number" inputmode="decimal" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v[k]}">${note ? html`<small class="muted">${note}</small>` : ''}</label>`;
  const M = 1e8;
  put(page, html`<div class="content retire"><div class="cols"><div>
    <section class="panel"><div class="row between"><h2>基本資料</h2><button type="button" class="btn-outline btn-sm no-print" id="adv" aria-expanded="${adv}">${adv ? '收起進階參數' : '進階參數'}</button></div><div class="field-grid">${f('出生年次（民國）', 'birthYear', 1, 130)}${f('預計勞保請領年齡', 'claimAge', 50, 75)}${f('法定請領年齡', 'statutoryAge', 60, 65, 1, '依出生年次自動帶入')}</div><p class="muted small" id="ageNote"></p></section>
    <section class="panel"><h2>勞保老年年金</h2><div class="field-grid">${f('最高 60 個月平均月投保薪資（元）', 'laborSalary', 0, M, 100)}${f('目前勞保年資（年）', 'laborYears', 0, 80, 0.1)}${f('未來預計增加年資（年）', 'laborFutureYears', 0, 60, 0.1)}</div></section>
    <section class="panel"><h2>勞退新制個人專戶</h2><div class="field-grid">${f('目前專戶餘額（元）', 'balance', 0, M, 1000)}${f('每月提繳工資（元）', 'contribSalary', 0, M, 100)}${f('雇主提繳（%）', 'employerRate', 0, 100, 0.1, '依法至少 6%')}${f('個人自提（%）', 'selfRate', 0, 6, 0.1, '最高 6%')}${f('預計再提繳年數', 'contribYears', 0, 60, 0.1)}</div></section>
    <section class="panel"><h2>國民年金</h2><div class="field-grid">${f('可計入的國保年資（年）', 'nationalYears', 0, 40, 0.1)}</div><label class="checkline mt"><input type="checkbox" data-k="aExcluded" ${v.aExcluded ? html`checked` : ''}><span>有其他不能用 A 式計算的情形，例如欠繳保費或領取社會福利津貼</span></label></section>
    <section class="panel" id="advBox" ${adv ? '' : html`hidden`}><h2>進階參數</h2><div class="field-grid">${f('國保月投保金額（元）', 'nationalBase', 0, M)}${f('國保 A 式加計金額（元）', 'nationalAddon', 0, M)}</div><h3>退休後領取的年化報酬率（%）</h3><div class="field-grid three">${f('保守', 'y0', 0, 20, 0.1)}${f('一般', 'y1', 0, 20, 0.1)}${f('樂觀', 'y2', 0, 20, 0.1)}</div><h3>退休前累積的年報酬率（%）</h3><div class="field-grid three">${f('保守', 'g0', 0, 20, 0.1)}${f('一般', 'g1', 0, 20, 0.1)}${f('樂觀', 'g2', 0, 20, 0.1)}</div><p class="muted small">國保參數為民國 ${PARAM.year} 年公告值，政府調整時請更新。</p></section></div>
    <div><section class="panel" id="out" aria-live="polite"></section></div></div>
    <div class="row no-print"><button type="button" class="btn-primary" id="print">列印或存成 PDF</button><button type="button" class="btn-outline" id="reset">恢復預設值</button></div>
    <p class="muted small mt">這是初步估算，不是核定結果，也不會查詢個人紀錄。年資、投保薪資與請領資格以勞保局資料為準，投資報酬為假設，不保證收益。這裡輸入的數字不會儲存或傳送。</p></div>`);
  const draw = () => {
    const r = retire(v), top = Math.max(...r.cases.map((c) => c.amount), 1);
    $('#ageNote').textContent = r.adjust ? `比法定年齡${r.adjust > 0 ? '延後' : '提前'} ${Math.abs(r.adjust)} 年，勞保年金${r.adjust > 0 ? '增給' : '減給'} ${Math.round(Math.abs(r.adjust) * 4)}%。` : '在法定年齡請領，勞保年金不增減。';
    put($('#out'), html`<h2>退休現金流</h2><p class="muted small">勞保、國保月退，加上勞退帳戶每月的收益</p><p class="big num">${nt(r.cases[1].total)}<small>每月，一般情境</small></p>
      <div class="flow3">${r.cases.map((c) => html`<div><span>${c.name}</span><b class="num">${nt(c.total)}</b></div>`)}</div>
      <dl class="dl"><div><dt>勞保老年年金</dt><dd class="num">${nt(r.labor)}／月</dd></div><div><dt>國民年金${r.national ? (r.onlyB || r.b > r.a ? '（B 式）' : '（A 式）') : ''}</dt><dd class="num">${nt(r.national)}／月</dd></div></dl>
      ${r.eligible ? '' : html`<p class="notice">以目前年資 ${r.years.toFixed(1)} 年和請領年齡，還不符合勞保年金條件。</p>`}${r.labor && v.nationalYears && !v.aExcluded ? html`<p class="muted small">領取勞保老年年金時，國民年金只能用 B 式計算。</p>` : ''}
      <h3>勞退帳戶三種情境</h3>${r.cases.map((c) => html`<div class="scene"><div class="row between"><b>${c.name}</b><b class="num">${nt(c.amount)}</b></div><div class="meter"><i data-w="${c.amount / top * 100}"></i></div><p class="num">每月領 <b>${nt(c.monthly)}</b><span class="muted small">　帳戶 × ${c.pay}% ÷ 12</span></p></div>`)}
      <p class="muted small mt">勞退每月領取的是投資收益，本金不動用。這是把帳戶一次領出、自行投資的假設，和勞保局核定的月退休金不同，報酬也可能是負的。</p>`);
    $$('#out [data-w]').forEach((i) => { i.style.width = `${i.dataset.w}%`; });
  };
  $$('[data-k]', page).forEach((i) => {
    i.oninput = () => {
      const k = i.dataset.k; if (i.type === 'checkbox') v[k] = i.checked; else v[k] = Math.min(+i.max, Math.max(0, Number(i.value) || 0));
      if (k === 'birthYear') { v.statutoryAge = statutory(v.birthYear); $('[data-k=statutoryAge]', page).value = v.statutoryAge; }
      draw();
    };
    i.onchange = () => { if (i.type !== 'checkbox') { v[i.dataset.k] = Math.max(+i.min, v[i.dataset.k]); i.value = v[i.dataset.k]; draw(); } };
  });
  $('#adv').onclick = (e) => { adv = !adv; $('#advBox').hidden = !adv; e.target.textContent = adv ? '收起進階參數' : '進階參數'; e.target.setAttribute('aria-expanded', adv); };
  $('#print').onclick = () => print(); $('#reset').onclick = () => { v = { ...DEF }; retirePage(page); };
  draw();
}
