// 使用方式：先執行 npx wrangler dev（使用全新的本機資料庫），再執行 npm test
import assert from 'node:assert/strict';
const B = process.env.BASE || 'http://localhost:8787';
let ip = 0;
const client = () => {
  let ck = '';
  return async (m, p, body, h = {}) => {
    const raw = body instanceof Uint8Array;
    const r = await fetch(B + '/api' + p, { method: m, headers: { ...(ck && { Cookie: ck }), ...(body && !raw && { 'Content-Type': 'application/json' }), ...h }, body: raw ? body : body && JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { s: r.status, d: ct.includes('json') ? await r.json() : new Uint8Array(await r.arrayBuffer()) };
  };
};
let n = 0; const ok = (name, a, b = true) => { assert.deepEqual(a, b, name); console.log('✓', name); n++; };
const id = (seed) => { const d = '1' + String(seed).padStart(7, '0'); let s = 1; for (let i = 0; i < 8; i++) s += +d[i] * (8 - i); return 'A' + d + ((10 - (s % 10)) % 10); };
const PDF = new Uint8Array(400).fill(65); PDF.set([0x25, 0x50, 0x44, 0x46]);
const upDoc = (who, id, kind) => who('POST', `/cases/${id}/docs`, PDF, { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(kind), 'X-Doc-Kind': encodeURIComponent(kind) });
// 走完投保與繳費：要保書 → 保費 → 收據 → 確認
const settle = async (id, premium = 1200) => { await upDoc(adm, id, '要保書'); await adm('POST', `/cases/${id}/policy`, { premium }); await upDoc(adm, id, '繳費收據'); return (await adm('POST', `/cases/${id}/payment`, { action: 'confirm' })).s; };
const plus = (k) => new Date(Date.now() + 8 * 36e5 + k * 864e5).toISOString().slice(0, 10);
const P = (i, x = {}) => ({ name: `測試${i}`, nationalId: id(i), nationality: '本國籍', birthDate: '1990-01-01', gender: '男', guardian: '否', plan: '計劃一', sumInsured: '依計劃別', beneficiary: '法定繼承人', ...x });
const travel = (k = 2) => ({ product: 'travel', consent: true, submitterEmail: 'a@example.com', trip: { region: '海外', mode: k === 1 ? '單人投保' : '多人團體投保', productName: '海外旅行綜合保險', project: '金平安PRO6', destinations: ['東京'], startDate: plus(10), startTime: '08:00', endDate: plus(15), endTime: '20:00' }, applicant: { ...P(1), phone: '0900000000', email: 'c@example.com', address: '測試地址', relationship: '本人', occupationType: '一般', representative: '代表測試' }, insured: Array.from({ length: k }, (_, i) => P(i + 1)), flights: [{ date: plus(10), number: 'BR198' }], delayNotice: true });
const car = { product: 'vehicle', consent: true, submitterEmail: 'a@example.com', owner: { identity: '自然人', nation: '本國', ...P(9) }, vehicle: { type: '汽車', age: '已有車號', class: '03－自用小客車', plate: 'ABC-1234', electric: '否', serial: 'X1', brand: 'T' }, coverage: ['強制險'] };

const anon = client(), adm = client(), a1 = client(), a2 = client(), cl = client();
ok('未登入不能看案件', (await anon('GET', '/cases')).s, 401);
ok('錯誤憑證不能初始化', (await anon('POST', '/setup', { secret: 'x', name: 'a', email: 'admin@example.com', password: 'admin-password-1' })).s, 403);
const race = await Promise.all([1, 2].map((i) => anon('POST', '/setup', { secret: 'local-init-secret', name: '管理者', email: i === 1 ? 'admin@example.com' : 'admin2@example.com', password: 'admin-password-1' })));
ok('同時初始化只會有一位管理員', race.map((r) => r.s).sort(), [200, 409]);
const am = race[0].s === 200 ? 'admin@example.com' : 'admin2@example.com';
ok('管理員登入', (await adm('POST', '/login', { email: am, password: 'admin-password-1' })).d.user.businessCode, '001');
for (const [i, c] of [[1, a1], [2, a2]]) await c('POST', '/register', { role: 'agent', name: `業務${i}`, email: `a${i}@example.com`, phone: '0912345678', password: 'agent-password', consent: true });
ok('未核准不能登入', (await a1('POST', '/login', { email: 'a1@example.com', password: 'agent-password' })).s, 403);
const us = (await adm('GET', '/admin/users')).d.items;
const codes = await Promise.all(us.filter((u) => u.status === 'pending').map((u) => adm('POST', `/admin/users/${u.id}/approve`)));
ok('識別碼從 002 起且不重複', codes.map((r) => r.d.businessCode).sort(), ['002', '003']);
ok('業務登入', (await a1('POST', '/login', { email: 'a1@example.com', password: 'agent-password' })).s, 200);
await a2('POST', '/login', { email: 'a2@example.com', password: 'agent-password' });
ok('業務不能看帳號清單', (await a1('GET', '/admin/users')).s, 403);
ok('跨來源請求被擋', (await a1('POST', '/cases', travel(), { Origin: 'https://evil.example' })).s, 403);

const bad = async (name, f) => { const t = travel(); f(t); const r = await a1('POST', '/cases', t); ok(`擋下：${name}`, r.s, 400); };
await bad('身分證檢查碼錯誤', (t) => { t.insured[0].nationalId = 'A123456780'; });
await bad('重複的被保險人', (t) => { t.insured[1] = t.insured[0]; });
await bad('結束早於出發', (t) => { t.trip.endDate = plus(9); });
await bad('出發日已過', (t) => { t.trip.startDate = plus(-1); });
await bad('航班不在期間內', (t) => { t.flights[0].date = plus(20); });
await bad('超過 100 人', (t) => { t.insured = Array.from({ length: 101 }, (_, i) => P(i + 1)); });
await bad('商品與投保地區不符', (t) => { t.trip.region = '國內'; });
await bad('單人投保卻有兩人', (t) => { t.trip.mode = '單人投保'; });
await bad('沒有同意', (t) => { t.consent = false; });
const many = await Promise.all([1, 2, 3, 4].map(() => a1('POST', '/cases', travel())));
ok('同時送件編號不重複', new Set(many.map((r) => r.d.caseNo)).size, 4);
ok('100 人團體可送件', (await a1('POST', '/cases', travel(100))).s, 201);
const c1 = many[0].d.id, v = (await a2('POST', '/cases', car)).d.id;
const look = async (c, n) => (await c('POST', '/people/lookup', { nationalId: n })).d;
const l1 = await look(a1, id(1));
ok('輸入證號帶出保戶資料', [l1.found, l1.person.name, l1.person.address, l1.person.birthDate], [true, '測試1', '測試地址', '1990-01-01']);
ok('100 人團體都有保存', [(await look(a1, id(100))).found, (await a1('GET', '/people')).d.total], [true, 100]);
ok('別的業務員帶不出來', (await look(a2, id(1))).found, false);
ok('管理員可以帶出', (await look(adm, id(1))).found, true);
ok('未登入不能查保戶', (await anon('POST', '/people/lookup', { nationalId: id(1) })).s, 401);
ok('保戶清單證號有遮罩', !JSON.stringify((await a1('GET', '/people')).d).includes(id(1)));
{ const x = (await adm('GET', '/people')).d.items.find((p) => p.agent_name === '業務2'); ok('業務員不能刪別人的保戶', (await a1('DELETE', `/people/${x.id}`)).s, 404); ok('管理員可以刪除保戶', (await adm('DELETE', `/people/${x.id}`)).s, 200); ok('刪除後帶不出來', (await look(a2, id(9))).found, false); }
ok('案件記錄告知書版本', !!(await a1('GET', `/cases/${c1}`)).d.data.notice.version);
ok('業務只看到自己的', (await a1('GET', '/cases')).d.total, 5);
ok('另一位業務只看到自己的', (await a2('GET', '/cases')).d.total, 1);
ok('管理員看到全部', (await adm('GET', '/cases')).d.total, 6);
ok('業務看不到別人的案件', (await a2('GET', `/cases/${c1}`)).s, 404);
ok('業務不能改別人的案件', (await a2('PUT', `/cases/${c1}`, travel())).s, 404);
ok('業務不能自行核准', (await a1('POST', `/cases/${c1}/status`, { status: 'reviewing' })).s, 403);
ok('不能跳過流程', (await adm('POST', `/cases/${c1}/status`, { status: 'completed', policyNo: 'X' })).s, 409);
ok('補件必須寫原因', (await adm('POST', `/cases/${c1}/status`, { status: 'need_info' })).s, 400);

const jpg = new Uint8Array(900000).fill(7); jpg.set([255, 216, 255]);
const up = await a2('POST', `/cases/${v}/files`, jpg, { 'Content-Type': 'image/jpeg', 'X-File-Name': encodeURIComponent('行照.jpg') });
ok('上傳行照', up.s, 201);
const back = await adm('GET', `/cases/${v}/files/${up.d.id}`);
ok('行照解密後內容一致', Buffer.compare(back.d, jpg), 0);
ok('別的業務拿不到行照', (await a1('GET', `/cases/${v}/files/${up.d.id}`)).s, 404);
ok('非 JPEG 被擋', (await a2('POST', `/cases/${v}/files`, new Uint8Array(500))).s, 400);

const seen = async (c) => (await c('GET', '/notices')).d.items;
ok('送件會通知管理員', (await seen(adm)).filter((x) => x.title.startsWith('新案件')).length, 6);
ok('業務員收不到別人的通知', (await seen(a2)).length, 0);
ok('推播只接受瀏覽器廠商的主機', (await a1('POST', '/push', { endpoint: 'https://evil.example/x', keys: { p256dh: 'A'.repeat(87), auth: 'A'.repeat(22) } })).s, 400);
let dev; // 模擬業務員的手機
if (process.env.STUB) {
  const u = (b) => Buffer.from(b).toString('base64url'), k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  dev = { k, pub: Buffer.from(await crypto.subtle.exportKey('raw', k.publicKey)), auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))) };
  ok('開啟手機通知', (await a1('POST', '/push', { endpoint: 'http://localhost:9999/push/a1', keys: { p256dh: u(dev.pub), auth: u(dev.auth) } })).s, 201);
  await a1('POST', '/push', { endpoint: 'http://localhost:9999/push/gone', keys: { p256dh: u(dev.pub), auth: u(dev.auth) } });
}
await cl('POST', '/register', { role: 'client', name: '保險公司業務', email: 'c@example.com', phone: '0912345678', password: 'client-password', consent: true });
await client()('POST', '/register', { role: 'client', name: '另一位夥伴', email: 'c2@example.com', phone: '0912345678', password: 'client-password', consent: true });
ok('不能自行申請成負責人', (await anon('POST', '/register', { role: 'admin', name: 'x', email: 'x@example.com', phone: '0912345678', password: 'client-password', consent: true })).s, 400);
const pend = (await adm('GET', '/admin/users')).d.items.filter((u) => u.status === 'pending'), p1 = pend.find((u) => u.email === 'c@example.com').id, p2 = pend.find((u) => u.email === 'c2@example.com').id;
ok('未核准不能指派', (await adm('POST', `/cases/${c1}/assign`, { partnerId: p1 })).s, 400);
for (const x of [p1, p2]) ok('核准合作夥伴（不配識別碼）', (await adm('POST', `/admin/users/${x}/approve`)).d.businessCode, null);
await cl('POST', '/login', { email: 'c@example.com', password: 'client-password' });
const cl2 = client(); await cl2('POST', '/login', { email: 'c2@example.com', password: 'client-password' });
ok('指派前看不到任何案件', [(await cl('GET', '/cases')).d.total, (await cl('GET', `/cases/${c1}`)).s], [0, 404]);
ok('公司夥伴不能指派', (await a1('POST', `/cases/${c1}/assign`, { partnerId: p1 })).s, 403);
ok('不能指派給公司夥伴', (await adm('POST', `/cases/${c1}/assign`, { partnerId: us.find((u) => u.email === 'a2@example.com').id })).s, 400);
ok('負責人指派', (await adm('POST', `/cases/${c1}/assign`, { partnerId: p1 })).s, 200);
ok('收到新報件通知', (await cl('GET', '/notices')).d.items[0].title.startsWith('收到新報件'));
await adm('POST', `/cases/${v}/assign`, { partnerId: p2 });
ok('合作夥伴看得到行照', Buffer.compare((await cl2('GET', `/cases/${v}/files/${up.d.id}`)).d, jpg), 0);
await adm('POST', `/cases/${v}/assign`, { partnerId: p1 });
ok('改派後原本的人看不到', [(await cl2('GET', `/cases/${v}`)).s, (await cl2('GET', `/cases/${v}/files/${up.d.id}`)).s], [404, 404]);
await adm('POST', `/cases/${v}/assign`, { partnerId: '' });
ok('取消指派後看不到', (await cl('GET', `/cases/${v}`)).s, 404);
ok('合作夥伴只看到自己的', (await cl('GET', '/cases')).d.total, 1);
ok('合作夥伴看不到別的案件', (await cl('GET', `/cases/${many[1].d.id}`)).s, 404);
await a1('POST', `/cases/${c1}/memo`, { note: '內部備註測試' });
ok('原版欄位都有存下來', (({ data: d }) => [d.trip.project, d.applicant.representative, d.applicant.ePolicy, d.insured[0].sumInsured])((await a1('GET', `/cases/${c1}`)).d), ['金平安PRO6', '代表測試', '是', '依計劃別']);
const cd = (await cl('GET', `/cases/${c1}`)).d;
ok('合作夥伴看到完整報件資料', [cd.data.insured[0].nationalId, cd.data.insured[1].birthDate, cd.data.applicant.address], [id(1), '1990-01-01', '測試地址']);
ok('不洩漏其他合作夥伴名單', cd.partners === undefined);
ok('合作夥伴不能改狀態或指派', [(await cl('POST', `/cases/${c1}/status`, { status: 'completed' })).s, (await cl('POST', `/cases/${c1}/assign`, { partnerId: p1 })).s], [403, 403]);
ok('合作夥伴看不到內部備註', !JSON.stringify(cd).includes('內部備註測試'));
ok('合作夥伴不能查保戶', (await cl('POST', '/people/lookup', { nationalId: id(1) })).s, 403);
ok('合作夥伴不能新增案件', (await cl('POST', '/cases', travel())).s, 403);

