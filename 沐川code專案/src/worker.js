// 沐川報件系統 API（Cloudflare Workers + D1）
import { SCHEMA } from './schema.js';
import { validateCase, twId, STATUS, FLOW, PAYMENT } from './rules.js';
import { NOTICE_VERSION } from './notice.js';
import { notify, sendMail, mailReady, vapid, pushHostOk } from './notify.js';
import { flights, fares, sourceStatus } from './travel.js';

const SESSION_HOURS = 12;
const PBKDF2_ITER = 100000; // Cloudflare Workers 的上限
const enc = new TextEncoder();
const dec = new TextDecoder();

class Err extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const need = (cond, status, message) => { if (!cond) throw new Err(status, message); };
const now = () => new Date().toISOString();
const later = (ms) => new Date(Date.now() + ms).toISOString();
const taipeiDate = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 200;

/* ---------- 編碼、雜湊、加密 ---------- */
const b64 = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randomToken = () => b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' }[c]));
const sha = async (s) => b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
async function sameText(a, b) { return sameBytes(unb64(await sha(a)), unb64(await sha(b))); }

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITER}$${b64(salt)}$${b64(await derive(password, salt, PBKDF2_ITER))}`;
}
async function checkPassword(password, stored) {
  const [, iter, salt, hash] = String(stored || '').split('$');
  // 帳號不存在時也做一次運算，避免從回應時間猜出帳號
  const got = await derive(password, salt ? unb64(salt) : new Uint8Array(16), Number(iter) || PBKDF2_ITER);
  return !!hash && sameBytes(got, unb64(hash));
}
function passwordRule(p, min) {
  need(typeof p === 'string' && p.length >= min && p.length <= 200, 400, `密碼至少 ${min} 個字元。`);
}

async function dataKey(env) {
  need((env.DATA_KEY || '').length >= 32, 503, '系統尚未設定資料加密金鑰（DATA_KEY），暫時無法存取案件內容。');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(env.DATA_KEY)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
// aad 綁定資料列 id，密文不能搬到別的案件使用
async function seal(env, bytes, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, await dataKey(env), bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}
async function unseal(env, blob, aad) {
  const b = new Uint8Array(blob);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: enc.encode(aad) }, await dataKey(env), b.slice(12)));
  } catch (e) {
    if (e instanceof Err) throw e;
    throw new Err(500, '案件內容無法解密，請確認 DATA_KEY 沒有被更換。');
  }
}
const sealJson = (env, o, id) => seal(env, enc.encode(JSON.stringify(o)), id);
const openJson = async (env, blob, id) => JSON.parse(dec.decode(await unseal(env, blob, id)));

const box = (c) => ({ seal: (o) => sealJson(c.env, o, 'config:vapid'), open: (b) => openJson(c.env, b, 'config:vapid') });
const tell = (c, to, msg) => notify(c, box(c), to, msg);

/* ---------- 回應與請求 ---------- */
const json = (data, status = 200, headers = {}) => new Response(typeof data === 'string' ? data : JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});
async function body(req, limit = 400000) {
  need((req.headers.get('Content-Type') || '').includes('application/json'), 415, '請使用 JSON 格式。');
  const text = await req.text();
  need(text.length <= limit, 413, '資料量過大。');
  let o;
  try { o = JSON.parse(text); } catch { throw new Err(400, '資料格式錯誤。'); }
  need(o && typeof o === 'object' && !Array.isArray(o), 400, '資料格式錯誤。');
  return o;
}

let ready;
function ensureSchema(env) {
  ready ??= env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((e) => { ready = undefined; throw e; });
  return ready;
}

/* ---------- 工作階段、權限、紀錄 ---------- */
const publicUser = (u) => ({ id: u.id, role: u.role, name: u.name, email: u.email, phone: u.phone, businessCode: u.business_code });

async function currentUser(c) {
  const m = /(?:^|;\s*)mc_session=([\w-]+)/.exec(c.req.headers.get('Cookie') || '');
  if (!m) return null;
  return c.db.prepare(`SELECT u.* FROM mc_sessions s JOIN mc_users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`).bind(await sha(m[1]), now()).first();
}
const cookie = (c, token, maxAge) =>
  `mc_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${c.url.protocol === 'https:' ? '; Secure' : ''}`;
async function startSession(c, user) {
  const token = randomToken();
  await c.db.batch([
    c.db.prepare('DELETE FROM mc_sessions WHERE expires_at < ?').bind(now()),
    c.db.prepare('INSERT INTO mc_sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').bind(await sha(token), user.id, later(SESSION_HOURS * 3600e3)),
    c.db.prepare('UPDATE mc_users SET last_login_at = ? WHERE id = ?').bind(now(), user.id),
  ]);
  return { 'Set-Cookie': cookie(c, token, SESSION_HOURS * 3600) };
}
const audit = (c, action, target = '', actor = c.user?.id ?? null) =>
  c.db.prepare('INSERT INTO mc_audit (actor_id, action, target, ip, at) VALUES (?,?,?,?,?)').bind(actor, action, target, c.ip, now());

async function throttle(c, key, max) {
  const since = later(-15 * 60e3);
  await c.db.prepare('DELETE FROM mc_attempts WHERE at < ?').bind(since).run();
  const r = await c.db.prepare('SELECT COUNT(*) n FROM mc_attempts WHERE key = ?').bind(key).first();
  need(r.n < max, 429, '嘗試次數過多，請 15 分鐘後再試。');
  await c.db.prepare('INSERT INTO mc_attempts (key, at) VALUES (?,?)').bind(key, now()).run();
}
const role = (...roles) => (c) => {
  need(c.user, 401, '請先登入。');
  need(roles.includes(c.user.role), 403, '你沒有這項權限。');
};
const isUnique = (e) => /UNIQUE/i.test(String(e?.message));

/* ---------- 帳號 ---------- */
async function setupState(c) {
  const a = await c.db.prepare("SELECT 1 x FROM mc_users WHERE role = 'admin'").first();
  return json({ needsSetup: !a, secretReady: !!c.env.ADMIN_INIT_SECRET, dataKeyReady: (c.env.DATA_KEY || '').length >= 32 });
}
async function setup(c) {
  await throttle(c, `setup:${c.ip}`, 6);
  const b = await body(c.req);
  need(c.env.ADMIN_INIT_SECRET, 503, '尚未在 Cloudflare 設定 ADMIN_INIT_SECRET。');
  need(await sameText(str(b.secret, 500), c.env.ADMIN_INIT_SECRET), 403, '初始化憑證不正確。');
  const name = str(b.name, 50), email = str(b.email).toLowerCase();
  need(name && emailOk(email), 400, '請填寫姓名和正確的 Email。');
  passwordRule(b.password, 14);
  const id = crypto.randomUUID();
  // 單一語句確保只會有第一位公司負責人
  const r = await c.db.prepare(`INSERT INTO mc_users (id, role, name, email, phone, pw_hash, status, business_code, created_at)
    SELECT ?, 'admin', ?, ?, '', ?, 'active', '001', ? WHERE NOT EXISTS (SELECT 1 FROM mc_users WHERE role = 'admin')`)
    .bind(id, name, email, await hashPassword(b.password), now()).run();
  need(r.meta.changes === 1, 409, '公司負責人已建立，不能重複初始化。');
  await audit(c, '建立公司負責人', email, id).run();
  return json({ ok: true });
}
async function register(c) {
  await throttle(c, `reg:${c.ip}`, 8);
  const b = await body(c.req);
  const name = str(b.name, 50), email = str(b.email).toLowerCase(), phone = str(b.phone, 30);
  need(name && emailOk(email) && /^[\d+()\-\s]{8,20}$/.test(phone), 400, '請填寫姓名、正確的 Email 和手機。');
  need(b.consent === true, 400, '請先同意資料使用說明。');
  passwordRule(b.password, 12);
  need(['agent', 'client'].includes(b.role), 400, '請選擇申請身分。');
  const id = crypto.randomUUID();
  const hash = await hashPassword(b.password);
  try {
    await c.db.prepare("INSERT INTO mc_users (id, role, name, email, phone, pw_hash, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)")
      .bind(id, b.role, name, email, phone, hash, now()).run();
    await audit(c, '申請帳號', email, id).run();
    await tell(c, 'admin', { title: `有新的${b.role === 'client' ? '合作夥伴' : '公司夥伴'}帳號申請`, text: '請到「帳號管理」審核。' });
  } catch (e) { if (!isUnique(e)) throw e; } // 不透露 Email 是否已註冊
  return json({ message: `申請已送出，通常一天內完成審核。公司負責人核准後就能登入。${mailReady(c.env) ? '審核結果會寄到你的 Email。' : ''}` });
}
async function login(c) {
  const b = await body(c.req);
  const email = str(b.email).toLowerCase();
  await throttle(c, `ip:${c.ip}`, 40);
  await throttle(c, `login:${email}|${c.ip}`, 8);
  const u = await c.db.prepare('SELECT * FROM mc_users WHERE email = ?').bind(email).first();
  const ok = await checkPassword(str(b.password, 200), u?.pw_hash);
  need(u && ok, 401, 'Email 或密碼不正確。');
  need(u.status !== 'pending', 403, '帳號還在等待公司負責人核准。');
  need(u.status === 'active', 403, '帳號目前無法使用，請聯絡公司負責人。');
  const headers = await startSession(c, u);
  await c.db.prepare('DELETE FROM mc_attempts WHERE key = ?').bind(`login:${email}|${c.ip}`).run();
  await audit(c, '登入', '', u.id).run();
  return json({ user: publicUser(u) }, 200, headers);
}
async function logout(c) {
  const ep = str((await c.req.json().catch(() => ({}))).endpoint, 1000);
  if (ep && c.user) await c.db.prepare('DELETE FROM mc_push WHERE endpoint = ? AND user_id = ?').bind(ep, c.user.id).run();
  const m = /(?:^|;\s*)mc_session=([\w-]+)/.exec(c.req.headers.get('Cookie') || '');
  if (m) await c.db.prepare('DELETE FROM mc_sessions WHERE token_hash = ?').bind(await sha(m[1])).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(c, '', 0) });
}
async function changePassword(c) {
  await throttle(c, `pw:${c.user.id}`, 8);
  const b = await body(c.req);
  need(await checkPassword(str(b.current, 200), c.user.pw_hash), 403, '目前的密碼不正確。');
  passwordRule(b.password, c.user.role === 'admin' ? 14 : 12);
  await c.db.batch([
    c.db.prepare('UPDATE mc_users SET pw_hash = ? WHERE id = ?').bind(await hashPassword(b.password), c.user.id),
    c.db.prepare('DELETE FROM mc_sessions WHERE user_id = ?').bind(c.user.id),
    audit(c, '變更密碼'),
  ]);
  return json({ ok: true }, 200, await startSession(c, c.user));
}

/* ---------- 一次性連結：重設密碼 ---------- */
async function makeToken(c, kind, ref) {
  const token = randomToken();
  const hours = kind === 'reset' ? 24 : 24 * 7;
  await c.db.batch([
    // 重新產生時，舊連結立即失效
    c.db.prepare('DELETE FROM mc_tokens WHERE kind = ? AND ref_id = ?').bind(kind, ref),
    c.db.prepare('INSERT INTO mc_tokens (token_hash, kind, ref_id, attempts, expires_at) VALUES (?,?,?,0,?)').bind(await sha(token), kind, ref, later(hours * 3600e3)),
  ]);
  return { url: `${c.url.origin}/#/${kind}/${token}`, hours };
}
async function readToken(c, token, kind) {
  const t = await c.db.prepare('SELECT * FROM mc_tokens WHERE token_hash = ? AND kind = ? AND expires_at > ? AND attempts < 5')
    .bind(await sha(str(token)), kind, now()).first();
  need(t, 404, '連結無效或已過期，請向公司負責人索取新的連結。');
  return t;
}
async function acceptReset(c) {
  await throttle(c, `reset:${c.ip}`, 15);
  const b = await body(c.req);
  const t = await readToken(c, b.token, 'reset');
  const u = await c.db.prepare('SELECT * FROM mc_users WHERE id = ?').bind(t.ref_id).first();
  need(u, 404, '找不到帳號。');
  passwordRule(b.password, u.role === 'admin' ? 14 : 12);
  await c.db.batch([
    c.db.prepare('UPDATE mc_users SET pw_hash = ? WHERE id = ?').bind(await hashPassword(b.password), u.id),
    c.db.prepare('DELETE FROM mc_sessions WHERE user_id = ?').bind(u.id),
    c.db.prepare('DELETE FROM mc_tokens WHERE token_hash = ?').bind(t.token_hash),
    audit(c, '以連結重設密碼', u.email, u.id),
  ]);
  return json({ ok: true });
}

