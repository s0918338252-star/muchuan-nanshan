// 部署到 Cloudflare。執行 deploy.bat 即可。登入在 Cloudflare 的網頁完成，這個程式不會碰到密碼。
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import readline from 'node:readline/promises';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout }), CFG = 'wrangler.toml', WORKER = 'muchuan-nanshan', DB = 'muchuan-nanshan-db', KEYFILE = 'DATA_KEY-BACKUP.txt';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' }, W = 'node_modules/wrangler/bin/wrangler.js';
const run = (args, o = {}) => spawnSync(process.execPath, [W, ...args], { env, encoding: 'utf8', stdio: o.show ? 'inherit' : ['pipe', 'pipe', 'pipe'], input: o.input });
const stop = (m) => { console.log(`\n[停止] ${m}`); rl.close(); process.exit(1); };
const parse = (r, open) => { const t = r.stdout || '', i = t.indexOf(open); try { return i < 0 ? null : JSON.parse(t.slice(i)); } catch { return null; } };

let who = parse(run(['whoami', '--json']), '{');
if (!who?.accounts?.length) {
  console.log('接下來會開啟瀏覽器，請登入 Cloudflare 並按同意。');
  if (run(['login'], { show: true }).status) stop('沒有完成登入。');
  who = parse(run(['whoami', '--json']), '{');
}
if (!who?.accounts?.length) stop('讀不到 Cloudflare 帳號，請重新執行。');
console.log('\n你可以使用的 Cloudflare 帳號：'); who.accounts.forEach((a, i) => console.log(`  ${i + 1}. ${a.name}`));
const pick = who.accounts.length === 1 ? 1 : Number(await rl.question('要部署到哪一個帳號？請輸入編號（沐川網站在學長的帳號）：')), acc = who.accounts[pick - 1];
if (!acc) stop('編號不正確。');
env.CLOUDFLARE_ACCOUNT_ID = acc.id;

const r = run(['d1', 'list', '--json', '-c', CFG]), list = parse(r, '['), db = list?.find((d) => d.name === DB);
if (!list) stop(`讀不到資料庫清單，請確認你在這個帳號有 Workers 和 D1 的權限。\n${r.stderr}`);
if (!db) stop(`「${acc.name}」裡沒有 ${DB}。可能選錯帳號，請重新執行。`);
writeFileSync(CFG, readFileSync(CFG, 'utf8').replace(/database_id = ".*"/, `database_id = "${db.uuid}"`));
console.log(`找到資料庫 ${DB}，已填入設定。`);

const s = parse(run(['secret', 'list', '--name', WORKER, '--format', 'json', '-c', CFG]), '[');
if (!s) stop(`「${acc.name}」裡找不到 ${WORKER} 這個網站，或你沒有權限查看密鑰。`);
const has = (k) => s.some((x) => x.name === k), put = (k, v) => { if (run(['secret', 'put', k, '--name', WORKER, '-c', CFG], { input: v }).status) stop(`${k} 設定失敗。`); };
console.log(`\n即將用新版取代線上的 ${WORKER} 網站（帳號：${acc.name}）。舊的資料表不會刪除。`);
if ((await rl.question('確定要部署請輸入 yes：')).trim().toLowerCase() !== 'yes') stop('沒有部署，線上網站沒有變動。');
if (!has('DATA_KEY')) {
  if (!existsSync(KEYFILE)) writeFileSync(KEYFILE, randomBytes(36).toString('base64url'));
  put('DATA_KEY', readFileSync(KEYFILE, 'utf8').trim());
  console.log(`已設定 DATA_KEY，備份在 ${KEYFILE}。請把這個檔案移到安全的地方保存，遺失後舊案件無法開啟。`);
}
const had = has('ADMIN_INIT_SECRET'), init = (await rl.question(had ? '公司負責人初始化憑證以前設定過。記得就直接按 Enter 沿用；忘記了，請輸入一組新的：' : '請自訂一組公司負責人初始化憑證（建立第一位公司負責人時使用）：')).trim();
if (init) put('ADMIN_INIT_SECRET', init); else if (!had) stop('沒有輸入。');
if (run(['deploy', '--config', CFG], { show: true }).status) stop('部署失敗，請把上面的訊息截圖（不要包含密鑰）。');
console.log('\n部署完成。請開啟上面顯示的網址，網址後面加上 /#/setup，由學長建立公司負責人。');
rl.close();