await adm('POST', `/cases/${c1}/status`, { status: 'need_info', note: '缺英文姓名' });
ok('補件後重新送件', (await a1('PUT', `/cases/${c1}`, travel(3))).s, 200);
await adm('POST', `/cases/${c1}/status`, { status: 'reviewing' });
ok('審核中業務不能改', (await a1('PUT', `/cases/${c1}`, travel())).s, 409);
await adm('POST', `/cases/${c1}/status`, { status: 'processing' });
ok('繳費確認前不能完成', (await adm('POST', `/cases/${c1}/status`, { status: 'completed' })).s, 409); ok('負責人可代為走完繳費', await settle(c1), 200);
ok('完成案件', (await adm('POST', `/cases/${c1}/status`, { status: 'completed', policyNo: 'TEST-001', premium: '1200' })).s, 200);
{ // 固定合作夥伴、文件、留言、回填
  ok('公司夥伴不能改設定', (await a1('POST', '/admin/settings', { partnerId: p1 })).s, 403);
  await adm('POST', '/admin/settings', { partnerId: p2, when: 'approve' });
  ok('設定固定合作夥伴', [(await adm('GET', '/admin/settings')).d.partnerId, (await adm('GET', '/admin/settings')).d.when], [p2, 'approve']);
  const n1 = (await a1('POST', '/cases', travel())).d.id;
  ok('審核通過前還沒送出', (await cl2('GET', `/cases/${n1}`)).s, 404);
  ok('送出前不能留言', (await a1('POST', `/cases/${n1}/messages`, { text: 'hi' })).s, 409);
  await adm('POST', `/cases/${n1}/status`, { status: 'reviewing' }); await adm('POST', `/cases/${n1}/status`, { status: 'processing' });
  ok('審核通過後自動送到固定合作夥伴', (await cl2('GET', `/cases/${n1}`)).s, 200);
  ok('其他合作夥伴看不到', (await cl('GET', `/cases/${n1}`)).s, 404);
  await adm('POST', '/admin/settings', { partnerId: p2, when: 'submit' });
  const n2 = (await a1('POST', '/cases', travel())).d.id; ok('可改為送件後立即送出', (await cl2('GET', `/cases/${n2}`)).s, 200);
  await adm('POST', '/admin/settings', { partnerId: 'off' }); ok('關閉自動送出的設定', (await adm('GET', '/admin/settings')).d.partnerId, 'off'); const n3 = (await a1('POST', '/cases', travel())).d.id; ok('關閉後不自動送出', (await cl2('GET', `/cases/${n3}`)).s, 404);
  await adm('POST', `/cases/${n3}/status`, { status: 'processing' }); ok('關閉後審核通過也不送', (await cl2('GET', `/cases/${n3}`)).s, 404);
  const pdf = new Uint8Array(3500000); for (let i = 0; i < pdf.length; i++) pdf[i] = (i * 31) & 255; pdf.set([0x25, 0x50, 0x44, 0x46]);
  const H = { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent('要保書 1.pdf'), 'X-Doc-Kind': encodeURIComponent('要保書') };
  const dd = await cl2('POST', `/cases/${n1}/docs`, pdf, H); ok('合作夥伴上傳要保書', dd.s, 201);
  ok('分段加密後內容一致', Buffer.compare((await a1('GET', `/cases/${n1}/docs/${dd.d.id}`)).d, pdf), 0);
  ok('別人拿不到文件', [(await cl('GET', `/cases/${n1}/docs/${dd.d.id}`)).s, (await a2('GET', `/cases/${n1}/docs/${dd.d.id}`)).s], [404, 404]);
  ok('不接受其他檔案格式', (await cl2('POST', `/cases/${n1}/docs`, new Uint8Array(500).fill(60), H)).s, 400);
  ok('不能刪別人上傳的文件', (await a1('DELETE', `/cases/${n1}/docs/${dd.d.id}`)).s, 403);
  ok('案件列出文件', (await a1('GET', `/cases/${n1}`)).d.docs.map((x) => [x.kind, x.name, x.mine]), [['要保書', '要保書 1.pdf', false]]);
  ok('合作夥伴留言', (await cl2('POST', `/cases/${n1}/messages`, { text: '請問護照英文姓名？' })).s, 201);
  ok('公司夥伴回覆', (await a1('POST', `/cases/${n1}/messages`, { text: 'TEST ONE' })).s, 201);
  ok('雙方看到同一段對話', [(await cl2('GET', `/cases/${n1}/messages`)).d.items.map((m) => [m.text, m.me]), (await a1('GET', `/cases/${n1}/messages`)).d.items.length], [[['請問護照英文姓名？', true], ['TEST ONE', false]], 2]);
  ok('留言通知對方且不含內容', (await a1('GET', '/notices')).d.items.some((x) => x.title.startsWith('新留言') && !x.body.includes('護照')));
  ok('別人看不到留言', (await a2('GET', `/cases/${n1}/messages`)).s, 404);
  ok('公司夥伴不能回填保單資料', (await a1('POST', `/cases/${n1}/policy`, { policyNo: 'X' })).s, 403);
  const st = async () => (await adm('GET', `/cases/${n1}`)).d.case, has = async (who, t) => (await who('GET', '/notices')).d.items.some((x) => x.case_id === n1 && x.title.startsWith(t));
  ok('合作夥伴可先填保單號碼，不影響進度', [(await cl2('POST', `/cases/${n1}/policy`, { policyNo: 'PN-9' })).s, (await st()).status], [200, 'processing']);
  ok('保費不能空白或為零', (await cl2('POST', `/cases/${n1}/policy`, { premium: 0 })).s, 400);
  ok('填保費後改為待繳費', [(await cl2('POST', `/cases/${n1}/policy`, { premium: 800 })).d.status, (await st()).status, (await st()).premium, (await st()).policy_no], ['unpaid', 'unpaid', 800, 'PN-9']);
  ok('公司夥伴收到待繳費通知', await has(a1, '待繳費'));
  ok('沒有收據不能確認', (await cl2('POST', `/cases/${n1}/payment`, { action: 'confirm' })).s, 409);
  await upDoc(cl2, n1, '繳費收據'); ok('合作夥伴上傳收據不算繳費', (await st()).status, 'unpaid');
  ok('公司夥伴上傳收據', [(await upDoc(a1, n1, '繳費收據')).d.status, (await st()).status], ['paid', 'paid']); ok('合作夥伴收到繳費通知', await has(cl2, '已繳費，請確認'));
  ok('公司夥伴不能自己確認', (await a1('POST', `/cases/${n1}/payment`, { action: 'confirm' })).s, 403); ok('別的合作夥伴不能確認', (await cl('POST', `/cases/${n1}/payment`, { action: 'confirm' })).s, 404);
  ok('退回收據要寫原因', (await cl2('POST', `/cases/${n1}/payment`, { action: 'return' })).s, 400);
  await cl2('POST', `/cases/${n1}/payment`, { action: 'return', note: '金額看不清楚' }); ok('退回後回到待繳費', [(await st()).status, await has(a1, '收據需要更正')], ['unpaid', true]);
  await upDoc(a1, n1, '繳費收據'); await cl2('POST', `/cases/${n1}/policy`, { premium: 1 }); ok('繳費後合作夥伴不能改保費', (await st()).premium, 800);
  ok('合作夥伴確認繳費', [(await cl2('POST', `/cases/${n1}/payment`, { action: 'confirm' })).d.status, await has(adm, '已確認繳費')], ['confirmed', true]);
  ok('合作夥伴不能完成案件', (await cl2('POST', `/cases/${n1}/status`, { status: 'completed' })).s, 403);
  ok('繳費階段可篩選', (await adm('GET', '/cases?status=payment')).d.items.map((x) => x.id), [n1]);
  { const n5 = (await a1('POST', '/cases', travel())).d.id; await adm('POST', `/cases/${n5}/status`, { status: 'processing' }); ok('沒有要保書不能填保費', (await adm('POST', `/cases/${n5}/policy`, { premium: 5 })).s, 409); await adm('POST', `/cases/${n5}/status`, { status: 'cancelled' }); }
  await adm('POST', `/cases/${n1}/assign`, { partnerId: p1 });
  ok('改派後新的人看不到先前對話', (await cl('GET', `/cases/${n1}/messages`)).d.items.length, 0);
  ok('原本的人不能再留言或下載', [(await cl2('POST', `/cases/${n1}/messages`, { text: 'x' })).s, (await cl2('GET', `/cases/${n1}/docs/${dd.d.id}`)).s], [404, 404]);
  const bt = travel(); Object.assign(bt.insured[0], { sumInsured: '自訂／待確認', amount: '1200', beneficiary: '指定受益人', ben: { rel: '配偶', name: '受益人', contact: '2' } });
  ok('指定地址要填完整', (await a1('POST', '/cases', bt)).s, 400);
  Object.assign(bt.insured[0].ben, { address: '某路 1 號', phone: '0911222333' }); const bc = await a1('POST', '/cases', bt);
  ok('保存保額與受益人', (({ amount, ben }) => [amount, ben.name, ben.phone])((await a1('GET', `/cases/${bc.d.id}`)).d.data.insured[0]), [1200, '受益人', '0911222333']);
}
const yr = plus(0).slice(0, 4), numOf = async (x) => (await adm('GET', `/cases/${x}`)).d.case.serial_no;
ok('完成後自動編號', [await numOf(c1), (await adm('GET', `/cases/${c1}`)).d.case.policy_no], [`NS${yr}001`, 'TEST-001']);
{ const rest = many.slice(1).map((r) => r.d.id);
  for (const st of ['reviewing', 'processing']) await Promise.all(rest.map((x) => adm('POST', `/cases/${x}/status`, { status: st, partnerId: st === 'processing' && x === rest[0] ? p2 : '' })));
  ok('送出投保作業時一起指派', (await cl2('GET', `/cases/${rest[0]}`)).s, 200);
  ok('未完成前沒有沐川編號', await numOf(rest[0]), null);
  for (const x of rest) await settle(x, 0 + 1);
  await Promise.all(rest.map((x) => adm('POST', `/cases/${x}/status`, { status: 'completed' })));
  ok('同時完成編號連續不重複', (await Promise.all(rest.map(numOf))).sort(), [2, 3, 4].map((i) => `NS${yr}00${i}`));
  ok('可用編號搜尋', (await adm('GET', `/cases?q=ns${yr}003`)).d.total, 1);
  ok('業務員不能登錄保單資料', (await a1('POST', `/cases/${rest[0]}/policy`, { policyNo: 'X' })).s, 403);
  await adm('POST', `/cases/${rest[0]}/policy`, { policyNo: 'LATER-1', premium: '' }); ok('之後再登錄保險公司保單號碼', (await a1('GET', `/cases/${rest[0]}`)).d.case.policy_no, 'LATER-1'); }
