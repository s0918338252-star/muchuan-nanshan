const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
});
const text = (body, status = 200, headers = {}) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } });
const uid = () => crypto.randomUUID();
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2,'0')).join('');
const hash = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
async function passwordHash(password, salt = b64url(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name:'PBKDF2', salt: enc.encode(salt), iterations: 310000, hash:'SHA-256' }, key, 256);
  return { salt, hash: b64url(bits) };
}
async function passwordOK(password, salt, expected) { const got = await passwordHash(password, salt); return got.hash === expected; }
const parse = async req => { try { return await req.json(); } catch { return {}; } };
const nowPlus = ms => new Date(Date.now()+ms).toISOString();
function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = env.ALLOWED_ORIGIN || new URL(request.url).origin;
  return origin === allowed ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials':'true', 'vary':'Origin' } : {};
}
async function sendMail(env, to, subject, html) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN || !env.MAIL_FROM) throw new Error('MAIL_NOT_CONFIGURED');
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', { method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'}, body:new URLSearchParams({ client_id:env.GOOGLE_CLIENT_ID, client_secret:env.GOOGLE_CLIENT_SECRET, refresh_token:env.GOOGLE_REFRESH_TOKEN, grant_type:'refresh_token' }) });
  const tokenData = await tokenRes.json(); if (!tokenRes.ok || !tokenData.access_token) throw new Error('GMAIL_OAUTH_FAILED');
  const raw = [`To: ${to}`,`From: ${env.MAIL_FROM}`,`Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`,`MIME-Version: 1.0`,'Content-Type: text/html; charset=UTF-8','',html].join('\r\n');
  const encoded = btoa(unescape(encodeURIComponent(raw))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:`Bearer ${tokenData.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({raw:encoded})});
  if (!res.ok) throw new Error('GMAIL_SEND_FAILED');
}
async function createToken(env, userId, purpose, ttlMs) {
  const token = randomToken();
  await env.DB.prepare('INSERT INTO account_tokens (id,user_id,purpose,token_hash,expires_at) VALUES (?,?,?,?,?)').bind(uid(),userId,purpose,await hash(token),nowPlus(ttlMs)).run();
  return token;
}
async function currentUser(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:^|;\s*)mc_session=([^;]+)/); if (!match) return null;
  const tokenHash = await hash(decodeURIComponent(match[1]));
  const row = await env.DB.prepare(`SELECT u.id,u.email,u.display_name,u.role,u.business_code,u.registration_status
    FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.is_active=1 AND u.registration_status='active'`).bind(tokenHash,new Date().toISOString()).first();
  return row || null;
}
async function requireAdmin(request, env) { const user=await currentUser(request,env); return user?.role==='admin' ? user : null; }
function sessionCookie(token, maxAge=60*60*12) { return `mc_session=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`; }
const mailFrame = (title, body, link) => `<div style="font-family:Arial,'Noto Sans TC',sans-serif;max-width:560px;margin:auto;padding:28px;color:#17324d"><h2>${title}</h2><p>${body}</p><p><a href="${link}" style="display:inline-block;background:#0b4775;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">前往驗證</a></p><p style="color:#667788;font-size:12px">此連結限本人使用，若非本人申請請忽略此信。</p></div>`;
export default {
 async fetch(request, env) {
  const url=new URL(request.url), path=url.pathname, method=request.method;
  const cors=corsHeaders(request,env);
  let diagnosticStage='request-routing';
  if(method==='OPTIONS') return new Response(null,{status:204,headers:{...cors,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'Content-Type','access-control-max-age':'86400'}});
  try {
   if(path==='/api/health') return json({ok:true,service:'muchuan-account-api',database:!!env.DB,mailConfigured:!!(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.GOOGLE_REFRESH_TOKEN&&env.MAIL_FROM)},200,cors);
   if(path==='/api/register' && method==='POST') {
    if(!env.DB) return json({error:'D1 尚未綁定。'},503,cors);
    const body=await parse(request), name=String(body.name||'').trim(), email=String(body.email||'').trim().toLowerCase(), phone=String(body.phone||'').trim(), password=String(body.password||'');
    if(name.length<2||name.length>80||!/^\S+@\S+\.\S+$/.test(email)||phone.length<8||phone.length>30||password.length<12||password.length>128) return json({error:'請確認姓名、Email、手機，密碼至少 12 碼。'},400,cors);
    const exists=await env.DB.prepare('SELECT id FROM users WHERE lower(email)=?').bind(email).first(); if(exists) return json({error:'此 Email 已申請或已註冊，請聯絡管理員。'},409,cors);
    const id=uid(), ph=await passwordHash(password);
    await env.DB.prepare(`INSERT INTO users (id,username,display_name,role,email,password_hash,password_salt,is_active,must_change_password,registration_status,phone)
      VALUES (?,?,?,'agent',?,?,?,0,0,'pending_email',?)`).bind(id,email,name,email,ph.hash,ph.salt,phone).run();
    const token=await createToken(env,id,'verify_email',24*60*60*1000), verifyUrl=`${url.origin}/verify.html?token=${encodeURIComponent(token)}`;
    try { await sendMail(env,email,'沐川業務員帳號 Email 驗證',mailFrame('請驗證你的 Email','完成 Email 驗證後，帳號將進入管理員審核程序。此連結 24 小時有效。',verifyUrl)); }
    catch(e){ await env.DB.prepare('DELETE FROM users WHERE id=?').bind(id).run(); return json({error:e.message==='MAIL_NOT_CONFIGURED'?'Email 寄信服務尚未設定，申請未建立。':'驗證信寄送失敗，請稍後再試或聯絡管理員。'},503,cors); }
    return json({ok:true,message:'申請已建立，請至 Email 點擊驗證連結。驗證完成後，等待管理員審核。'},201,cors);
   }
   if(path==='/api/verify' && method==='POST') {
    const body=await parse(request), token=String(body.token||''); if(token.length<20) return json({error:'驗證連結無效。'},400,cors);
    const th=await hash(token), row=await env.DB.prepare(`SELECT id,user_id FROM account_tokens WHERE token_hash=? AND purpose='verify_email' AND used_at IS NULL AND expires_at>?`).bind(th,new Date().toISOString()).first();
    if(!row) return json({error:'驗證連結已失效或已使用，請重新申請。'},400,cors);
    const stamp=new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("UPDATE account_tokens SET used_at=? WHERE id=? AND used_at IS NULL").bind(stamp,row.id),
      env.DB.prepare("UPDATE users SET email_verified_at=?,registration_status='pending_review',updated_at=? WHERE id=? AND registration_status='pending_email'").bind(stamp,stamp,row.user_id)
    ]);
    return json({ok:true,message:'Email 驗證完成，帳號已送交管理員審核。'},200,cors);
   }
   if(path==='/api/auth/login' && method==='POST') {
    const b=await parse(request), email=String(b.email||'').trim().toLowerCase(), password=String(b.password||'');
    const user=await env.DB.prepare('SELECT * FROM users WHERE lower(email)=?').bind(email).first();
    if(!user || !(await passwordOK(password,user.password_salt,user.password_hash))) return json({error:'Email 或密碼錯誤。'},401,cors);
    if(user.registration_status==='pending_email') return json({error:'請先完成 Email 驗證。'},403,cors);
    if(user.registration_status==='pending_review') return json({error:'帳號已驗證，正在等待管理員審核。'},403,cors);
    if(user.registration_status!=='active'||!user.is_active) return json({error:'帳號尚未啟用或已停用。'},403,cors);
    const token=randomToken(); await env.DB.prepare('INSERT INTO sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)').bind(uid(),user.id,await hash(token),nowPlus(12*60*60*1000)).run();
    return json({ok:true,user:{name:user.display_name,role:user.role,businessCode:user.business_code}},200,{...cors,'set-cookie':sessionCookie(token)});
   }
   if(path==='/api/auth/logout'&&method==='POST') {
    const c=request.headers.get('Cookie')||'',m=c.match(/(?:^|;\s*)mc_session=([^;]+)/); if(m) await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE token_hash=?').bind(new Date().toISOString(),await hash(decodeURIComponent(m[1]))).run();
    return json({ok:true},200,{...cors,'set-cookie':sessionCookie('',0)});
   }
   if(path==='/api/auth/me'&&method==='GET') { const user=await currentUser(request,env); return user?json({ok:true,user},200,cors):json({error:'尚未登入。'},401,cors); }
   // Safe diagnostic endpoint: reveals schema readiness and admin count, never secrets or user data.
   if(path==='/api/admin/bootstrap/status'&&method==='GET') {
    if(!env.DB) return json({ok:false,database:false,error:'D1 尚未綁定。'},503,cors);
    const tableRows=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all();
    const tableNames=(tableRows.results||[]).map(x=>x.name);
    const required=['users','sessions','system_settings','account_tokens','business_code_sequence'];
    const missing=required.filter(x=>!tableNames.includes(x));
    let adminCount=null, initialized=null, userColumns=[];
    if(tableNames.includes('users')) {
      const a=await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").first(); adminCount=a?.n??null;
      const c=await env.DB.prepare('PRAGMA table_info(users)').all(); userColumns=(c.results||[]).map(x=>x.name);
    }
    if(tableNames.includes('system_settings')) {
      const x=await env.DB.prepare("SELECT value FROM system_settings WHERE key='admin_initialized'").first(); initialized=x?.value??null;
    }
    return json({ok:missing.length===0,database:true,requiredTablesPresent:missing.length===0,missingTables:missing,adminCount,initialized,usersHasUsername:userColumns.includes('username'),usersHasRegistrationStatus:userColumns.includes('registration_status'),usersHasBusinessCode:userColumns.includes('business_code')},200,cors);
   }
   if(path==='/api/admin/bootstrap'&&method==='POST') {
    diagnosticStage='bootstrap-check-bindings';
    if(!env.DB||!env.ADMIN_INIT_SECRET) return json({error:'初始化尚未設定。'},503,cors);
    diagnosticStage='bootstrap-parse-and-authenticate';
    const b=await parse(request); if(b.secret!==env.ADMIN_INIT_SECRET) return json({error:'初始化憑證錯誤。'},403,cors);
    diagnosticStage='bootstrap-read-initialization-state';
    const done=await env.DB.prepare("SELECT value FROM system_settings WHERE key='admin_initialized'").first(); if(done?.value==='1') return json({error:'管理員已初始化，不能再次執行。'},409,cors);
    const name=String(b.name||'').trim(),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||''); if(!name||!/^\S+@\S+\.\S+$/.test(email)||password.length<14) return json({error:'姓名、Email 必填，管理員密碼至少 14 碼。'},400,cors);
    diagnosticStage='bootstrap-create-password-hash';
    const p=await passwordHash(password),id=uid();
    diagnosticStage='bootstrap-check-existing-account';
    const existing=await env.DB.prepare('SELECT id,role FROM users WHERE lower(email)=? OR username=?').bind(email,email).first();
    if(existing) return json({error:existing.role==='admin'?'此管理員 Email 已存在；請先確認帳號狀態，不要重複初始化。':'此 Email 已被其他帳號使用。'},409,cors);
    try {
      diagnosticStage='bootstrap-write-admin-and-initialized-flag';
      await env.DB.batch([
        env.DB.prepare("INSERT INTO users(id,username,display_name,role,email,password_hash,password_salt,is_active,must_change_password,registration_status,business_code,email_verified_at) VALUES(?,?,?,'admin',?,?,?,1,0,'active','001',?)").bind(id,email,name,email,p.hash,p.salt,new Date().toISOString()),
        env.DB.prepare("INSERT INTO system_settings(key,value) VALUES('admin_initialized','1')")
      ]);
    } catch(e) {
      console.error('ADMIN_BOOTSTRAP_FAILED', {stage:diagnosticStage,error:String(e?.message||e)});
      return json({error:'管理員初始化資料庫寫入失敗。',stage:diagnosticStage},500,cors);
    }
    return json({ok:true,message:'管理員已初始化，業務識別碼 001。'},201,cors);
   }
   if(path==='/api/admin/registrations'&&method==='GET') {
    const admin=await requireAdmin(request,env); if(!admin) return json({error:'需要管理員登入。'},403,cors);
    const rows=await env.DB.prepare("SELECT id,display_name,email,phone,registration_status,email_verified_at,created_at FROM users WHERE role='agent' AND registration_status IN ('pending_email','pending_review','rejected','suspended') ORDER BY created_at").all(); return json({ok:true,items:rows.results||[]},200,cors);
   }
   const decision=path.match(/^\/api\/admin\/registrations\/([\w-]+)\/(approve|reject)$/);
   if(decision&&method==='POST') {
    const admin=await requireAdmin(request,env); if(!admin) return json({error:'需要管理員登入。'},403,cors);
    const [,id,action]=decision, body=await parse(request), target=await env.DB.prepare("SELECT id,registration_status FROM users WHERE id=? AND role='agent'").bind(id).first();
    if(!target||target.registration_status!=='pending_review') return json({error:'找不到待審核帳號。'},404,cors);
    if(action==='reject') { await env.DB.prepare("UPDATE users SET registration_status='rejected',is_active=0,rejected_reason=?,approved_by=?,updated_at=? WHERE id=? AND registration_status='pending_review'").bind(String(body.reason||'未提供原因').slice(0,300),admin.id,new Date().toISOString(),id).run(); return json({ok:true,message:'已拒絕申請。'},200,cors); }
    // D1 batch is transactional. The unique index on business_code prevents duplicate assignment.
    const current=await env.DB.prepare("SELECT next_number FROM business_code_sequence WHERE sequence_name='global'").first(); if(!current) return json({error:'業務識別碼序列表不存在，請先執行 Migration。'},500,cors);
    const code=String(current.next_number).padStart(3,'0');
    const results=await env.DB.batch([
      env.DB.prepare("UPDATE users SET business_code=?,registration_status='active',is_active=1,approved_by=?,approved_at=?,updated_at=? WHERE id=? AND registration_status='pending_review' AND business_code IS NULL").bind(code,admin.id,new Date().toISOString(),new Date().toISOString(),id),
      env.DB.prepare("UPDATE business_code_sequence SET next_number=next_number+1,updated_at=? WHERE sequence_name='global' AND next_number=?").bind(new Date().toISOString(),current.next_number)
    ]);
    if(!results[0]?.meta?.changes) return json({error:'審核狀態已變更，請重新整理。'},409,cors);
    return json({ok:true,message:`已核准，業務識別碼 ${code}。`,businessCode:code},200,cors);
   }
   if(path.startsWith('/api/')) return json({error:'Not found'},404,cors);
   return env.ASSETS.fetch(request);
  } catch(e) {
    const errorName = String(e?.name || 'Error').slice(0,80);
    const errorMessage = String(e?.message || e || 'Unknown error').slice(0,240);
    console.error('WORKER_REQUEST_FAILED', {path,stage:diagnosticStage,errorName,errorMessage});
    // Bootstrap diagnostics expose only the crypto exception class/message; never echo secrets or passwords.
    const bootstrapDiagnostic = path === '/api/admin/bootstrap'
      ? { stage: diagnosticStage, diagnostic: `${errorName}: ${errorMessage}` }
      : {};
    return json({error:'伺服器處理失敗。',...bootstrapDiagnostic,detail:env.ENVIRONMENT==='development'?`${errorName}: ${errorMessage}`:undefined},500,cors);
  }
 }
};
