// 通知：站內通知一定會存；手機推播（Web Push）與 Email 在背景寄出，失敗不影響案件。
// 推播內容只放案件編號與狀態，並依 RFC 8291 加密，推播服務商看不到內容。
const enc = new TextEncoder();
const b64u = (b) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' }[c])); };
const un = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const EC = { name: 'ECDH', namedCurve: 'P-256' }, SIGN = { name: 'ECDSA', namedCurve: 'P-256' };

export const mailReady = (env) => !!(env.RESEND_API_KEY && env.MAIL_FROM);

/* ---------- 推播 ---------- */
// 只允許瀏覽器廠商的推播主機，避免被利用來連線到其他位置
export function pushHostOk(endpoint, env) {
  let u; try { u = new URL(endpoint); } catch { return false; }
  if (env.PUSH_TEST_ORIGIN && u.origin === env.PUSH_TEST_ORIGIN) return true;
  return u.protocol === 'https:' && !u.port && /^(fcm\.googleapis\.com|.+\.push\.apple\.com|.+\.push\.services\.mozilla\.com|.+\.notify\.windows\.com)$/.test(u.hostname);
}
// 推播金鑰第一次使用時自動產生，加密後存在資料庫，不需要人工設定
export async function vapid(c, box) {
  const read = () => c.db.prepare("SELECT value FROM mc_config WHERE key = 'vapid'").first();
  let r = await read();
  if (!r) {
    const k = await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify']);
    const v = { jwk: await crypto.subtle.exportKey('jwk', k.privateKey), pub: b64u(await crypto.subtle.exportKey('raw', k.publicKey)) };
    await c.db.prepare("INSERT OR IGNORE INTO mc_config (key, value) VALUES ('vapid', ?)").bind(await box.seal(v)).run();
    r = await read();
  }
  return box.open(r.value);
}
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
async function encrypt(text, p256dh, auth) {
  const ua = un(p256dh), me = await crypto.subtle.generateKey(EC, true, ['deriveBits']), pub = new Uint8Array(await crypto.subtle.exportKey('raw', me.publicKey));
  const peer = await crypto.subtle.importKey('raw', ua, EC, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, me.privateKey, 256));
  const ikm = await hkdf(un(auth), secret, cat(enc.encode('WebPush: info\0'), ua, pub), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, ct);
}
async function sendPush(c, v, sub, msg) {
  const aud = new URL(sub.endpoint).origin, j = (o) => b64u(enc.encode(JSON.stringify(o)));
  const head = `${j({ typ: 'JWT', alg: 'ES256' })}.${j({ aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: c.url.origin })}`;
  const key = await crypto.subtle.importKey('jwk', v.jwk, SIGN, false, ['sign']);
  const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)));
  const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'manual', body: await encrypt(JSON.stringify(msg), sub.p256dh, sub.auth),
    headers: { TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${head}.${sig}, k=${v.pub}` } });
  // 裝置已取消訂閱
  if (r.status === 404 || r.status === 410) await c.db.prepare('DELETE FROM mc_push WHERE endpoint = ?').bind(sub.endpoint).run();
  else if (!r.ok) console.error('push', r.status, aud);
}

/* ---------- Email ---------- */
const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]));
export async function sendMail(c, to, subject, text, link, label = '開啟系統') {
  if (!mailReady(c.env) || !to) return false;
  try {
    const r = await fetch(c.env.MAIL_API || 'https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${c.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: c.env.MAIL_FROM, to: [to], subject: `【沐川】${subject}`, text: `${text}\n\n${label}：${link}\n\n這是系統自動寄出的通知。`,
        html: `<div style="font-family:sans-serif;max-width:520px;color:#123"><h2 style="color:#2a6787">${esc(subject)}</h2><p style="line-height:1.8">${esc(text)}</p><p><a href="${esc(link)}" style="display:inline-block;background:#2a6787;color:#fff;padding:11px 22px;border-radius:8px;text-decoration:none">${esc(label)}</a></p><p style="color:#678;font-size:13px">這是系統自動寄出的通知。</p></div>` }) });
    if (!r.ok) console.error('mail', r.status);
    return r.ok;
  } catch (e) { console.error('mail', e); return false; }
}

/* ---------- 對外：通知一群使用者 ---------- */
// to：使用者 id 陣列，或 'admin'（所有公司負責人）。detail 只出現在站內，不會放進推播和 Email
export async function notify(c, box, to, { title, text = '', detail = '', caseId = null }) {
  try {
    const users = to === 'admin' ? (await c.db.prepare("SELECT id, email FROM mc_users WHERE role = 'admin' AND status = 'active'").all()).results
      : (await c.db.prepare(`SELECT id, email FROM mc_users WHERE status = 'active' AND id IN (${to.map(() => '?').join(',') || 'NULL'})`).bind(...to).all()).results;
    const list = users.filter((u) => u.id !== c.user?.id); // 不通知操作者自己
    if (!list.length) return;
    const at = new Date().toISOString(), old = new Date(Date.now() - 90 * 864e5).toISOString();
    await c.db.batch([c.db.prepare('DELETE FROM mc_notices WHERE created_at < ?').bind(old),
      ...list.map((u) => c.db.prepare('INSERT INTO mc_notices (user_id, case_id, title, body, created_at) VALUES (?,?,?,?,?)').bind(u.id, caseId, title, [text, detail].filter(Boolean).join('　'), at))]);
    const hash = caseId ? `/#/case/${caseId}` : '/#/notices';
    c.wait((async () => {
      const subs = (await c.db.prepare(`SELECT * FROM mc_push WHERE user_id IN (${list.map(() => '?').join(',')})`).bind(...list.map((u) => u.id)).all()).results;
      const v = subs.length ? await vapid(c, box) : null;
      await Promise.allSettled([...subs.map((s) => sendPush(c, v, s, { title, body: text, url: hash })), ...list.map((u) => sendMail(c, u.email, title, text || '請登入系統查看。', c.url.origin + hash))]);
    })().catch((e) => console.error('notify', e)));
  } catch (e) { console.error('notify', e); }
}
