// Web lookups through a hidden, throwaway browser window on this computer. No cookies are kept.
import { BrowserWindow, session } from 'electron'; import dns from 'node:dns/promises'; import net from 'node:net';
export function isPrivate(ip) {
  if (net.isIPv6(ip)) { const v = ip.toLowerCase(); const m = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); if (m) return isPrivate(m[1]); return v === '::1' || v === '::' || /^(f[cd]|fe[89ab]|::ffff:|64:ff9b|ff)/.test(v); }
  const [a, b] = ip.split('.').map(Number); return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128);
}
const testHosts = new Set((process.env.GEIST_TEST_HOSTS || '').split(',').filter(Boolean));
export async function safe(url) {
  const u = new URL(url); if (!['http:', 'https:'].includes(u.protocol)) return false; if (testHosts.has(u.host)) return true; const h = u.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (net.isIP(h)) return !isPrivate(h); if (!h.includes('.') || /\.(local|internal|localhost|lan|home)$/i.test(h)) return false;
  try { return !(await dns.lookup(h, { all: true })).some((x) => isPrivate(x.address)); } catch { return true; } // cannot resolve here: the page load will fail or go through a proxy
}
/** Keep a browsing session away from this computer's own network and from its camera, microphone and location. */
export function fence(ses, skip = []) {
  ses.setPermissionRequestHandler((_, __, cb) => cb(false)); ses.setPermissionCheckHandler(() => false); const ok = new Map();
  ses.webRequest.onBeforeRequest(async (d, cb) => { if (/^(data|blob|about):/.test(d.url)) return cb({}); if (skip.includes(d.resourceType)) return cb({ cancel: true }); try { const h = new URL(d.url).origin.replace(/^ws/, 'http'); if (!ok.has(h)) { if (ok.size > 2000) ok.clear(); ok.set(h, safe(h)); } cb({ cancel: !(await ok.get(h)) }); } catch { cb({ cancel: true }); } });
}
const SEARCH = (process.env.GEIST_SEARCH_URL ? [process.env.GEIST_SEARCH_URL] : ['https://html.duckduckgo.com/html/?q=', 'https://www.bing.com/search?q=']);
export function createWeb(extract) {
  let ses; const get = () => { if (ses) return ses; ses = session.fromPartition('web-reader'); ses.on('will-download', (e) => e.preventDefault()); fence(ses, ['image', 'media', 'font']); return ses; };
  async function visit(url, js, signal, ms = 20000) {
    const w = new BrowserWindow({ show: false, width: 1200, height: 1600, webPreferences: { session: get(), sandbox: true, contextIsolation: true, nodeIntegration: false, disableDialogs: true, webSecurity: true } }); w.webContents.setAudioMuted(true); w.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.setUserAgent(w.webContents.getUserAgent().replace(/ (cheapgeist|Electron)\/\S+/gi, ''));
    const abort = () => w.destroy(); signal?.addEventListener('abort', abort, { once: true });
    try { await Promise.race([w.loadURL(url).catch((e) => { if (e.code !== 'ERR_ABORTED') throw new Error(`Could not open the page (${e.code || e.message}).`); }), new Promise((r) => setTimeout(r, ms))]); if (w.isDestroyed()) throw new Error('Stopped.'); await new Promise((r) => setTimeout(r, 500)); return await Promise.race([w.webContents.executeJavaScriptInIsolatedWorld(7, [{ code: js }]), new Promise((_, r) => setTimeout(() => r(new Error('The page took too long.')), 8000))]); }
    finally { signal?.removeEventListener('abort', abort); if (!w.isDestroyed()) w.destroy(); }
  }
  const GRAB = `(()=>{const o=[];const add=(a,t)=>{let u=a.href;try{const x=new URL(u);if(x.searchParams.get('uddg'))u=x.searchParams.get('uddg');if(/bing\\.com$/.test(x.hostname)&&x.searchParams.get('u')){const b=x.searchParams.get('u').slice(2).replace(/-/g,'+').replace(/_/g,'/');u=atob(b)}}catch{}if(!/^https?:/.test(u)||/duckduckgo\\.com\\/y\\.js|bing\\.com\\/aclick/.test(u)||o.some(x=>x.url===u))return;o.push({title:a.innerText.trim(),url:u,text:(t?.innerText||'').trim().slice(0,400)})};document.querySelectorAll('.result:not(.result--ad)').forEach(r=>{const a=r.querySelector('a.result__a');a&&add(a,r.querySelector('.result__snippet'))});document.querySelectorAll('li.b_algo').forEach(r=>{const a=r.querySelector('h2 a');a&&add(a,r.querySelector('.b_caption p,p'))});return o.slice(0,10)})()`;
  const READ = `(()=>{const d=document;d.querySelectorAll('script,style,noscript,nav,footer,aside,iframe,svg,[aria-hidden=true],[role=navigation],[role=dialog]').forEach(e=>e.remove());const pick=[...d.querySelectorAll('article,main,[role=main]')].sort((a,b)=>b.innerText.length-a.innerText.length)[0];const el=pick&&pick.innerText.length>400?pick:d.body;return{title:d.title,url:location.href,text:(el?.innerText||'').replace(/\\n{3,}/g,'\\n\\n').trim()}})()`;
  return {
    async search(q, signal) { let err; for (const s of SEARCH) { try { const r = await visit(s + encodeURIComponent(q), GRAB, signal); if (r.length) return r; } catch (e) { if (signal?.aborted) throw e; err = e; } } if (err) throw new Error(`Search is not available right now. ${err.message}`); return []; },
    async read(url, signal) {
      if (!(await safe(url).catch(() => false))) throw new Error('Cheapgeist only opens public web pages.');
      if (/\.pdf($|\?)/i.test(url)) { const r = await get().fetch(url, { signal }); if (!r.ok) throw new Error(`The site answered ${r.status}.`); const b = Buffer.from(await r.arrayBuffer()); if (b.length > 40e6) throw new Error('This PDF is too big.'); return { title: decodeURIComponent(url.split('/').pop()), url, text: (await extract('page.pdf', b)).text }; }
      const r = await visit(url, READ, signal); if (!r.text) throw new Error('The page had no readable text.'); return r;
    },
  };
}
