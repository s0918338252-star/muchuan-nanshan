// 真實旅遊資料：
//  桃園機場即時航班：機場公司官方開放資料，不需要金鑰
//  其他機場即時航班：TDX（交通部），需要金鑰
//  票價參考：Travelpayouts，需要金鑰
// 沒有設定金鑰時直接說明，絕不用假資料代替。
const AIRPORTS = ['TPE', 'TSA', 'KHH', 'RMQ', 'TNN', 'HUN', 'TTT', 'MZG', 'KNH'];

async function cached(c, key, seconds, load) {
  const t = new Date().toISOString();
  const row = await c.db.prepare('SELECT * FROM mc_cache WHERE key = ?').bind(key).first();
  if (row && row.expires_at > t) return { ...JSON.parse(row.value), fetchedAt: row.fetched_at };
  try {
    const value = await load();
    await c.db.prepare('INSERT OR REPLACE INTO mc_cache (key, value, fetched_at, expires_at) VALUES (?,?,?,?)')
      .bind(key, JSON.stringify(value), t, new Date(Date.now() + seconds * 1000).toISOString()).run();
    return { ...value, fetchedAt: t };
  } catch (e) {
    console.error(key, e.message);
    // 來源暫時失敗時給舊資料，並標明時間；超過 6 小時就不給
    if (row && Date.now() - Date.parse(row.fetched_at) < 6 * 3600e3) return { ...JSON.parse(row.value), fetchedAt: row.fetched_at, stale: true };
    throw e;
  }
}
async function get(url, init) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function tdxToken(c, base) {
  const r = await cached(c, 'tdx:token', 20 * 3600, async () => {
    const j = await get(`${base}/auth/realms/TDXConnect/protocol/openid-connect/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: c.env.TDX_CLIENT_ID, client_secret: c.env.TDX_CLIENT_SECRET }),
    });
    if (!j.access_token) throw new Error('no token');
    return { token: j.access_token };
  });
  return r.token;
}
const taipei = (ms) => new Date(Date.now() + 8 * 3600e3 + ms).toISOString().slice(0, 16);

// 官方檔約 570 KB、Big5、逗號分隔。先用位元組篩出需要的列再解碼，節省 Workers 的 CPU。
// Big5 的第二個位元組不會是逗號或換行，所以可以安全地逐位元組切割。
export function parseTaoyuan(buf, from, to) {
  const b = new Uint8Array(buf), keep = [];
  const lo = from.replace(/-/g, '/').replace('T', ','), hi = to.replace(/-/g, '/').replace('T', ',');
  let start = 0, size = 0;
  while (start < b.length) {
    let end = b.indexOf(10, start); if (end < 0) end = b.length;
    const kind = b[start + 2];
    if (kind === 65 || kind === 68) {
      let i = start, commas = 0;
      while (i < end && commas < 6) if (b[i++] === 44) commas++;
      const when = String.fromCharCode(...b.subarray(i, i + 16));
      if (when >= lo && when <= hi) { keep.push(b.subarray(start, end + 1)); size += end + 1 - start; }
    }
    start = end + 1;
  }
  const joined = new Uint8Array(size); let o = 0;
  for (const k of keep) { joined.set(k, o); o += k.length; }
  const out = { Departure: [], Arrival: [] }, seen = new Map(), later = [];
  const stamp = (d, t) => (d ? `${d.replace(/\//g, '-')}T${t.slice(0, 5)}` : null);
  for (const line of new TextDecoder('big5').decode(joined).split('\n')) {
    const f = line.split(',').map((x) => x.trim()); if (f.length < 14) continue;
    const dir = f[1] === 'D' ? 'Departure' : 'Arrival', no = f[2] + f[4], state = f[13].replace(/[A-Z][A-Z \-]*$/, '').trim();
    const r = { no, airline: f[3], place: f[10], city: f[12] || f[11], plan: stamp(f[6], f[7]), est: stamp(f[8], f[9]), act: null, remark: state, terminal: f[0], gate: f[5], counter: f[19] || '', share: [] };
    if (/DEPARTED|ARRIVED/.test(f[13])) r.act = r.est;
    const key = `${dir}|${r.plan}|${r.place}|${r.gate}`;
    if (f[14] === '') later.push([key, dir, r]); else { out[dir].push(r); seen.set(`${key}|${out[dir].length}`, r); if (!seen.has(key)) seen.set(key, r); else seen.set(key, null); }
  }
  // 沒有機型的列是共掛班號。只有能明確對應到一班飛機時才合併，否則獨立列出
  for (const [key, dir, r] of later) { const main = seen.get(key); if (main) main.share.push(r.no); else out[dir].push(r); }
  for (const d of ['Departure', 'Arrival']) out[d].sort((x, y) => x.plan.localeCompare(y.plan));
  return out;
}
async function taoyuan(c, dir) {
  const key = `tpe:${dir}`, t = new Date().toISOString();
  const row = await c.db.prepare('SELECT * FROM mc_cache WHERE key = ?').bind(key).first();
  const wrap = (r, stale) => `{"configured":true,"source":"桃園國際機場","fetchedAt":"${r.fetched_at}","stale":${stale},"items":${r.value}}`;
  if (row && row.expires_at > t) return wrap(row, false);
  try {
    const r = await fetch(c.env.TPE_URL || 'https://www.taoyuan-airport.com/uploads/flightx/a_flight_v4.txt', { headers: { 'User-Agent': 'muchuan-portal/1.0' }, signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const all = parseTaoyuan(await r.arrayBuffer(), taipei(-2 * 3600e3), taipei(24 * 3600e3));
    if (!all.Departure.length && !all.Arrival.length) throw new Error('no rows');
    const put = c.db.prepare('INSERT OR REPLACE INTO mc_cache (key, value, fetched_at, expires_at) VALUES (?,?,?,?)'), exp = new Date(Date.now() + 180e3).toISOString();
    await c.db.batch(['Departure', 'Arrival'].map((d) => put.bind(`tpe:${d}`, JSON.stringify(all[d]), t, exp)));
    return wrap({ value: JSON.stringify(all[dir]), fetched_at: t }, false);
  } catch (e) {
    console.error('taoyuan', e.message);
    if (row && Date.now() - Date.parse(row.fetched_at) < 6 * 3600e3) return wrap(row, true);
    return null;
  }
}
export async function flights(c, Err) {
  const airport = c.url.searchParams.get('airport') || 'TPE';
  const dir = c.url.searchParams.get('dir') === 'arrival' ? 'Arrival' : 'Departure';
  if (!AIRPORTS.includes(airport)) throw new Err(400, '不支援這個機場。');
  const tdx = c.env.TDX_CLIENT_ID && c.env.TDX_CLIENT_SECRET;
  if (airport === 'TPE') {
    const text = await taoyuan(c, dir);
    if (text) return text;
    if (!tdx) throw new Err(502, '桃園機場的航班資料暫時無法連線，請稍後再試。');
  }
  if (!tdx) return { configured: false };
  const base = c.env.TDX_BASE || 'https://tdx.transportdata.tw';
  try {
    const out = await cached(c, `fids:${airport}:${dir}`, 120, async () => {
      const token = await tdxToken(c, base);
      const rows = await get(`${base}/api/basic/v2/Air/FIDS/Airport/${dir}/${airport}?$format=JSON`, { headers: { Authorization: `Bearer ${token}` } });
      if (!Array.isArray(rows)) throw new Error('unexpected body');
      const from = new Date(Date.now() + 8 * 3600e3 - 2 * 3600e3).toISOString().slice(0, 16);
      const to = new Date(Date.now() + 8 * 3600e3 + 24 * 3600e3).toISOString().slice(0, 16);
      const clock = (v) => (v ? String(v).slice(0, 16) : null);
      return { items: rows.map((r) => ({
        no: `${r.AirlineID || ''}${r.FlightNumber || ''}`, place: dir === 'Departure' ? r.ArrivalAirportID : r.DepartureAirportID,
        plan: clock(r[`Schedule${dir}Time`]), est: clock(r[`Estimated${dir}Time`]), act: clock(r[`Actual${dir}Time`]),
        remark: r[`${dir}Remark`] || '', terminal: r.Terminal || '', gate: r.Gate || '', counter: r.CheckCounter || '',
      })).filter((f) => f.plan && f.plan >= from && f.plan <= to).sort((a, b) => a.plan.localeCompare(b.plan)).slice(0, 700) };
    });
    return { configured: true, source: '交通部 TDX', ...out };
  } catch { throw new Err(502, '航班資料來源（TDX）暫時無法連線，請稍後再試。'); }
}
export async function fares(c, Err) {
  const q = c.url.searchParams, to = (q.get('to') || '').toUpperCase(), month = q.get('month') || '';
  const from = q.get('from') || 'TPE';
  if (!/^[A-Z]{3}$/.test(to) || !AIRPORTS.includes(from) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Err(400, '請選擇目的地和月份。');
  if (!c.env.TRAVELPAYOUTS_TOKEN) return { configured: false };
  const base = c.env.TP_BASE || 'https://api.travelpayouts.com';
  try {
    const out = await cached(c, `fare:${from}:${to}:${month}`, 3600, async () => {
      const u = new URLSearchParams({ origin: from, destination: to, departure_at: month, currency: 'twd', sorting: 'price', one_way: 'true', limit: '12', page: '1', unique: 'false', direct: 'false' });
      const j = await get(`${base}/aviasales/v3/prices_for_dates?${u}`, { headers: { 'X-Access-Token': c.env.TRAVELPAYOUTS_TOKEN } });
      if (!j.success || !Array.isArray(j.data)) throw new Error('unexpected body');
      return { currency: String(j.currency || 'twd').toUpperCase(), items: j.data.map((f) => ({ price: f.price, airline: f.airline, no: `${f.airline || ''}${f.flight_number || ''}`, at: f.departure_at, transfers: f.transfers })) };
    });
    return { configured: true, ...out };
  } catch { throw new Err(502, '票價資料來源暫時無法連線，請稍後再試。'); }
}
export const sourceStatus = (env) => ({ taoyuan: true, tdx: !!(env.TDX_CLIENT_ID && env.TDX_CLIENT_SECRET), fares: !!env.TRAVELPAYOUTS_TOKEN });
