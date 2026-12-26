// 旅平險團體公版名冊（.xls）：匯入與匯出。欄位標題與保險公司公版一致，請勿修改。
import { toIso } from './dates.js';
export const HEAD = [
 "被保險人姓名\n\n(外國人填護照英文姓名)",
 "被保險人\n身分證統一編號\n\n(外國人填護照號碼)",
 "\n被保險人\n出生年月日\n",
 "主約投保保額\n<單位：新台幣萬元>\n\n(若為1200萬元請輸入1200) ",
 "被保險人\n國籍\n\n(中華民國籍免填寫)",
 "被保險人\n性別代碼\nM-男性\nF-女性\n\n(中華民國籍免填寫)",
 "被保險人行動電話\n\n(請填數字，\n未申請電子保單免填寫)",
 "被保險人E-mail\n\n(未申請電子保單免填寫)",
 "身故受益人與被保險人關係(稱謂)代碼：\nS-配偶  C-子女\nP-父母  G-祖父母\nB-兄弟姊妹\nO-其他\n\n(若為配偶請輸入S)\n(若為法定繼承人可空白)\n\n(倘身故受益人為多位時，請於匯入檔案中輸入第1位受益人資料，第2~3位之受益人資料請於匯入後進行修改；第4位以上時，請於要保文件填寫第4位以上的受益人姓名、身分證統一編號、國籍、出生年月日、聯絡地址及聯絡電話。)",
 "身故受益人姓名\n\n(若為法定繼承人可空白)\n\n",
 "身故受益人\n身分證統一編號\n\n(外國人填護照號碼)\n(若為法定繼承人可空白)\n",
 "身故受益人\n出生年月日\n\n(若為法定繼承人可空白)\n",
 "身故受益人\n國籍\n\n(中華民國籍免填寫)\n\n",
 "身故受益人聯絡方式代碼\n\n0-同要保人聯絡地址/電話\n1-不同意填寫\n2-指定地址/電話\n\n(若為法定繼承人，應空白)",
 "身故受益人聯絡地址\n\n(若身故受益人連絡方式代碼為0/1時, 應空白)\n\n(若為法定繼承人，應空白)",
 "身故受益人聯絡電話\n\n(聯絡電話不可為中文或全形)\n(若身故受益人連絡方式代碼為0/1時, 應空白)\n\n(若為法定繼承人，應空白)"
];
const REL = { S: '配偶', C: '子女', P: '父母', G: '祖父母', B: '兄弟姊妹', O: '其他' };
export const RELS = Object.values(REL);
export const CONTACT = { 0: '同要保人聯絡地址／電話', 1: '不同意填寫', 2: '指定地址／電話' };

let lib;
export function sheetLib() {
  lib ??= window.XLSX ? Promise.resolve(window.XLSX) : new Promise((ok, no) => { const t = document.createElement('script'); t.src = './vendor/xlsx.core.min.js'; t.onload = () => ok(window.XLSX); t.onerror = () => { lib = null; no(new Error('Excel 元件載入失敗，請重新整理再試。')); }; document.head.append(t); });
  return lib;
}
export async function readXls(file) {
  const X = await sheetLib(), wb = X.read(await file.arrayBuffer(), { type: 'array', cellDates: true, UTC: true });
  return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true, UTC: true });
}
const txt = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim());
const birth = (v) => { const x = txt(v); return toIso(/^\d{6}$/.test(x) ? `0${x}` : x); };
const tel = (v) => { const x = txt(v); return /^9\d{8}$/.test(x) ? `0${x}` : x; };
export const isPublic = (rows) => /^被保險人姓名/.test(txt(rows[0]?.[0])) && txt(rows[0]?.[3]).includes('主約投保保額');
// 本國人不填國籍與性別，性別由身分證字號第二碼判斷
export function fromPublic(rows) {
  return rows.slice(1).filter((r) => txt(r[0]) && !/^(範例|Example)/i.test(txt(r[0]))).map((r) => {
    const id = txt(r[1]).toUpperCase(), foreign = !!txt(r[4]), amt = txt(r[3]).replace(/,/g, ''), rel = REL[txt(r[8]).toUpperCase()];
    return { name: txt(r[0]), nationalId: id, birthDate: birth(r[2]), nationality: foreign ? '外國籍' : '本國籍', country: txt(r[4]),
      gender: foreign ? ({ M: '男', F: '女' }[txt(r[5]).toUpperCase()] || '') : /^[A-Z][18AC]/.test(id) ? '男' : /^[A-Z][29BD]/.test(id) ? '女' : '',
      ...(foreign ? { passport: id, englishName: /^[\x20-\x7e]+$/.test(txt(r[0])) ? txt(r[0]) : '' } : {}),
      sumInsured: amt ? '自訂／待確認' : '', amount: amt, phone: tel(r[6]), email: txt(r[7]), beneficiary: txt(r[9]) ? '指定受益人' : '法定繼承人',
      ben: txt(r[9]) ? { rel: rel || '其他', name: txt(r[9]), nationalId: txt(r[10]).toUpperCase(), birthDate: birth(r[11]), nation: txt(r[12]), contact: ['0', '1', '2'].includes(txt(r[13])) ? txt(r[13]) : '0', address: txt(r[14]), phone: tel(r[15]) } : null };
  });
}
const roc = (d) => { if (!d) return ''; const [y, m, x] = d.split('-'); return y > 1911 ? `${String(y - 1911).padStart(3, '0')}${m}${x}` : `${y}${m}${x}`; };
export function toPublic(list) {
  return list.map((p) => {
    const f = p.nationality === '外國籍', b = p.beneficiary === '指定受益人' ? p.ben : null;
    return [f ? p.englishName || p.name : p.name, f ? p.passport || p.nationalId : p.nationalId, f ? p.birthDate.replaceAll('-', '') : roc(p.birthDate), p.amount ? String(p.amount) : '', f ? p.country || '' : '', f ? (p.gender === '男' ? 'M' : 'F') : '', String(p.phone || '').replace(/\D/g, ''), p.email || '',
      b ? Object.keys(REL).find((k) => REL[k] === b.rel) || 'O' : '', b?.name || '', b?.nationalId || '', b ? (b.nation ? b.birthDate.replaceAll('-', '') : roc(b.birthDate)) : '', b?.nation || '', b?.contact || '', b?.address || '', b?.phone || ''];
  });
}
export async function savePublic(list, name) {
  const X = await sheetLib(), ws = X.utils.aoa_to_sheet([HEAD, ...toPublic(list)], { cellText: true });
  for (const k in ws) if (k[0] !== '!') { ws[k].t = 's'; ws[k].v = String(ws[k].v ?? ''); ws[k].z = '@'; }
  ws['!cols'] = HEAD.map((_, i) => ({ wch: [22, 20, 14, 12, 14, 10, 16, 24, 14, 18, 20, 14, 14, 12, 34, 16][i] }));
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, '被保險人名冊');
  X.writeFile(wb, name, { bookType: 'biff8' });
}
