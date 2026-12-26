import { html, $, $$, put, api, dt, today, toast } from './lib.js';

const AIRPORT = { TPE: '桃園', TSA: '松山', KHH: '高雄', RMQ: '台中', TNN: '台南' };
export const CITY = { NRT: '東京成田', HND: '東京羽田', KIX: '大阪', FUK: '福岡', CTS: '札幌', OKA: '沖繩', NGO: '名古屋', ICN: '首爾仁川', GMP: '首爾金浦', PUS: '釜山', HKG: '香港', MFM: '澳門', BKK: '曼谷', DMK: '曼谷廊曼', CNX: '清邁', SIN: '新加坡', KUL: '吉隆坡', SGN: '胡志明市', HAN: '河內', DAD: '峴港', MNL: '馬尼拉', DPS: '峇里島', PVG: '上海浦東', PEK: '北京', LAX: '洛杉磯', SFO: '舊金山', SEA: '西雅圖', JFK: '紐約', YVR: '溫哥華', LHR: '倫敦', CDG: '巴黎', FRA: '法蘭克福', VIE: '維也納', IST: '伊斯坦堡', DXB: '杜拜', SYD: '雪梨', MZG: '澎湖', KNH: '金門', TTT: '台東', HUN: '花蓮', TSA: '台北松山', KHH: '高雄', TPE: '台北桃園' };
const FARE_TO = ['NRT', 'KIX', 'FUK', 'CTS', 'OKA', 'ICN', 'PUS', 'HKG', 'BKK', 'CNX', 'SIN', 'KUL', 'SGN', 'DAD', 'MNL', 'DPS', 'LAX', 'SFO', 'LHR', 'CDG', 'SYD'];
let timer;

// 指令只含行程條件，不含任何保戶資料
export function findPrompt(v) {
  const miles = v.kind === 'miles', flex = +v.flex ? `，可前後彈性 ${v.flex} 天` : '，日期固定';
  return [`請用瀏覽器幫我找${miles ? '可以用哩程兌換的機票' : '機票'}。`, '', `出發：${CITY[v.from]}（${v.from}）`, `目的地：${CITY[v.to]}（${v.to}）`, `去程：${v.go}${flex}`, v.back ? `回程：${v.back}${flex}` : '單程', `艙等：${v.cabin}`, `人數：${v.pax} 人，需要同一班機`, miles && v.programs.trim() ? `我持有的哩程：${v.programs.trim()}` : '', '',
    miles ? '請到各航空公司官網的哩程兌換頁逐一查詢，也查同聯盟的夥伴航空。直飛優先，沒有空位再找轉機一次的組合。' : '請比較 Google Flights 和各航空公司官網，直飛優先，也列出較便宜的轉機一次選項。',
    `最後用表格列出最好的 5 個選項：日期、航班編號、起降時間、轉機、${miles ? '所需哩程、稅金與附加費、要用哪個計畫兌換' : '含稅總價（台幣）、行李額度'}、查到的網址與查詢時間。`, '只列出實際查到的結果，查不到就直接告訴我，不要估算。', '不要登入、訂票或付款，也不要輸入我的個人資料。'].filter((x, i, a) => x || a[i - 1]).join('\n');
}