const mineN = await seen(a1), cliN = await seen(cl);
ok('補件通知含原因', mineN.some((x) => x.title.startsWith('需要補件') && x.body.includes('缺英文姓名')));
ok('合作夥伴收到完成通知', cliN.some((x) => x.title.startsWith('案件已完成') && x.body.includes(`NS${yr}001`)), true);
ok('合作夥伴只收到自己案件的通知', cliN.every((x) => x.case_id && !many.slice(1).some((m) => m.d.id === x.case_id)));
await cl('POST', '/notices/read', { upTo: cliN[0].id });
ok('已讀後歸零，不影響別人', [(await cl('GET', '/counts')).d.unread, (await a1('GET', '/counts')).d.unread > 0], [0, true]);
if (process.env.STUB) {
  await new Promise((r) => setTimeout(r, 1500));
  const log = await (await fetch('http://localhost:9999/log')).json(), got = log.filter((x) => x.url === '/push/a1'), key = (await a1('GET', '/push/key')).d.key;
  const S = crypto.subtle, hk = async (salt, ikm, info, n) => Buffer.from(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await S.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const read = async (x) => { const b = Buffer.from(x.b, 'base64'), salt = b.subarray(0, 16), srv = b.subarray(21, 86), ct = b.subarray(86);
    const sec = Buffer.from(await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', srv, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, dev.k.privateKey, 256));
    const ikm = await hk(dev.auth, sec, Buffer.concat([Buffer.from('WebPush: info\0'), dev.pub, srv]), 32), cek = await hk(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), iv = await hk(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
    return JSON.parse(Buffer.from(await S.decrypt({ name: 'AES-GCM', iv }, await S.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct)).toString().replace(/\x02$/, '')); };
  const msgs = await Promise.all(got.map(read)), m = msgs.find((x) => x.title.startsWith('需要補件'));
  ok('手機能解開推播內容', [m.body, m.url], ['請登入查看需要補充的資料。', `/#/case/${c1}`]);
  ok('推播不含原因與個資', !JSON.stringify(msgs).match(/缺英文姓名|測試1|A1000/));
  const [, tk] = /t=([^,]+)/.exec(got[0].h.authorization), [h, p, g] = tk.split('.');
  ok('推播簽章正確', await S.verify({ name: 'ECDSA', hash: 'SHA-256' }, await S.importKey('raw', Buffer.from(key, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']), Buffer.from(g, 'base64url'), Buffer.from(`${h}.${p}`)));
  ok('失效的裝置自動移除', (await a1('GET', '/notices')).d.devices, 1);
  const mails = log.filter((x) => x.url === '/mail').map((x) => JSON.parse(Buffer.from(x.b, 'base64')));
  ok('核准結果寄到 Email', mails.some((x) => x.to[0] === 'a1@example.com' && x.subject.includes('帳號已核准')));
  ok('合作夥伴收到 Email', mails.some((x) => x.to[0] === 'c@example.com' && x.subject.includes('收到新報件')));
  ok('通知信不含原因與個資', !JSON.stringify(mails).match(/缺英文姓名|測試1|A1000/));
}
const ov = (await adm('GET', '/overview')).d;
ok('總覽保費正確', [ov.done.n, ov.done.premium, ov.byStatus.submitted], [4, 1203, 4]);
ok('側欄件數依角色區分', [(await adm('GET', '/counts')).d.total, (await a2('GET', '/counts')).d.total, (await cl('GET', '/counts')).d.total, (await a2('GET', '/counts')).d.pending], [11, 1, 2, 0]);
ok('業務總覽只算自己', (await a2('GET', '/overview')).d.done.n, 0);

if (process.env.STUB) {
  const fl = (await a1('GET', '/flights?airport=KHH')).d;
  ok('TDX 解析（模擬來源）', [fl.items[0].no, fl.items[0].place, fl.items[0].terminal], ['BR198', 'NRT', '2']);
  const fa = (await a1('GET', `/fares?to=NRT&month=${plus(30).slice(0, 7)}`)).d; ok('票價解析（模擬來源）', [fa.currency, fa.items[0].price], ['TWD', 5200]);
} else ok('未設定金鑰時不顯示假資料', (await a1('GET', '/flights?airport=KHH')).d.configured, false);
{ // 桃園官方檔格式：Big5 位元組、共掛合併、時間區間
  const { parseTaoyuan } = await import('../src/travel.js');
  const x = [0xaa, 0xf8, 0xba, 0x61], row = (air, no, plan, st, ac) => [...Buffer.from(`2,D,${air},`), ...x, ...Buffer.from(`,${no}, C7,2026/12/24,${plan}:00,2026/12/24,23:08:56,SEA,Seattle,`), ...x, ...Buffer.from(`,${st},${ac},,,,,19\n`)];
  const r = parseTaoyuan(new Uint8Array([...row('BR', '  24', '23:00', 'DEPARTED', 'B787-10'), ...row('TG', '6240', '23:00', 'DEPARTED', ''), ...row('BR', '1', '02:00', 'ON TIME', 'A330')]).buffer, '2026-12-24T22:00', '2026-12-25T22:00').Departure;
  ok('桃園官方檔解析', [r.length, r[0].no, r[0].airline, r[0].share, r[0].act, r[0].gate], [1, 'BR24', '長榮', ['TG6240'], '2026-12-24T23:08', 'C7']);
}

const u2 = us.find((u) => u.email === 'a2@example.com').id;
const rs = (await adm('POST', `/admin/users/${u2}/reset`)).d.url.split('/').pop();
ok('重設密碼', (await client()('POST', '/reset', { token: rs, password: 'new-agent-password' })).s, 200);
ok('重設後舊登入失效', (await a2('GET', '/cases')).s, 401);
await a2('POST', '/login', { email: 'a2@example.com', password: 'new-agent-password' });
{ const act = (await adm('GET', '/admin/settings')).d.partners; await adm('POST', '/admin/settings', { partnerId: '' });
    const n4 = (await a1('POST', '/cases', travel())).d.id, dflt = (await adm('GET', `/cases/${n4}`)).d.autoPartner; ok('沒設定時，只有一位合作夥伴才預設送出', dflt, act.length === 1 ? act[0].id : '');
    const off = act.filter((x) => x.id !== p2); for (const x of off) await adm('POST', `/admin/users/${x.id}/disable`);
    ok('已送件可直接審核通過', (await adm('POST', `/cases/${n4}/status`, { status: 'processing' })).s, 200); ok('唯一的合作夥伴自動收到', (await cl2('GET', `/cases/${n4}`)).s, 200);
    for (const x of off) await adm('POST', `/admin/users/${x.id}/enable`); }
await adm('POST', `/admin/users/${u2}/disable`);
ok('停用後立即失效', (await a2('GET', '/cases')).s, 401);
const t = client(); let last; for (let i = 0; i < 10; i++) last = await t('POST', '/login', { email: 'nobody@example.com', password: 'x' });
ok('連續錯誤登入被限制', last.s, 429);
console.log(`\n全部通過：${n} 項`);
