import { html, $, $$, put, api, dt, toast } from './lib.js';

const DEMO = !!window.MC_DEMO;
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const can = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export async function currentSub() { try { return can() && !DEMO ? await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null; } catch { return null; } }

async function turnOn() {
  // 先要求權限：iPhone 只接受在點擊當下提出
  if (await Notification.requestPermission() !== 'granted') throw new Error('你沒有允許通知。請到瀏覽器或手機設定開啟這個網站的通知。');
  await navigator.serviceWorker.register('./sw.js'); const reg = await navigator.serviceWorker.ready;
  const { key } = await api('/push/key'); let sub = await reg.pushManager.getSubscription();
  const same = sub && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey || []))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' }[c])) === key;
  if (sub && !same) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await api('/push', { method: 'POST', body: sub.toJSON() });
}
async function turnOff() { const s = await currentSub(); if (!s) return; await api('/push/remove', { method: 'POST', body: { endpoint: s.endpoint } }); await s.unsubscribe(); }

export async function noticesPage(page, onRead) {
  const [d, sub] = await Promise.all([api('/notices'), currentSub()]), on = !!sub && d.devices > 0 && Notification.permission === 'granted';
  const how = DEMO ? '示範版不會真的發送通知。正式版按下按鈕後，手機或電腦就會收到案件通知。' : on ? '這台裝置已開啟通知，關閉網站後也收得到。' : can() ? '開啟後，就算沒有打開網站，這台裝置也會收到案件通知。' : iphone ? 'iPhone 和 iPad 請先按瀏覽器的「分享」，選「加入主畫面」，再從主畫面打開沐川並回到這一頁開啟通知（需要 iOS 16.4 以上）。' : '這個瀏覽器不支援通知，請改用 Chrome、Edge、Firefox 或 Safari。';
  put(page, html`<section class="panel content"><div class="row between"><div><h2>手機通知</h2><p class="muted">${how}</p></div>${DEMO || can() ? html`<button type="button" class="${on ? 'btn-outline' : 'btn-primary'}" id="push">${on ? '關閉這台裝置的通知' : '開啟通知'}</button>` : ''}</div>${d.mail ? html`<p class="muted small">重要進度也會寄到你的 Email。</p>` : ''}</section>
    <section class="panel"><h2>最近通知</h2>${d.items.length ? html`<ul class="list notices">${d.items.map((n) => html`<li class="${n.read_at ? '' : 'new'}">${n.case_id ? html`<a href="#/case/${n.case_id}">${n.title}</a>` : html`<b>${n.title}</b>`}${n.read_at ? '' : html` <span class="tag warn">新</span>`}<br>${n.body}<br><span class="muted small num">${dt(n.created_at)}</span></li>`)}</ul>` : html`<p class="empty">目前沒有通知。案件進度有變動時會顯示在這裡。</p>`}</section>`);
  const b = $('#push', page);
  if (b) b.onclick = async () => {
    if (DEMO) return toast('正式版才會發送手機通知');
    b.disabled = true;
    try { await (on ? turnOff() : turnOn()); toast(on ? '已關閉通知' : '已開啟通知'); await noticesPage(page, onRead); } catch (e) { toast(e.message); b.disabled = false; }
  };
  if (d.items.some((n) => !n.read_at)) { await api('/notices/read', { method: 'POST', body: { upTo: d.items[0].id } }); onRead?.(); }
}
