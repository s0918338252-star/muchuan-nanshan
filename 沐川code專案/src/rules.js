// 案件狀態與欄位檢查。前端也會檢查，但以這裡為準。
export const STATUS = { submitted: '已送件', reviewing: '審核中', need_info: '待補件', processing: '投保作業中', unpaid: '待繳費', paid: '繳費確認中', confirmed: '待完成', completed: '已完成', rejected: '退件', cancelled: '已取消' };
// 繳費階段：填保費 → 待繳費 → 公司夥伴上傳收據 → 繳費確認中 → 合作夥伴確認 → 待完成
export const PAYMENT = ['unpaid', 'paid', 'confirmed'];
export const FLOW = {
  submitted: ['processing', 'reviewing', 'need_info', 'rejected', 'cancelled'],
  reviewing: ['processing', 'need_info', 'rejected', 'cancelled'],
  need_info: ['reviewing', 'rejected', 'cancelled'],
  processing: ['need_info', 'rejected', 'cancelled'],
  unpaid: ['rejected', 'cancelled'], paid: ['rejected', 'cancelled'], confirmed: ['completed', 'rejected', 'cancelled'],
  completed: [], rejected: [], cancelled: [],
};
const bad = (m) => { const e = new Error(m); e.status = 400; throw e; };
const must = (ok, m) => { if (!ok) bad(m); };
const s = (v, max = 100) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const one = (v, list, m) => (list.includes(v) ? v : bad(m));

// 身分證字號／新式與舊式居留證檢查碼
export function twId(id) {
  if (!/^[A-Z][A-D1289]\d{8}$/.test(id)) return false;
  const L = 'ABCDEFGHJKLMNPQRSTUVXYWZIO';
  const n = L.indexOf(id[0]) + 10;
  const second = /\d/.test(id[1]) ? Number(id[1]) : (L.indexOf(id[1]) + 10) % 10;
  let sum = Math.floor(n / 10) + (n % 10) * 9 + second * 8;
  for (let i = 2; i < 9; i++) sum += Number(id[i]) * (9 - i);
  return (sum + Number(id[9])) % 10 === 0;
}
function isDate(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === v;
}
const isTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