/* ---------- 案件 ---------- */
// 所有案件查詢都經過這裡：公司負責人全部、公司夥伴（agent）自己經手、合作夥伴（client）只有被指派的
function scope(user) {
  if (user.role === 'admin') return { where: '1=1', args: [] };
  return { where: user.role === 'agent' ? 'c.agent_id = ?' : 'c.client_id = ?', args: [user.id] };
}
const LIST = `c.id, c.case_no, c.product, c.status, c.title, c.subtitle, c.start_date, c.end_date, c.people_count, c.policy_no, c.premium, (SELECT no FROM mc_serials s WHERE s.case_id = c.id) AS serial_no, (SELECT name FROM mc_users p WHERE p.id = c.client_id) AS partner_name,
  c.created_at, c.updated_at, c.client_id IS NOT NULL AS client_linked, a.name AS agent_name, a.business_code AS agent_code`;

async function getCase(c, id) {
  const s = scope(c.user);
  const r = await c.db.prepare(`SELECT c.*, (SELECT no FROM mc_serials s WHERE s.case_id = c.id) AS serial_no, (SELECT name FROM mc_users p WHERE p.id = c.client_id) AS partner_name, a.name AS agent_name, a.business_code AS agent_code, a.phone AS agent_phone
    FROM mc_cases c JOIN mc_users a ON a.id = c.agent_id WHERE c.id = ? AND ${s.where}`).bind(id, ...s.args).first();
  need(r, 404, '找不到案件。');
  return r;
}
async function listCases(c) {
  const s = scope(c.user), q = c.url.searchParams;
  const where = [s.where], args = [...s.args];
  if (STATUS[q.get('status')]) { where.push('c.status = ?'); args.push(q.get('status')); }
  if (q.get('status') === 'payment') where.push(`c.status IN (${PAYMENT.map((x) => `'${x}'`)})`);
  if (['travel', 'vehicle'].includes(q.get('product'))) { where.push('c.product = ?'); args.push(q.get('product')); }
  if (c.user.role === 'admin' && q.get('agent')) { where.push('c.agent_id = ?'); args.push(str(q.get('agent'))); }
  const kw = str(q.get('q'), 40);
  if (kw) {
    where.push('(instr(lower(c.case_no), lower(?)) OR instr(c.title, ?) OR instr(lower(c.subtitle), lower(?)) OR EXISTS (SELECT 1 FROM mc_serials s WHERE s.case_id = c.id AND instr(s.no, upper(?))))');
    args.push(kw, kw, kw, kw);
  }
  const page = Math.max(1, parseInt(q.get('page'), 10) || 1), size = 20;
  const from = `FROM mc_cases c JOIN mc_users a ON a.id = c.agent_id WHERE ${where.join(' AND ')}`;
  const [items, total] = await c.db.batch([
    c.db.prepare(`SELECT ${LIST} ${from} ORDER BY c.created_at DESC LIMIT ${size} OFFSET ${(page - 1) * size}`).bind(...args),
    c.db.prepare(`SELECT COUNT(*) n ${from}`).bind(...args),
  ]);
  return json({ items: items.results, total: total.results[0].n, page, size });
}
function summary(d) {
  if (d.product === 'travel') return {
    title: d.applicant.name, subtitle: d.trip.destinations.join('、'),
    start: d.trip.start.slice(0, 10), end: d.trip.end.slice(0, 10), people: d.insured.length,
  };
  return { title: d.owner.name, subtitle: d.vehicle.plate || "新車未領牌", start: null, end: null, people: 1 };
}
const event = (c, caseId, type, from, to, note = '') =>
  c.db.prepare('INSERT INTO mc_events (case_id, actor_id, type, from_status, to_status, note, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(caseId, c.user.id, type, from, to, note, now());

/* ---------- 保戶資料：報件時保存，下次輸入證號自動帶入 ---------- */
async function idHash(env, nationalId) {
  need((env.DATA_KEY || '').length >= 32, 503, '系統尚未設定資料加密金鑰（DATA_KEY）。');
  const key = await crypto.subtle.importKey('raw', enc.encode(`people:${env.DATA_KEY}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(nationalId.toUpperCase())));
}
const KEEP = ['name', 'nationalId', 'nationality', 'gender', 'birthDate', 'phone', 'email', 'landline', 'postalCode', 'city', 'district', 'address', 'representative', 'representativeNationality', 'occupationType', 'occupation', 'englishName', 'passport', 'identity', 'nation', 'foreign'];
async function openPerson(c, r) { return openJson(c.env, r.payload, r.id); }
async function savePeople(c, d, agentId) {
  const found = new Map();
  for (const p of [...(d.insured || []), d.applicant, d.owner].filter(Boolean)) found.set(p.nationalId, { ...found.get(p.nationalId), ...Object.fromEntries(KEEP.filter((k) => p[k]).map((k) => [k, p[k]])) });
  const list = await Promise.all([...found.values()].map(async (p) => ({ p, h: await idHash(c.env, p.nationalId) })));
  const old = new Map();
  for (let i = 0; i < list.length; i += 90) {
    const part = list.slice(i, i + 90);
    const r = await c.db.prepare(`SELECT * FROM mc_people WHERE agent_id = ? AND id_hash IN (${part.map(() => '?').join(',')})`).bind(agentId, ...part.map((x) => x.h)).all();
    r.results.forEach((x) => old.set(x.id_hash, x));
  }
  const t = now(), rows = await Promise.all(list.map(async ({ p, h }) => {
    const o = old.get(h), id = o?.id || crypto.randomUUID();
    let before = {}; if (o) try { before = await openPerson(c, o); } catch { /* 舊資料打不開就以新資料為準 */ }
    return [id, agentId, h, await sealJson(c.env, { ...before, ...p }, id), t];
  }));
  const stmts = [];
  for (let i = 0; i < rows.length; i += 18) {
    const part = rows.slice(i, i + 18);
    stmts.push(c.db.prepare(`INSERT INTO mc_people (id, agent_id, id_hash, payload, updated_at) VALUES ${part.map(() => '(?,?,?,?,?)').join(',')}
      ON CONFLICT (agent_id, id_hash) DO UPDATE SET id = excluded.id, payload = excluded.payload, updated_at = excluded.updated_at`).bind(...part.flat()));
  }
  if (stmts.length) await c.db.batch(stmts);
}
async function lookupPerson(c) {
  const id = str((await body(c.req)).nationalId, 20).toUpperCase();
  need(/^[A-Z0-9]{8,20}$/.test(id), 400, '證號格式不正確。');
  await throttle(c, `person:${c.user.id}`, 150);
  const h = await idHash(c.env, id), all = c.user.role === 'admin';
  // 公司夥伴只能帶出自己經手過的保戶
  const r = await c.db.prepare(`SELECT * FROM mc_people WHERE id_hash = ? ${all ? '' : 'AND agent_id = ?'} ORDER BY updated_at DESC LIMIT 1`).bind(...(all ? [h] : [h, c.user.id])).first();
  if (!r) return json({ found: false });
  await audit(c, '帶入保戶資料', mask(id)).run();
  return json({ found: true, person: await openPerson(c, r), updatedAt: r.updated_at });
}
async function listPeople(c) {
  const all = c.user.role === 'admin', page = Math.max(1, parseInt(c.url.searchParams.get('page'), 10) || 1), size = 30;
  const w = all ? '1=1' : 'p.agent_id = ?', a = all ? [] : [c.user.id];
  const [rows, n] = await c.db.batch([
    c.db.prepare(`SELECT p.*, u.name AS agent_name, u.business_code AS agent_code FROM mc_people p JOIN mc_users u ON u.id = p.agent_id WHERE ${w} ORDER BY p.updated_at DESC LIMIT ${size} OFFSET ${(page - 1) * size}`).bind(...a),
    c.db.prepare(`SELECT COUNT(*) n FROM mc_people p WHERE ${w}`).bind(...a),
  ]);
  const items = await Promise.all(rows.results.map(async (r) => { const p = await openPerson(c, r); return { id: r.id, name: p.name, nationalId: mask(p.nationalId), phone: p.phone || '', updated_at: r.updated_at, agent_name: r.agent_name, agent_code: r.agent_code }; }));
  return json({ items, total: n.results[0].n, page, size });
}
async function deletePerson(c, id) {
  const all = c.user.role === 'admin';
  const r = await c.db.prepare(`DELETE FROM mc_people WHERE id = ? ${all ? '' : 'AND agent_id = ?'}`).bind(...(all ? [id] : [id, c.user.id])).run();
  need(r.meta.changes === 1, 404, '找不到這筆保戶資料。');
  await audit(c, '刪除保戶資料', id.slice(0, 8)).run();
  return json({ ok: true });
}

async function createCase(c) {
  const d = validateCase(await body(c.req), taipeiDate());
  d.notice = { version: NOTICE_VERSION, at: now(), by: c.user.name }; // 告知與同意的紀錄
  const id = crypto.randomUUID(), m = summary(d), day = taipeiDate(), t = now();
  const payload = await sealJson(c.env, d, id), auto = await autoPartner(c), to = auto?.when === 'submit' ? auto : null;
  const res = await c.db.batch([
    // 流水號在同一語句產生，同時送件也不會重複
    c.db.prepare(`INSERT INTO mc_cases (id, case_no, case_date, product, agent_id, client_id, status, title, subtitle, start_date, end_date, people_count, payload, created_at, updated_at)
      SELECT ?, 'NS' || replace(?, '-', '') || '-' || printf('%03d', (SELECT COUNT(*) + 1 FROM mc_cases WHERE case_date = ?)), ?, ?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, ?, ?
      RETURNING case_no`).bind(id, day, day, day, d.product, c.user.id, to?.id ?? null, m.title, m.subtitle, m.start, m.end, m.people, payload, t, t),
    event(c, id, 'create', null, 'submitted'),
    audit(c, '新增案件', id),
  ]);
  await keepPeople(c, d);
  const caseNo = res[0].results[0].case_no;
  await tell(c, 'admin', { title: `新案件 ${caseNo}`, text: `${c.user.name}送出${PRODUCT[d.product]}，等待審核。`, caseId: id });
  if (to) await tell(c, [to.id], received({ case_no: caseNo, id }));
  return json({ id, caseNo }, 201);
}
const PRODUCT = { travel: '旅遊保險', vehicle: '汽機車保險' };
const mask = (v) => (v ? v.slice(0, 2) + '•'.repeat(Math.max(0, v.length - 5)) + v.slice(-3) : v);
async function caseDetail(c, id) {
  const r = await getCase(c, id);
  const data = await openJson(c.env, r.payload, r.id);
  const [events, files, docs] = await c.db.batch([
    c.db.prepare(`SELECT e.type, e.from_status, e.to_status, e.note, e.created_at, u.name AS actor, u.role AS actor_role
      FROM mc_events e JOIN mc_users u ON u.id = e.actor_id WHERE e.case_id = ? ${c.user.role === 'client' ? "AND e.type <> 'memo'" : ''} ORDER BY e.id DESC`).bind(id),
    c.db.prepare('SELECT id, name, size, created_at FROM mc_files WHERE case_id = ? ORDER BY created_at').bind(id),
    c.db.prepare('SELECT d.id, d.kind, d.name, d.size, d.created_at, d.uploader_id, u.name AS uploader FROM mc_docs d JOIN mc_users u ON u.id = d.uploader_id WHERE d.case_id = ? ORDER BY d.created_at').bind(id),
  ]);
  if (c.user.role !== 'agent') await audit(c, '查看案件個資', r.case_no).run();
  const { payload, agent_id, client_id, ...pub } = r;
  return json({ case: { ...pub, client_linked: !!client_id, partner_id: c.user.role === 'admin' ? client_id : undefined, mine: agent_id === c.user.id }, data, events: events.results, files: files.results, docs: docs.results.map(({ uploader_id, ...x }) => ({ ...x, mine: uploader_id === c.user.id || c.user.role === 'admin' })), autoPartner: c.user.role === 'admin' ? (await autoPartner(c))?.id || '' : undefined,
    next: c.user.role === 'admin' ? FLOW[r.status] : [],
    partners: c.user.role === 'admin' ? (await c.db.prepare("SELECT id, name FROM mc_users WHERE role = 'client' AND status = 'active' ORDER BY name LIMIT 200").all()).results : undefined });
}
// 保存保戶資料失敗不影響已送出的案件
async function keepPeople(c, d) { try { await savePeople(c, d, c.user.id); } catch (e) { console.error('people', e); } }
async function updateCase(c, id) {
  const r = await getCase(c, id);
  need(r.agent_id === c.user.id, 403, '只有經手的公司夥伴可以修改內容。');
  need(['submitted', 'need_info'].includes(r.status), 409, '案件已進入處理，不能再修改。需要更正請聯絡公司負責人。');
  const d = validateCase(await body(c.req), taipeiDate());
  need(d.product === r.product, 400, '不能變更險種，請另開新案件。');
  d.notice = { version: NOTICE_VERSION, at: now(), by: c.user.name };
  const m = summary(d);
  const res = await c.db.prepare(`UPDATE mc_cases SET status = 'submitted', title = ?, subtitle = ?, start_date = ?, end_date = ?, people_count = ?, payload = ?, updated_at = ?
    WHERE id = ? AND status = ?`).bind(m.title, m.subtitle, m.start, m.end, m.people, await sealJson(c.env, d, id), now(), id, r.status).run();
  need(res.meta.changes === 1, 409, '案件狀態剛剛有變動，請重新整理。');
  await event(c, id, 'edit', r.status, 'submitted', r.status === 'need_info' ? '已補件' : '更新內容').run();
  await keepPeople(c, d);
  if (r.status === 'need_info') await tell(c, 'admin', { title: `已補件 ${r.case_no}`, text: `${c.user.name}已完成補件，請繼續審核。`, caseId: id });
  if (r.client_id) await tell(c, [r.client_id], { title: `報件資料已更新 ${r.case_no}`, text: '請登入查看最新內容。', caseId: id });
  return json({ id, caseNo: r.case_no });
}
async function changeStatus(c, id) {
  const r = await getCase(c, id), b = await body(c.req);
  const to = str(b.status), note = str(b.note, 500);
  if (c.user.role === 'agent') {
    need(to === 'cancelled' && ['submitted', 'need_info'].includes(r.status), 403, '這個階段不能取消，請聯絡公司負責人。');
  } else need(FLOW[r.status].includes(to), 409, `不能從「${STATUS[r.status]}」改為「${STATUS[to] || to}」。`);
  need(!['need_info', 'rejected'].includes(to) || note, 400, '請寫明原因，公司夥伴和合作夥伴都會看到。');
  let policy = r.policy_no, premium = r.premium;
  if (to === 'completed') {
    const p = policyInput(b); policy = p.policy || policy; premium = p.premium ?? premium; // 沒有重填就保留原本的內容
  }
  // 送出投保作業時可以同時指派合作夥伴
  // 沒有特別指定時，自動送給固定的合作夥伴
  const partner = to !== 'processing' ? null : b.partnerId ? await partnerOf(c, str(b.partnerId, 40)) : b.partnerId === undefined && !r.client_id ? await autoPartner(c) : null, clientId = partner?.id ?? r.client_id;
  const year = taipeiDate().slice(0, 4);
  const [res, serial] = await c.db.batch([
    c.db.prepare('UPDATE mc_cases SET status = ?, policy_no = ?, premium = ?, client_id = ?, updated_at = ? WHERE id = ? AND status = ?').bind(to, policy, premium, clientId, now(), id, r.status),
    // 完成時自動取得沐川編號：NS＋年份＋序號。與狀態變更在同一筆交易，不會重複或跳號
    c.db.prepare(`INSERT INTO mc_serials (case_id, year, n, no) SELECT ?1, ?2, m.n, 'NS' || ?2 || printf('%03d', m.n)
      FROM (SELECT COALESCE(MAX(n), 0) + 1 AS n FROM mc_serials WHERE year = ?2) m
      WHERE EXISTS (SELECT 1 FROM mc_cases WHERE id = ?1 AND status = 'completed') AND NOT EXISTS (SELECT 1 FROM mc_serials WHERE case_id = ?1) RETURNING no`).bind(id, year),
  ]);
  need(res.meta.changes === 1, 409, '案件狀態剛剛有變動，請重新整理。');
  await c.db.batch([event(c, id, 'status', r.status, to, note), audit(c, `狀態改為${STATUS[to]}`, r.case_no)]);
  const no = serial.results[0]?.no;
  const [title, text] = { reviewing: ['開始審核', '案件已進入審核。'], need_info: ['需要補件', '請登入查看需要補充的資料。'], processing: ['進入投保作業', '審核已通過，正在辦理投保。'], completed: ['案件已完成', `投保與繳費都已確認，沐川編號 ${no}。`], rejected: ['案件已退件', '請登入查看退件原因。'], cancelled: ['案件已取消', '這筆案件已取消。'] }[to] || [STATUS[to], ''];
  const msg = { title: `${title} ${r.case_no}`, text, detail: note, caseId: id };
  if (partner && partner.id !== r.client_id) { await audit(c, `指派給${partner.name}`, r.case_no).run(); await tell(c, [partner.id], received(r)); await tell(c, [r.agent_id], msg); }
  else await tell(c, [r.agent_id, clientId].filter(Boolean), msg);
  if (c.user.role === 'agent') await tell(c, 'admin', msg);
  return json({ ok: true, serialNo: no });
}
function policyInput(b) {
  const premium = b.premium === '' || b.premium == null ? null : Number(b.premium);
  need(premium === null || (Number.isInteger(premium) && premium >= 0 && premium < 1e9), 400, '保費請填整數金額。');
  return { policy: str(b.policyNo, 40) || null, premium };
}
async function setPolicy(c, id) {
  const r = await getCase(c, id), p = policyInput(await body(c.req)), locked = ['paid', 'confirmed', 'completed'].includes(r.status);
  need(['processing', 'completed', ...PAYMENT].includes(r.status), 409, '審核通過後才能填寫保費與保單號碼。');
  const policy = p.policy || r.policy_no, premium = locked && c.user.role !== 'admin' ? r.premium : p.premium ?? r.premium; // 繳費後，保費只有公司負責人能更正
  need(p.policy || p.premium, 400, '請填寫保費或保單號碼。');
  const bill = r.status === 'processing' && p.premium > 0;
  if (bill) need(await c.db.prepare("SELECT 1 x FROM mc_docs WHERE case_id = ? AND kind = '要保書' LIMIT 1").bind(id).first(), 409, '請先上傳要保書，再填寫保費。');
  const res = await c.db.prepare('UPDATE mc_cases SET policy_no = ?, premium = ?, status = ?, updated_at = ? WHERE id = ? AND status = ?').bind(policy, premium, bill ? 'unpaid' : r.status, now(), id, r.status).run();
  need(res.meta.changes === 1, 409, '案件狀態剛剛有變動，請重新整理。');
  const what = [premium !== r.premium && `保費 ${premium} 元`, policy !== r.policy_no && `保單號碼 ${policy}`].filter(Boolean).join('，');
  await c.db.batch([audit(c, bill ? '填寫保費，待繳費' : '更新保單資料', r.case_no), ...(what ? [event(c, id, 'policy', null, null, what)] : []), ...(bill ? [event(c, id, 'status', r.status, 'unpaid')] : [])]);
  if (bill) await tell(c, [r.agent_id], { title: `待繳費 ${r.case_no}`, text: '保費已確認。繳費後，請登入上傳繳費收據。', caseId: id });
  else { const msg = { title: `保單資料已更新 ${r.case_no}`, text: `${c.user.name}更新了保單資料。`, caseId: id }; await tell(c, others(c, r), msg); if (c.user.role !== 'admin') await tell(c, 'admin', msg); }
  return json({ ok: true, status: bill ? 'unpaid' : r.status });
}
// 合作夥伴確認收據；有問題時退回待繳費
async function confirmPayment(c, id) {
  need(c.user.role !== 'agent', 403, '繳費由合作夥伴確認。');
  const r = await getCase(c, id), b = await body(c.req), back = b.action === 'return', note = str(b.note, 500), to = back ? 'unpaid' : 'confirmed';
  need(r.status === 'paid', 409, '公司夥伴上傳收據後才能確認。'); need(!back || note, 400, '請寫明收據的問題。');
  const res = await c.db.prepare("UPDATE mc_cases SET status = ?, updated_at = ? WHERE id = ? AND status = 'paid'").bind(to, now(), id).run();
  need(res.meta.changes === 1, 409, '案件狀態剛剛有變動，請重新整理。');
  await c.db.batch([event(c, id, 'status', 'paid', to, note), audit(c, back ? '退回收據' : '確認繳費', r.case_no)]);
  if (back) await tell(c, [r.agent_id], { title: `收據需要更正 ${r.case_no}`, text: '請登入查看原因，並重新上傳收據。', detail: note, caseId: id });
  else await tell(c, 'admin', { title: `已確認繳費 ${r.case_no}`, text: '合作夥伴已確認繳費，可以完成案件。', caseId: id });
  return json({ ok: true, status: to });
}
async function addMemo(c, id) {
  await getCase(c, id);
  const note = str((await body(c.req)).note, 500);
  need(note, 400, '請輸入內容。');
  await event(c, id, 'memo', null, null, note).run();
  return json({ ok: true }, 201);
}
// 固定合作夥伴：設定後，報件會自動送到這個帳號，不必逐件指派
async function autoPartner(c) {
  const r = await c.db.prepare("SELECT value FROM mc_config WHERE key = 'auto_partner'").first();
  if (!r) { // 還沒設定時，只有一位合作夥伴就送給他；有兩位以上則由公司負責人選擇
    const { results: p } = await c.db.prepare("SELECT id, name FROM mc_users WHERE role = 'client' AND status = 'active' LIMIT 2").all();
    return p.length === 1 ? { ...p[0], when: 'approve', byDefault: true } : null;
  }
  const v = JSON.parse(r.value); if (v.partnerId === 'off') return null;
  const u = await c.db.prepare("SELECT id, name FROM mc_users WHERE id = ? AND role = 'client' AND status = 'active'").bind(v.partnerId).first();
  return u && { ...u, when: v.when };
}
async function getSettings(c) {
  const [a, set, p] = await Promise.all([autoPartner(c), c.db.prepare("SELECT 1 x FROM mc_config WHERE key = 'auto_partner'").first(), c.db.prepare("SELECT id, name FROM mc_users WHERE role = 'client' AND status = 'active' ORDER BY name LIMIT 200").all()]);
  return json({ partnerId: !set ? '' : a?.id || 'off', when: a?.when || 'approve', partners: p.results });
}
async function saveSettings(c) {
  const b = await body(c.req), off = b.partnerId === 'off', u = b.partnerId && !off ? await partnerOf(c, str(b.partnerId, 40)) : null, when = b.when === 'submit' ? 'submit' : 'approve';
  await c.db.batch([u || off ? c.db.prepare("INSERT INTO mc_config (key, value) VALUES ('auto_partner', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(JSON.stringify({ partnerId: off ? 'off' : u.id, when })) : c.db.prepare("DELETE FROM mc_config WHERE key = 'auto_partner'"),
    audit(c, u ? `固定合作夥伴設為${u.name}` : off ? '關閉自動送出' : '固定合作夥伴改為預設', when === 'submit' ? '送件後' : '審核通過後')]);
  return json({ ok: true });
}

/* ---------- 文件：要保書、保單 ---------- */
const PART = 1000000, DOC_MAX = 8e6, DOC_KIND = ['要保書', '保單', '繳費收據', '其他文件'];
const docMime = (b) => (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 ? 'application/pdf' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png' : null);
const others = (c, r) => [r.agent_id, r.client_id].filter((x) => x && x !== c.user.id);
async function addDoc(c, id) {
  const r = await getCase(c, id);
  need(!['rejected', 'cancelled'].includes(r.status), 409, '案件已結束，不能再上傳文件。');
  need(Number(c.req.headers.get('Content-Length') || 0) <= DOC_MAX, 413, '檔案請小於 8 MB。');
  const buf = new Uint8Array(await c.req.arrayBuffer());
  need(buf.length > 100 && buf.length <= DOC_MAX, 413, '檔案請小於 8 MB。');
  const mime = docMime(buf); need(mime, 400, '只接受 PDF、JPG 或 PNG。');
  const did = crypto.randomUUID(), head = (k) => { try { return decodeURIComponent(c.req.headers.get(k) || ''); } catch { return ''; } };
  const kind = DOC_KIND.includes(head('X-Doc-Kind')) ? head('X-Doc-Kind') : '其他文件', ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[mime];
  const name = `${str(head('X-File-Name'), 80).replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[\\/:*?"<>|\r\n]/g, '_') || kind}.${ext}`;
  const n = await c.db.prepare('SELECT COUNT(*) n FROM mc_docs WHERE case_id = ?').bind(id).first();
  need(n.n < 10, 409, '每件最多 10 份文件。');
  try {
    for (let i = 0; i * PART < buf.length; i++) await c.db.prepare('INSERT INTO mc_doc_parts (doc_id, n, data) VALUES (?,?,?)').bind(did, i, await seal(c.env, buf.subarray(i * PART, (i + 1) * PART), `${did}:${i}`)).run();
    // 內容都寫入後才建立文件紀錄，中途失敗不會留下打不開的檔案
    await c.db.batch([c.db.prepare('INSERT INTO mc_docs (id, case_id, uploader_id, kind, name, mime, size, created_at) VALUES (?,?,?,?,?,?,?,?)').bind(did, id, c.user.id, kind, name, mime, buf.length, now()), event(c, id, 'doc', null, null, `${kind}：${name}`)]);
  } catch (e) { await c.db.prepare('DELETE FROM mc_doc_parts WHERE doc_id = ?').bind(did).run(); throw e; }
  if (kind === '繳費收據' && c.user.role !== 'client') { // 上傳收據就等於回報已繳費
    const paid = await c.db.prepare("UPDATE mc_cases SET status = 'paid', updated_at = ? WHERE id = ? AND status = 'unpaid'").bind(now(), id).run();
    if (paid.meta.changes === 1) {
      await c.db.batch([event(c, id, 'status', 'unpaid', 'paid'), audit(c, '上傳收據，待確認繳費', r.case_no)]);
      await tell(c, r.client_id ? [r.client_id] : 'admin', { title: `已繳費，請確認 ${r.case_no}`, text: '公司夥伴已上傳繳費收據，請登入確認。', caseId: id });
      return json({ id: did, status: 'paid' }, 201);
    }
  }
  const msg = { title: `新文件 ${r.case_no}`, text: `${c.user.name}上傳了${kind}。`, caseId: id };
  await tell(c, others(c, r), msg); if (c.user.role !== 'admin') await tell(c, 'admin', msg);
  return json({ id: did }, 201);
}
async function docOf(c, id, did) {
  const r = await getCase(c, id), d = await c.db.prepare('SELECT * FROM mc_docs WHERE id = ? AND case_id = ?').bind(did, id).first();
  need(d, 404, '找不到文件。'); return [r, d];
}
async function readDoc(c, id, did) {
  const [r, d] = await docOf(c, id, did), out = new Uint8Array(d.size); let at = 0;
  for (let i = 0; at < d.size; i++) {
    const p = await c.db.prepare('SELECT data FROM mc_doc_parts WHERE doc_id = ? AND n = ?').bind(did, i).first();
    need(p, 500, '文件內容不完整，請重新上傳。');
    const b = await unseal(c.env, p.data, `${did}:${i}`); out.set(b, at); at += b.length;
  }
  await audit(c, `下載${d.kind}`, r.case_no).run();
  return new Response(out, { headers: { 'Content-Type': d.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(d.name)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
}
async function dropDoc(c, id, did) {
  const [r, d] = await docOf(c, id, did);
  need(c.user.role === 'admin' || d.uploader_id === c.user.id, 403, '只有上傳的人或公司負責人可以刪除。');
  await c.db.batch([c.db.prepare('DELETE FROM mc_docs WHERE id = ?').bind(did), c.db.prepare('DELETE FROM mc_doc_parts WHERE doc_id = ?').bind(did), event(c, id, 'undoc', null, null, `${d.kind}：${d.name}`), audit(c, `刪除${d.kind}`, r.case_no)]);
  return json({ ok: true });
}

/* ---------- 案件留言：公司夥伴與合作夥伴溝通 ---------- */
async function listMessages(c, id) {
  const r = await getCase(c, id), mine = c.user.role === 'client';
  const q = await c.db.prepare(`SELECT m.id, m.body, m.created_at, m.user_id, u.name, u.role FROM mc_messages m JOIN mc_users u ON u.id = m.user_id WHERE m.case_id = ? ${mine ? 'AND m.partner_id = ?' : ''} ORDER BY m.created_at DESC, m.rowid DESC LIMIT 200`).bind(...(mine ? [id, c.user.id] : [id])).all();
  const items = await Promise.all(q.results.reverse().map(async (m) => ({ id: m.id, text: dec.decode(await unseal(c.env, m.body, m.id)), at: m.created_at, name: m.name, role: m.role, me: m.user_id === c.user.id })));
  return json({ items, open: !!r.client_id });
}
async function addMessage(c, id) {
  const r = await getCase(c, id), text = str((await body(c.req)).text, 1000);
  need(r.client_id, 409, '這筆案件還沒有合作夥伴，送出後才能留言。');
  need(text, 400, '請輸入內容。');
  await throttle(c, `msg:${c.user.id}`, 60);
  const mid = crypto.randomUUID();
  await c.db.prepare('INSERT INTO mc_messages (id, case_id, partner_id, user_id, body, created_at) VALUES (?,?,?,?,?,?)').bind(mid, id, r.client_id, c.user.id, await seal(c.env, enc.encode(text), mid), now()).run();
  await tell(c, others(c, r), { title: `新留言 ${r.case_no}`, text: `${c.user.name}在案件留言給你。`, caseId: id });
  return json({ id: mid }, 201);
}

// 指派合作夥伴：被指派的人才看得到這筆案件，改派或取消後立即看不到
async function partnerOf(c, id) {
  const u = await c.db.prepare("SELECT id, name FROM mc_users WHERE id = ? AND role = 'client' AND status = 'active'").bind(id).first();
  need(u, 400, '找不到這位合作夥伴，或帳號尚未啟用。');
  return u;
}
const received = (r) => ({ title: `收到新報件 ${r.case_no}`, text: '有一筆報件送到你的帳號，請登入查看。', caseId: r.id });
async function assignCase(c, id) {
  const r = await getCase(c, id), to = str((await body(c.req)).partnerId, 40);
  const u = to ? await partnerOf(c, to) : null;
  await c.db.batch([c.db.prepare('UPDATE mc_cases SET client_id = ?, updated_at = ? WHERE id = ?').bind(u?.id ?? null, now(), id), audit(c, u ? `指派給${u.name}` : '取消指派', r.case_no)]);
  if (u && u.id !== r.client_id) await tell(c, [u.id], received(r));
  return json({ ok: true });
}

/* ---------- 通知 ---------- */
async function listNotices(c) {
  const [a, b] = await c.db.batch([c.db.prepare('SELECT id, case_id, title, body, created_at, read_at FROM mc_notices WHERE user_id = ? ORDER BY id DESC LIMIT 50').bind(c.user.id), c.db.prepare('SELECT COUNT(*) n FROM mc_push WHERE user_id = ?').bind(c.user.id)]);
  return json({ items: a.results, devices: b.results[0].n, mail: mailReady(c.env) });
}
async function readNotices(c) {
  const upTo = Number((await body(c.req)).upTo) || 0;
  await c.db.prepare('UPDATE mc_notices SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id <= ?').bind(now(), c.user.id, upTo).run();
  return json({ ok: true });
}
async function addPush(c) {
  const b = await body(c.req), ep = str(b.endpoint, 1000), k = b.keys || {};
  need(pushHostOk(ep, c.env) && /^[\w-]{86,88}$/.test(k.p256dh) && /^[\w-]{22,24}$/.test(k.auth), 400, '這個瀏覽器的通知訂閱無效。');
  await c.db.batch([
    c.db.prepare('INSERT INTO mc_push (endpoint, user_id, p256dh, auth, created_at) VALUES (?,?,?,?,?) ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at').bind(ep, c.user.id, k.p256dh, k.auth, now()),
    // 每人最多 5 台裝置，超過時移除最舊的
    c.db.prepare('DELETE FROM mc_push WHERE user_id = ?1 AND endpoint NOT IN (SELECT endpoint FROM mc_push WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 5)').bind(c.user.id),
  ]);
  return json({ ok: true }, 201);
}
async function dropPush(c) {
  await c.db.prepare('DELETE FROM mc_push WHERE endpoint = ? AND user_id = ?').bind(str((await body(c.req)).endpoint, 1000), c.user.id).run();
  return json({ ok: true });
}

/* ---------- 附件（壓縮後加密存進 D1） ---------- */
async function uploadFile(c, id) {
  const r = await getCase(c, id);
  need(r.agent_id === c.user.id, 403, '只有經手的公司夥伴可以上傳附件。');
  need(['submitted', 'need_info'].includes(r.status), 409, '案件已進入處理，不能再上傳。');
  need(Number(c.req.headers.get('Content-Length') || 0) <= 1.5e6, 413, '照片請小於 1.5 MB。');
  const buf = new Uint8Array(await c.req.arrayBuffer());
  need(buf.length > 100 && buf.length <= 1.5e6, 413, '照片請小於 1.5 MB。');
  need(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff, 400, '只接受 JPEG 照片。');
  const fid = crypto.randomUUID();
  let name = 'photo.jpg';
  try { name = str(decodeURIComponent(c.req.headers.get('X-File-Name') || name), 80); } catch { /* 用預設檔名 */ }
  const res = await c.db.prepare(`INSERT INTO mc_files (id, case_id, name, size, data, created_at)
    SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM mc_files WHERE case_id = ?) < 6`)
    .bind(fid, id, name, buf.length, await seal(c.env, buf, fid), now(), id).run();
  need(res.meta.changes === 1, 409, '每件最多 6 張照片。');
  return json({ id: fid }, 201);
}
async function readFile(c, id, fid) {
  const r = await getCase(c, id);
  const f = await c.db.prepare('SELECT * FROM mc_files WHERE id = ? AND case_id = ?').bind(fid, id).first();
  need(f, 404, '找不到檔案。');
  await audit(c, '查看附件', r.case_no).run();
  return new Response(await unseal(c.env, f.data, f.id), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" },
  });
}

/* ---------- 總覽與管理 ---------- */
async function overview(c) {
  const s = scope(c.user), t = taipeiDate();
  const q = (sql, ...a) => c.db.prepare(sql).bind(...a);
  const stmts = [
    q(`SELECT c.status, COUNT(*) n FROM mc_cases c WHERE ${s.where} GROUP BY c.status`, ...s.args),
    q(`SELECT substr(c.case_date, 1, 7) m, COUNT(*) n FROM mc_cases c WHERE ${s.where} GROUP BY m ORDER BY m DESC LIMIT 6`, ...s.args),
    q(`SELECT COALESCE(SUM(c.premium), 0) premium, COUNT(*) n FROM mc_cases c WHERE ${s.where} AND c.status = 'completed'`, ...s.args),
    q(`SELECT ${LIST} FROM mc_cases c JOIN mc_users a ON a.id = c.agent_id WHERE ${s.where} AND c.status IN (${c.user.role === 'admin' ? "'submitted','reviewing','confirmed'" : "'need_info','unpaid'"})
      ORDER BY c.updated_at LIMIT 8`, ...s.args),
    q(`SELECT ${LIST} FROM mc_cases c JOIN mc_users a ON a.id = c.agent_id WHERE ${s.where} AND c.start_date >= ? AND c.status NOT IN ('cancelled','rejected')
      ORDER BY c.start_date LIMIT 5`, ...s.args, t),
  ];
  if (c.user.role === 'admin') stmts.push(
    q(`SELECT u.id, u.name, u.business_code, COUNT(c.id) total,
        COALESCE(SUM(c.status IN ('submitted','reviewing','need_info','processing','unpaid','paid','confirmed')), 0) open,
        COALESCE(SUM(c.status = 'completed'), 0) done, COALESCE(SUM(CASE WHEN c.status = 'completed' THEN c.premium END), 0) premium
      FROM mc_users u LEFT JOIN mc_cases c ON c.agent_id = u.id WHERE u.role IN ('agent','admin') AND u.status IN ('active','disabled')
      GROUP BY u.id ORDER BY total DESC, u.business_code LIMIT 100`),
    q("SELECT role, status, COUNT(*) n FROM mc_users GROUP BY role, status"),
  );
  const r = (await c.db.batch(stmts)).map((x) => x.results);
  return json({ byStatus: Object.fromEntries(r[0].map((x) => [x.status, x.n])), months: r[1].reverse(), done: r[2][0], attention: r[3], upcoming: r[4], agents: r[5], users: r[6] });
}
async function countsOf(c) {
  const s = scope(c.user);
  const [a, b, u] = await c.db.batch([
    c.db.prepare(`SELECT c.status, COUNT(*) n FROM mc_cases c WHERE ${s.where} GROUP BY c.status`).bind(...s.args),
    c.db.prepare("SELECT COUNT(*) n FROM mc_users WHERE status = 'pending' AND ? = 'admin'").bind(c.user.role),
    c.db.prepare('SELECT COUNT(*) n FROM mc_notices WHERE user_id = ? AND read_at IS NULL').bind(c.user.id),
  ]);
  const byStatus = Object.fromEntries(a.results.map((x) => [x.status, x.n]));
  return json({ byStatus, total: Object.values(byStatus).reduce((x, y) => x + y, 0), pending: b.results[0].n, unread: u.results[0].n });
}
async function listUsers(c) {
  const r = await c.db.prepare(`SELECT u.id, u.role, u.name, u.email, u.phone, u.status, u.business_code, u.created_at, u.last_login_at,
      (SELECT COUNT(*) FROM mc_cases c WHERE c.agent_id = u.id OR c.client_id = u.id) cases
    FROM mc_users u ORDER BY u.status = 'pending' DESC, u.role, u.business_code, u.created_at DESC LIMIT 500`).all();
  return json({ items: r.results });
}
async function userAction(c, id, action) {
  const u = await c.db.prepare('SELECT * FROM mc_users WHERE id = ?').bind(id).first();
  need(u, 404, '找不到帳號。');
  if (action === 'reset') {
    need(u.status === 'active', 409, '帳號未啟用。');
    const t = await makeToken(c, 'reset', id);
    await audit(c, '產生重設密碼連結', u.email).run();
    const sent = await sendMail(c, u.email, '重設密碼', '公司負責人為你產生了重設密碼連結，24 小時內有效。若不是你要求的，請聯絡公司負責人。', t.url, '設定新密碼');
    return json({ ...t, to: u.email, sent }, 201);
  }
  need(u.role !== 'admin', 403, '不能停用或變更公司負責人帳號。');
  const sql = {
    // 編號取目前最大值加一；帳號不刪除，所以編號不會重複使用
    approve: `UPDATE mc_users SET status = 'active', business_code = CASE WHEN role = 'agent' THEN printf('%03d', (SELECT MAX(CAST(business_code AS INTEGER)) + 1 FROM mc_users)) END WHERE id = ? AND status = 'pending' RETURNING business_code`,
    reject: "UPDATE mc_users SET status = 'rejected' WHERE id = ? AND status = 'pending' RETURNING id",
    disable: "UPDATE mc_users SET status = 'disabled' WHERE id = ? AND status = 'active' RETURNING id",
    enable: "UPDATE mc_users SET status = 'active' WHERE id = ? AND status = 'disabled' RETURNING id",
  }[action];
  need(sql, 404, '沒有這項操作。');
  const r = await c.db.prepare(sql).bind(id).first();
  need(r, 409, '帳號狀態剛剛有變動，請重新整理。');
  if (action === 'disable') await c.db.batch([c.db.prepare('DELETE FROM mc_sessions WHERE user_id = ?').bind(id), c.db.prepare('DELETE FROM mc_push WHERE user_id = ?').bind(id)]);
  const res = { approve: ['帳號已核准', r.business_code ? `你的夥伴識別碼是 ${r.business_code}，現在可以登入。` : '現在可以登入，公司負責人指派報件後會通知你。'], reject: ['帳號申請未通過', '如有疑問，請聯絡沐川公司負責人。'] }[action];
  if (res) c.wait(sendMail(c, u.email, ...res, `${c.url.origin}/`));
  await audit(c, { approve: '核准帳號', reject: '拒絕帳號', disable: '停用帳號', enable: '啟用帳號' }[action], u.email).run();
  return json({ ok: true, businessCode: r.business_code });
}
async function auditLog(c) {
  const r = await c.db.prepare(`SELECT l.action, l.target, l.ip, l.at, u.name, u.business_code FROM mc_audit l LEFT JOIN mc_users u ON u.id = l.actor_id ORDER BY l.id DESC LIMIT 200`).all();
  return json({ items: r.results });
}

/* ---------- 路由 ---------- */
const any = role('admin', 'agent', 'client'), staff = role('admin', 'agent'), admin = role('admin');
const ID = '([0-9a-f-]{36})';
const routes = [
  ['GET', '/api/health', null, async () => json({ ok: true, version: '1.0.0' })],
  ['GET', '/api/setup', null, setupState],
  ['POST', '/api/setup', null, setup],
  ['POST', '/api/register', null, register],
  ['POST', '/api/login', null, login],
  ['POST', '/api/logout', null, logout],
  ['POST', '/api/reset', null, acceptReset],
  ['GET', '/api/me', null, async (c) => json({ user: c.user ? publicUser(c.user) : null })],
  ['POST', '/api/password', any, changePassword],
  ['GET', '/api/overview', any, overview],
  ['GET', '/api/counts', any, countsOf],
  ['GET', '/api/cases', any, listCases],
  ['POST', '/api/cases', staff, createCase],
  ['GET', `/api/cases/${ID}`, any, caseDetail],
  ['PUT', `/api/cases/${ID}`, staff, updateCase],
  ['POST', `/api/cases/${ID}/status`, staff, changeStatus],
  ['POST', `/api/cases/${ID}/memo`, staff, addMemo],
  ['POST', `/api/cases/${ID}/assign`, admin, assignCase],
  ['POST', `/api/cases/${ID}/files`, staff, uploadFile],
  ['GET', `/api/cases/${ID}/files/${ID}`, any, readFile],
  ['POST', `/api/cases/${ID}/policy`, role('admin', 'client'), setPolicy],
  ['POST', `/api/cases/${ID}/docs`, any, addDoc],
  ['GET', `/api/cases/${ID}/docs/${ID}`, any, readDoc],
  ['DELETE', `/api/cases/${ID}/docs/${ID}`, any, dropDoc],
  ['GET', `/api/cases/${ID}/messages`, any, listMessages],
  ['POST', `/api/cases/${ID}/payment`, any, confirmPayment],
  ['POST', `/api/cases/${ID}/messages`, any, addMessage],
  ['GET', '/api/admin/settings', admin, getSettings],
  ['POST', '/api/admin/settings', admin, saveSettings],
  ['GET', '/api/notices', any, listNotices],
  ['POST', '/api/notices/read', any, readNotices],
  ['GET', '/api/push/key', any, async (c) => json({ key: (await vapid(c, box(c))).pub })],
  ['POST', '/api/push', any, addPush],
  ['POST', '/api/push/remove', any, dropPush],
  ['POST', '/api/people/lookup', staff, lookupPerson],
  ['GET', '/api/people', staff, listPeople],
  ['DELETE', `/api/people/${ID}`, staff, deletePerson],
  ['GET', '/api/flights', any, async (c) => json(await flights(c, Err))],
  ['GET', '/api/fares', any, async (c) => json(await fares(c, Err))],
  ['GET', '/api/admin/users', admin, listUsers],
  ['POST', `/api/admin/users/${ID}/([a-z]+)`, admin, userAction],
  ['GET', '/api/admin/audit', admin, auditLog],
  ['GET', '/api/admin/sources', admin, async (c) => json({ ...sourceStatus(c.env), mail: mailReady(c.env) })],
].map(([m, p, g, h]) => [m, new RegExp(`^${p}$`), g, h]);

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (req.method !== 'GET') {
        const o = req.headers.get('Origin');
        need(!o || o === url.origin, 403, '來源不允許。');
      }
      const hits = routes.map((r) => [r, r[1].exec(url.pathname)]).filter((x) => x[1]);
      need(hits.length, 404, '找不到這個功能。');
      const hit = hits.find(([r]) => r[0] === req.method);
      need(hit, 405, '不支援的操作。');
      need(env.DB, 503, '尚未綁定 D1 資料庫。');
      await ensureSchema(env);
      const c = { req, env, url, db: env.DB, ip: req.headers.get('CF-Connecting-IP') || 'local', wait: (p) => ctx.waitUntil(p) };
      c.user = await currentUser(c);
      hit[0][2]?.(c);
      return await hit[0][3](c, ...hit[1].slice(1));
    } catch (e) {
      if (e.status) return json({ error: e.message }, e.status);
      const ref = crypto.randomUUID().slice(0, 8);
      console.error(ref, e); // 詳細錯誤只留在 Cloudflare Logs
      return json({ error: `系統發生錯誤（代碼 ${ref}），請把代碼告訴公司負責人。` }, 500);
    }
  },
};
export { twId };