export async function travelPage(page) {
  clearInterval(timer);
  const m0 = today().slice(0, 7);
  const months = Array.from({ length: 8 }, (_, i) => { const d = new Date(Date.UTC(+m0.slice(0, 4), +m0.slice(5) - 1 + i, 1)); return d.toISOString().slice(0, 7); });
  put(page, html`<section class="panel board"><div class="row between"><h2>即時航班</h2><span>台北時間　<b class="num" id="clock"></b></span></div>
    <form class="row between mt" id="ff"><div class="row"><label class="field"><select name="airport" aria-label="機場" id="fa">${Object.entries(AIRPORT).map(([k, v]) => html`<option value="${k}">${v}機場 ${k}</option>`)}</select></label><label class="field"><select name="dir" aria-label="方向" id="fd"><option value="departure">出發</option><option value="arrival">抵達</option></select></label></div><label class="field"><input type="search" id="fq" aria-label="搜尋航班" placeholder="航班編號或城市"></label></form><div id="fl" class="mt"></div></section>
    <section class="panel"><h2>近期票價參考</h2><p class="muted">來自旅客近 48 小時搜尋到的單程票價，不是即時報價，實際價格以訂票網站為準。</p>
      <form id="pf"><div class="field-grid"><label class="field"><span>出發</span><select name="from"><option value="TPE">台北桃園</option><option value="KHH">高雄</option><option value="RMQ">台中</option></select></label><label class="field"><span>目的地</span><select name="to">${FARE_TO.map((k) => html`<option value="${k}">${CITY[k]} ${k}</option>`)}</select></label><label class="field"><span>月份</span><select name="month">${months.map((m, i) => html`<option ${i === 1 ? html`selected` : ''}>${m}</option>`)}</select></label></div><button class="btn-primary mt">查詢票價</button></form><div id="pl"></div></section>
    <section class="panel"><h2>AI 找機票</h2><p class="muted">填好條件後會產生一段指令，貼給能操作瀏覽器的 AI 助理，它就會到訂票網站和航空公司官網幫你比價，或查哩程票空位。</p>
      <form id="ai"><div class="field-grid"><label class="field"><span>找哪一種</span><select name="kind"><option value="cash">現金票</option><option value="miles">哩程票</option></select></label><label class="field"><span>艙等</span><select name="cabin">${['經濟艙', '豪華經濟艙', '商務艙', '頭等艙'].map((x) => html`<option>${x}</option>`)}</select></label>
        <label class="field"><span>出發</span><select name="from">${['TPE', 'TSA', 'RMQ', 'KHH'].map((k) => html`<option value="${k}">${CITY[k]} ${k}</option>`)}</select></label><label class="field"><span>目的地</span><select name="to">${FARE_TO.map((k) => html`<option value="${k}">${CITY[k]} ${k}</option>`)}</select></label>
        <label class="field"><span>去程日期</span><input type="date" name="go" min="${today()}"></label><label class="field"><span>回程日期（單程可留空）</span><input type="date" name="back" min="${today()}"></label>
        <label class="field"><span>人數</span><input type="number" name="pax" min="1" max="9" value="1" inputmode="numeric"></label><label class="field"><span>日期彈性</span><select name="flex"><option value="0">固定日期</option><option value="3">前後 3 天</option><option value="7">前後 7 天</option></select></label>
        <label class="field full" id="milesBox" hidden><span>持有的哩程計畫（可留空）</span><input name="programs" maxlength="80" placeholder="例如：長榮無限萬哩遊、亞洲萬里通"></label></div><p class="form-message error" role="alert"></p><button class="btn-primary mt">產生指令</button></form><div id="aiOut"></div></section>`);
  const ai = $('#ai'); ai.kind.onchange = () => { $('#milesBox').hidden = ai.kind.value !== 'miles'; };
  ai.onsubmit = (e) => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(ai)), bad = !v.go ? '請選擇去程日期。' : v.back && v.back < v.go ? '回程日期不能早於去程。' : !(+v.pax >= 1 && +v.pax <= 9) ? '人數請填 1 到 9。' : '';
    $('.error', ai).textContent = bad; if (bad) return;
    const text = findPrompt(v), g = `https://www.google.com/travel/flights?hl=zh-TW&curr=TWD&q=${encodeURIComponent(`Flights from ${v.from} to ${v.to} on ${v.go}${v.back ? ` through ${v.back}` : ' one way'}`)}`;
    put($('#aiOut'), html`<label class="field mt"><span>給 AI 助理的指令</span><textarea id="aiText" rows="11" readonly>${text}</textarea></label><div class="row mt"><button type="button" class="btn-primary" id="aiCopy">複製指令</button><a class="btn-outline" href="${g}" target="_blank" rel="noopener noreferrer">在 Google Flights 查看</a></div><p class="muted small mt">票價與空位以航空公司官網為準。請自行確認後再訂票，不要把信用卡、密碼或證件號碼交給 AI。</p>`);
    $('#aiCopy').onclick = async () => { try { await navigator.clipboard.writeText(text); toast('已複製指令'); } catch { $('#aiText').select(); toast('請按 Ctrl+C 複製'); } };
  };
  const tick = () => { const c = $('#clock'); if (!c) return clearInterval(timer); c.textContent = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date()); };
  tick(); timer = setInterval(tick, 1000);

  let data, turn = 0;
  const draw = () => {
    const q = $('#fq').value.trim().toUpperCase(), dep = $('#fd').value === 'departure';
    const rows = data.items.filter((f) => !q || [f.no, ...(f.share || [])].some((x) => x.includes(q.replace(/\s/g, ''))) || (f.city || '').toUpperCase().includes(q) || (f.airline || '').includes(q) || (f.place || '').includes(q) || (CITY[f.place] || '').includes(q));
    put($('#fl'), rows.length ? html`<div class="table"><table class="cards"><thead><tr><th>表定</th><th>航班</th><th>${dep ? '目的地' : '出發地'}</th><th>最新時間</th><th>航廈／登機門</th><th>狀態</th></tr></thead><tbody>${rows.slice(0, 60).map((f) => {
      const real = f.act || f.est, late = real && Date.parse(real) - Date.parse(f.plan) >= 15 * 60e3, bad = late || /取消|延|更改|CANCEL|DELAY/i.test(f.remark);
      return html`<tr class="${f.act ? 'gone' : ''}"><td class="num nw"><span class="tm">${f.plan.slice(11)}</span> <span class="small">${f.plan.slice(5, 10).replace('-', '/')}</span></td><td><b class="num nw">${f.no}</b>${f.airline ? html` <span class="small">${f.airline}</span>` : ''}${f.share?.length ? html`<br><span class="small num gone">共掛 ${f.share.join('、')}</span>` : ''}</td><td>${f.city || CITY[f.place] || f.place} <span class="small num gone">${f.place}</span></td><td class="num nw ${late ? 'late' : ''}" data-l="最新">${real ? real.slice(11) : '—'}</td><td class="num" data-l="航廈／登機門">${f.terminal || '—'}／${f.gate || '—'}</td><td class="${bad ? 'late' : ''}">${f.remark || (f.act ? (dep ? '已起飛' : '已抵達') : '—')}</td></tr>`; })}</tbody></table></div>
      <p class="small src">資料來源：${data.source}・更新於 ${dt(data.fetchedAt)}${data.stale ? '（來源暫時中斷，顯示較早的資料）' : ''}${rows.length > 60 ? `・顯示前 60 筆，共 ${rows.length} 筆，可用搜尋縮小範圍` : ''}</p>` : html`<p class="empty">沒有符合的航班。</p>`);
  };
  const load = async () => {
    const t = ++turn;
    put($('#fl'), html`<p class="empty">讀取航班中…</p>`);
    try {
      const d = await api(`/flights?airport=${$('#fa').value}&dir=${$('#fd').value}`);
      if (t !== turn || !$('#fl')) return;
      if (!d.configured) return put($('#fl'), html`<p class="empty">桃園以外的機場需要 TDX 金鑰。公司負責人在 Cloudflare 設定後，這裡會顯示即時航班。</p>`);
      data = d; draw();
    } catch (e) { if (t === turn && $('#fl')) put($('#fl'), html`<p class="empty">${e.message}</p>`); }
  };
  $('#ff').onsubmit = (e) => e.preventDefault();
  $('#fa').onchange = load; $('#fd').onchange = load; $('#fq').oninput = () => { if (data) draw(); };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault(); const b = $('button', e.target), out = $('#pl'); b.disabled = true;
    try {
      const d = await api(`/fares?${new URLSearchParams(new FormData(e.target))}`);
      put(out, !d.configured ? html`<p class="empty">尚未連接票價資料。公司負責人在 Cloudflare 設定 Travelpayouts 金鑰後即可查詢。</p>` : !d.items.length ? html`<p class="empty">這個月份近期沒有人搜尋，暫時沒有票價可參考。</p>`
        : html`<div class="table mt"><table class="cards"><thead><tr><th>單程票價</th><th>出發</th><th>航班</th><th>轉機</th></tr></thead><tbody>${d.items.map((f) => html`<tr class="fare"><td class="num nw"><b>${d.currency} ${Number(f.price).toLocaleString('zh-TW')}</b></td><td class="num nw">${String(f.at || '').slice(0, 16).replaceAll('-', '/').replace('T', ' ')}</td><td class="num">${f.no}</td><td>${f.transfers ? `${f.transfers} 次` : '直飛'}</td></tr>`)}</tbody></table></div><p class="small muted mt">資料來源：Travelpayouts／Aviasales・更新於 ${dt(d.fetchedAt)}</p>`);
    } catch (x) { put(out, html`<p class="form-message">${x.message}</p>`); } finally { b.disabled = false; }
  };
  load();
}