const NATS = ['本國籍', '外國籍'];
function person(p, who, today) {
  p = p && typeof p === 'object' ? p : {};
  const o = { name: s(p.name, 50), nationalId: s(p.nationalId, 20).toUpperCase(), nationality: one(p.nationality, ['本國籍', '外國籍'], `${who}：請選擇國籍。`), birthDate: s(p.birthDate, 10) };
  must(o.name, `${who}：請填寫姓名。`);
  if (o.nationality === '本國籍') must(twId(o.nationalId), `${who}：身分證字號不正確。`);
  else must(/^[A-Z0-9]{5,20}$/.test(o.nationalId), `${who}：請填寫居留證或護照號碼。`);
  must(isDate(o.birthDate) && o.birthDate <= today && o.birthDate > '1900-01-01', `${who}：出生日期不正確。`);
  return o;
}
const phoneOk = (v) => /^[\d+()\-\s#]{8,25}$/.test(v);
const mailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export function validateCase(b, today) {
  const product = one(b.product, ['travel', 'vehicle'], '請選擇險種。');
  must(b.consent === true, '請確認已取得當事人同意並完成個資告知。');
  return product === 'travel' ? travel(b, today) : vehicle(b, today);
}
const PLANS = ['計劃一', '計劃二', '計劃三', '計劃四', '小三通計劃A'];
function travel(b, today) {
  const t = b.trip || {}, a = b.applicant || {};
  const region = one(t.region, ['海外', '國內'], '請選擇投保地區。');
  const mode = one(t.mode, ['單人投保', '多人團體投保'], '請選擇投保方式。');
  const productName = one(t.productName, ['海外旅行綜合保險', '國內旅行綜合保險'], '請選擇商品名稱。');
  must(productName.startsWith(region), '商品名稱與投保地區不一致。');
  const project = one(t.project, ['金平安PRO6'], '請選擇專案別。');
  const destinations = (Array.isArray(t.destinations) ? t.destinations : []).map((x) => s(x, 40)).filter(Boolean).slice(0, 3);
  must(destinations.length, '請填寫主要旅遊地點。');
  const [sd, st, ed, et] = [s(t.startDate), s(t.startTime), s(t.endDate), s(t.endTime)];
  must(isDate(sd) && isTime(st) && isDate(ed) && isTime(et), '請填寫完整的出發與結束日期時間。');
  const start = `${sd}T${st}`, end = `${ed}T${et}`;
  must(sd >= today, '出發日期不能早於今天。');
  must(end > start, '結束時間必須晚於出發時間。');
  const applicant = {
    ...person(a, '要保人', today), gender: one(a.gender, ['男', '女'], '要保人：請選擇性別。'),
    representative: s(a.representative, 50), representativeNationality: NATS.includes(a.representativeNationality) ? a.representativeNationality : '',
    email: s(a.email), phone: s(a.phone, 25), landline: s(a.landline, 30), postalCode: s(a.postalCode, 6), city: s(a.city, 10), district: s(a.district, 10), address: s(a.address, 200),
    relationship: one(a.relationship, ['本人', '配偶', '父母', '子女', '其他'], '要保人：請選擇與被保險人關係。'),
    occupationType: one(a.occupationType, ['一般', '註一所列職業'], '要保人：請選擇職業類別。'), occupation: s(a.occupation, 50), ePolicy: a.ePolicy === '否' ? '否' : '是',
  };
  must(phoneOk(applicant.phone), '要保人：請填寫手機。');
  must(mailOk(applicant.email), '要保人：請填寫正確的 Email。');
  must(applicant.address, '要保人：請填寫詳細地址。');
  const list = Array.isArray(b.insured) ? b.insured : [];
  must(list.length >= 1 && list.length <= 100, '被保險人需為 1 到 100 位。');
  must(mode === '單人投保' ? list.length === 1 : list.length >= 2, '被保險人人數與投保方式不一致。');
  const seen = new Map();
  const insured = list.map((p, i) => {
    const who = `第 ${i + 1} 位被保險人`, o = person(p, who, today);
    must(!seen.has(o.nationalId), `${who}與第 ${seen.get(o.nationalId)} 位的證號重複。`);
    seen.set(o.nationalId, i + 1);
    const r = { ...o, gender: one(p.gender, ['男', '女'], `${who}：請選擇性別。`), guardian: one(p.guardian, ['否', '是'], `${who}：請填寫是否受監護宣告。`),
      plan: one(p.plan, PLANS, `${who}：請選擇投保計劃別。`), sumInsured: one(p.sumInsured, ['依計劃別', '自訂／待確認'], `${who}：請選擇身故及失能保險金額。`),
      passport: s(p.passport, 20).toUpperCase(), englishName: s(p.englishName, 60), phone: s(p.phone, 25), beneficiary: one(p.beneficiary, ['法定繼承人', '指定受益人'], `${who}：請選擇身故受益人。`), email: s(p.email), relationship: s(p.relationship, 20), country: s(p.country, 40), amount: p.sumInsured !== '自訂／待確認' || p.amount === '' || p.amount == null ? null : Number(p.amount), ben: null };
    must(r.amount === null || (Number.isInteger(r.amount) && r.amount > 0 && r.amount <= 9999), `${who}：主約投保保額請填萬元整數。`);
    if (r.beneficiary === '指定受益人') {
      const q = p.ben && typeof p.ben === 'object' ? p.ben : {}, e = `${who}的身故受益人`;
      r.ben = { rel: one(q.rel, ['配偶', '子女', '父母', '祖父母', '兄弟姊妹', '其他'], `${e}：請選擇關係。`), name: s(q.name, 60), nationalId: s(q.nationalId, 20).toUpperCase(), birthDate: s(q.birthDate, 10), nation: s(q.nation, 40), contact: one(q.contact || '0', ['0', '1', '2'], `${e}：請選擇聯絡方式。`), address: s(q.address, 200), phone: s(q.phone, 25) };
      must(r.ben.name, `${e}：請填寫姓名。`);
      must(!r.ben.birthDate || (isDate(r.ben.birthDate) && r.ben.birthDate <= today), `${e}：出生日期不正確。`);
      must(r.ben.contact !== '2' || (r.ben.address && r.ben.phone), `${e}：指定地址與電話時，兩項都要填寫。`);
      if (r.ben.contact !== '2') r.ben.address = r.ben.phone = '';
    }
    must(!r.email || mailOk(r.email), `${who}：Email 不正確。`);
    return r;
  });
  const flights = (Array.isArray(b.flights) ? b.flights : []).slice(0, 10).map((f) => ({ date: s(f?.date, 10), number: s(f?.number, 8).toUpperCase().replace(/\s/g, '') })).filter((f) => f.date || f.number);
  for (const f of flights) {
    must(isDate(f.date) && /^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(f.number), '航班請填寫搭乘日期和編號，例如 BR198。');
    must(f.date >= sd && f.date <= ed, `航班 ${f.number} 的日期不在保障期間內。`);
  }
  const delayNotice = b.delayNotice === true;
  must(!delayNotice || flights.length, '要申請班機延誤通知，請至少填一筆航班。');
  return { product: 'travel', submitterEmail: submitter(b), trip: { region, mode, productName, project, destinations, start, end }, applicant, insured, flights: delayNotice ? flights : [], delayNotice, notes: s(b.notes, 500) };
}
function submitter(b) { const e = s(b.submitterEmail); must(mailOk(e), '請填寫正確的送件人 Email。'); return e; }
function vehicle(b, today) {
  const o = b.owner || {}, v = b.vehicle || {};
  const identity = one(o.identity, ['自然人', '法人'], '請選擇車主身份。'), nation = one(o.nation, ['本國', '外國'], '請選擇國籍／註冊地。');
  const owner = { identity, nationalId: s(o.nationalId, 20).toUpperCase(), name: s(o.name, 80), birthDate: s(o.birthDate, 10), nation, foreign: nation === '外國' ? s(o.foreign, 40) : '' };
  must(owner.name, '車主：請填寫姓名／公司名稱。');
  if (nation === '外國') { must(owner.foreign, '車主：請填寫國籍／註冊地區。'); must(/^[A-Z0-9]{5,20}$/.test(owner.nationalId), '車主：證號不正確。'); }
  else if (identity === '法人') must(/^\d{8}$/.test(owner.nationalId), '車主：統一編號為 8 位數字。');
  else must(twId(owner.nationalId), '車主：身分證字號不正確。');
  must(isDate(owner.birthDate) && owner.birthDate <= today && owner.birthDate > '1850-01-01', '車主：出生年月日／設立日期不正確。');
  const type = one(v.type, ['汽車', '機車'], '請選擇車輛類型。');
  const classes = { 汽車: ['03－自用小客車', '04－自用小貨車', '22－客貨兩用車'], 機車: ['01－普通重型機車', '02－普通輕型機車', '32－大型重型機車'] };
  const age = one(v.age, ['已有車號', '新車'], '請選擇新／舊車。'), plate = s(v.plate, 10).toUpperCase();
  must(age === '新車' || plate, '請填寫車牌號碼。');
  must(!plate || /^[A-Z0-9]{2,4}-?[A-Z0-9]{2,4}$/.test(plate), '車牌號碼格式不正確。');
  const out = { type, age, plate, class: one(v.class, classes[type], '請選擇車種。'), electric: one(v.electric, ['否', '是'], '請選擇是否為純電動車。'), serial: s(v.serial, 40).toUpperCase(), brand: s(v.brand, 40) };
  must(out.serial && out.brand, '請填寫引擎號碼／車身號碼和廠牌。');
  const coverage = ['強制險', '任意險'].filter((x) => Array.isArray(b.coverage) && b.coverage.includes(x));
  must(coverage.length, '強制險與任意險至少選擇一種。');
  return { product: 'vehicle', submitterEmail: submitter(b), owner, vehicle: out, coverage, notes: s(b.notes, 500) };
}
