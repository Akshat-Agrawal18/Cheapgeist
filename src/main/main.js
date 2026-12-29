import { app, BrowserWindow, ipcMain, protocol, safeStorage, dialog, shell, desktopCapturer, Tray, Menu, globalShortcut, Notification, nativeTheme, nativeImage, session, clipboard, powerSaveBlocker, screen } from 'electron';
import path from 'node:path'; import fs from 'node:fs'; import { randomBytes } from 'node:crypto'; import JSZip from 'jszip';
import { createStore, uid, thread, plain, parseSkill } from './store.js'; import { createExtractor, MIME, ext } from './extract.js'; import { createWeb } from './web.js'; import { createConnectors } from './mcp.js';
import { builtinTools } from './tools.js'; import { createEngine, friendlyError } from './engine.js'; import { listModels } from './adapters.js'; import { createScheduler, nextRun } from './schedule.js';
import { createBrowser, browserTools } from './browser.js'; import { createScreen, screenTools } from './screen.js'; import { createPlugins } from './plugins.js'; import HANDS from './hands.ps1'; import SHELF from '../shared/plugins.json';
import { countUser } from './count.js'; import { createRuntime } from './runtime.js'; import { createUpdates, releasePage, RELEASES } from './updates.js'; import { readExtension, unpack } from './extensions.js'; import { searchRegistry } from './registry.js'; import { HOME_CALLBACK, openRouterKey } from './oauth.js'; import DIRECTORY from '../shared/connectors.json';
import { createTasks, createSidekick } from './sidekick.js'; import { createRemote, addresses, pairLink, newKey } from './remote.js'; import qrcode from 'qrcode-generator';
import { localHost, inBackup, runLine } from './safety.js'; import { PROVIDERS, providerById, pickDefault, isChatModel, cleanKey } from '../shared/providers.js'; import { ANTHROPIC_PRICES } from './prices.js';

if (process.env.GEIST_DATA) app.setPath('userData', process.env.GEIST_DATA);
else { // versions before 1.2 were called Sprig: keep using their folder, so chats and keys stay where they are
  const old = path.join(app.getPath('appData'), 'Sprig'); if (fs.existsSync(path.join(old, 'data', 'settings.json')) && !fs.existsSync(path.join(app.getPath('userData'), 'data', 'settings.json'))) app.setPath('userData', old);
}
if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('app.sprig.desktop'); // the first name; changing it would install a second copy beside the old one
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }, { scheme: 'artifact', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const DIST = import.meta.dirname ?? __dirname, UI = path.join(DIST, 'ui'), FRAME = path.join(DIST, 'frame');
const APP_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src blob:; worker-src 'self' blob:; frame-src artifact:; base-uri 'none'; form-action 'none'";
const ART_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' artifact: https://cdnjs.cloudflare.com https://cdn.jsdelivr.net blob:; style-src 'unsafe-inline' artifact: https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com https://cdnjs.cloudflare.com; img-src data: blob:; media-src data: blob:; worker-src blob:; connect-src data: blob:; form-action 'none'; base-uri 'none'";
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2', svg: 'image/svg+xml', png: 'image/png', map: 'application/json' };
const pages = new Map(); // artifact pages waiting to be shown, by unguessable token
let win, quick, tray, quitting = false, store, engine, mcp, extract, web, scheduler, browser, hands, plugins, updates, tasks, sidekick, remote, keepAwake = null, phoneAwake = null, prices = {};
const testMode = !!process.env.GEIST_DATA;

function serve(root, rel, headers) { const f = path.normalize(path.join(root, rel)); if (!f.startsWith(root + path.sep) || !fs.existsSync(f)) return new Response('Not found', { status: 404 }); return new Response(fs.readFileSync(f), { headers: { 'content-type': TYPES[ext(f)] || 'application/octet-stream', 'x-content-type-options': 'nosniff', ...headers } }); }
const send = (chat, e) => { remote?.emit(chat, e); for (const w of [win, quick, ...(browser?.windows() || [])]) if (w && !w.isDestroyed()) w.webContents.send('ev', chat, e); };

let util; // the page that turns PDFs into text
// A hidden window reads PDFs. It is closed again after a quiet minute, so it doesn't hold memory for the rest of the day.
let pdfRest = null, pdfBusy = 0;
async function pdfToText(buf) {
  clearTimeout(pdfRest); pdfBusy++;
  try {
    if (!util || util.isDestroyed()) { util = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } }); util.ready = util.loadURL('app://cheapgeist/util.html'); }
    await util.ready.catch((e) => { util?.destroy(); util = null; throw e; }); return await util.webContents.executeJavaScript(`pdfText(${JSON.stringify(buf.toString('base64'))})`);
  } finally { if (!--pdfBusy) pdfRest = setTimeout(() => { util?.destroy(); util = null; }, 60e3); }
}
async function toPdf(html) { const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } }); const token = putPage(html, 'default-src \'none\'; style-src \'unsafe-inline\'; img-src data:'); try { await w.loadURL(`artifact://page/${token}`); return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.8, bottom: 0.8, left: 0.8, right: 0.8 } }); } finally { w.destroy(); pages.delete(token); } }
async function runJs(code, files) {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: 'js-runner', disableDialogs: true } }); const token = putPage('<!doctype html>', "default-src 'none'; script-src 'unsafe-eval' 'unsafe-inline' blob:; worker-src blob:"); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault());
  const ses = w.webContents.session; if (!ses.protocol.isProtocolHandled('artifact')) { ses.protocol.handle('artifact', artifactHandler); ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(artifact|devtools|data|blob):/.test(d.url) })); }
  try { await w.loadURL(`artifact://page/${token}`);
    // The code runs in a worker: a page could open a WebRTC connection, which the content rules do not cover, and a worker cannot.
    const worker = `onmessage=async({data})=>{const out=[];const f=(v)=>typeof v==='string'?v:(()=>{try{return JSON.stringify(v,null,1)??String(v)}catch{return String(v)}})();for(const k of ['log','info','warn','error','table'])console[k]=(...a)=>out.push(a.map(f).join(' '));try{const A=Object.getPrototypeOf(async function(){}).constructor;const r=await new A('files',data.code)(data.files);if(r!==undefined)out.push(f(r))}catch(e){out.push('Error: '+(e&&e.stack||e))}postMessage(out.join('\\n')||'(no output)')}`;
    const js = `new Promise((done)=>{const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}],{type:'text/javascript'})));w.onmessage=(e)=>done(String(e.data));w.onerror=(e)=>done('Error: '+e.message);w.postMessage(${JSON.stringify({ code, files })})})`;
    let t; const late = new Promise((_, r) => { t = setTimeout(() => { w.webContents.forcefullyCrashRenderer(); r(new Error('The code ran for more than 20 seconds and was stopped.')); }, 20000); }); try { return await Promise.race([w.webContents.executeJavaScript(js), late]); } finally { clearTimeout(t); }
  } finally { pages.delete(token); if (!w.isDestroyed()) w.destroy(); }
}
function putPage(html, csp) { const t = randomBytes(18).toString('hex'); pages.set(t, { html, csp }); if (pages.size > 60) pages.delete(pages.keys().next().value); return t; }
function artifactHandler(req) { const u = new URL(req.url); if (u.host === 'rt') return serve(FRAME, u.pathname.slice(1), { 'access-control-allow-origin': '*' }); const p = pages.get(u.pathname.slice(1)); if (!p) return new Response('Gone', { status: 404 }); return new Response(p.html, { headers: { 'content-type': TYPES.html, 'content-security-policy': p.csp || ART_CSP, 'x-content-type-options': 'nosniff' } }); }

const inline = (s) => JSON.stringify(s).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const ERR = `<script>addEventListener('error',e=>parent.postMessage({cheapgeist:'error',text:String(e.message)},'*'));addEventListener('unhandledrejection',e=>parent.postMessage({cheapgeist:'error',text:String(e.reason)},'*'));document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href^="http"]');if(a){e.preventDefault();parent.postMessage({cheapgeist:'link',url:a.href},'*')}},true)</script>`;
function framePage(type, content, dark) {
  const base = `<meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">${ERR}`;
  if (type === 'html') return /<head[^>]*>/i.test(content) ? content.replace(/<head[^>]*>/i, (m) => m + base) : /^\s*<!doctype[^>]*>/i.test(content) ? content.replace(/^\s*<!doctype[^>]*>/i, (m) => m + base) : `<!doctype html>${base}${content}`;
  if (type === 'svg') return `<!doctype html>${base}<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:${dark ? '#121715' : '#F7F6F2'}}svg{max-width:100%;max-height:100vh;height:auto}</style>${content}`;
  if (type === 'mermaid') return `<!doctype html>${base}<style>body{margin:24px;display:grid;place-items:center;min-height:calc(100vh - 48px);background:${dark ? '#121715' : '#F7F6F2'}}</style><div id=root></div><script>window.SRC=${inline(content)};window.DARK=${!!dark}</script><script src="artifact://rt/mermaid.js"></script>`;
  return `<!doctype html>${base}<style>body{margin:0}</style><div id=root></div><script>window.SRC=${inline(content)}</script><script src="artifact://rt/tailwind.js"></script><script src="artifact://rt/react.js"></script>`;
}

/* ---------- windows ---------- */
const bg = () => (dark() ? '#121715' : '#F7F6F2'); const dark = () => nativeTheme.shouldUseDarkColors;
const overlay = () => ({ color: '#00000000', symbolColor: dark() ? '#EDEFEB' : '#1E2421', height: 40 });
function guard(w) { w.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); w.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: 'deny' }; }); w.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://cheapgeist/')) { e.preventDefault(); openLink(url); } }); w.webContents.on('will-attach-webview', (e) => e.preventDefault()); }
const openLink = (url) => { if (testMode) { (globalThis.opened ??= []).push(url); return; } try { if (['https:', 'http:', 'mailto:'].includes(new URL(url).protocol)) shell.openExternal(url); } catch {} };
const prefs = { preload: path.join(DIST, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true };
function createWindow(show = true) {
  let b = {}; try { b = JSON.parse(fs.readFileSync(store.path('window.json'), 'utf8')); const d = screen.getDisplayMatching(b).workArea; if (b.x > d.x + d.width - 80 || b.y > d.y + d.height - 80) b = {}; } catch {}
  win = new BrowserWindow({ width: 1240, height: 820, ...b, minWidth: 420, minHeight: 520, show: false, backgroundColor: bg(), title: 'Cheapgeist', icon: path.join(DIST, 'icon.png'), titleBarStyle: 'hidden', ...(process.platform === 'darwin' ? {} : { titleBarOverlay: overlay() }), webPreferences: prefs });
  guard(win); win.loadURL('app://cheapgeist/index.html'); if (show) { const w = win; const t = setTimeout(() => { if (!w.isDestroyed()) w.show(); }, 5000); w.once('ready-to-show', () => { clearTimeout(t); w.show(); }); } // some graphics drivers never say they are ready
  win.on('close', (e) => { try { fs.writeFileSync(store.path('window.json'), JSON.stringify(win.getNormalBounds())); } catch {} if (!quitting && (store.settings().tray || store.settings().phone) && tray) { e.preventDefault(); win.hide(); } });
  win.webContents.on('render-process-gone', (_, d) => { if (d.reason !== 'clean-exit') win.reload(); });
}
const showMain = () => { if (!win || win.isDestroyed()) createWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } };
function showQuick() {
  if (!store.settings().onboarded) return showMain(); if (quick && !quick.isDestroyed()) { if (quick.isVisible()) return quick.hide(); } else { quick = new BrowserWindow({ width: 660, height: 172, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, show: false, transparent: true, webPreferences: prefs }); guard(quick); quick.loadURL('app://cheapgeist/index.html?quick=1'); quick.on('blur', () => { if (!testMode) quick.hide(); }); }
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; quick.setPosition(Math.round(d.x + (d.width - 660) / 2), Math.round(d.y + d.height * 0.26)); const go = () => { quick.show(); quick.focus(); quick.webContents.send('ev', null, { type: 'quick' }); }; quick.webContents.isLoading() ? quick.webContents.once('did-finish-load', go) : go();
}
let quickNow = null;
function applySettings(s) {
  nativeTheme.themeSource = s.theme; if (!s.screen) hands?.finish(hands.active()); if (win && !win.isDestroyed()) { win.setBackgroundColor(bg()); if (process.platform !== 'darwin') win.setTitleBarOverlay(overlay()); }
  if (quickNow) globalShortcut.unregister(quickNow); quickNow = s.quickKey; let ok = true; if (s.quickKey) { try { ok = globalShortcut.register(s.quickKey, showQuick); } catch { ok = false; } }
  if (s.phone) { if (!store.getSecret('phone:key')) store.setSecret('phone:key', newKey()); remote?.start({ wifi: s.phoneWifi }); } else remote?.stop();
  const hold = s.phone && s.phoneAwake; if (hold && phoneAwake === null) phoneAwake = powerSaveBlocker.start('prevent-app-suspension'); else if (!hold && phoneAwake !== null) { powerSaveBlocker.stop(phoneAwake); phoneAwake = null; }
  if ((s.tray || s.phone) && !tray) { tray = new Tray(nativeImage.createFromPath(path.join(DIST, 'icon.png')).resize({ width: 18, height: 18 })); tray.setToolTip('Cheapgeist'); tray.on('click', showMain); tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Cheapgeist', click: showMain }, { label: 'Quick question', click: showQuick }, { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }])); } else if (!s.tray && !s.phone && tray) { tray.destroy(); tray = null; }
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.openAtLogin, args: ['--hidden'] }); return ok;
}
function popup(chat, title, body) { if (win?.isFocused() || !Notification.isSupported()) return; const n = new Notification({ title, body: body || '' }); n.on('click', () => { showMain(); send(null, { type: 'open', chat }); }); n.show(); }
function notify(chat, kind, text) {
  if (kind === 'ask' && hands?.active() === chat.id) showMain(); if (chat.private || chat.quiet) return; const title = kind === 'ask' ? 'Cheapgeist has a question' : chat.title || 'Your answer is ready';
  if (kind === 'ask' || chat.schedule || chat.fromPhone) remote?.notice(title, text, chat.id);
  if (kind === 'ask' || (win && !win.isDestroyed() && !win.isFocused()) || !win?.isVisible()) popup(chat.id, title, text);
}
// Sidekick's own news: background tasks, briefs and check-ins.
const tell = (kind, title, text, chat) => { remote?.notice(title, text, chat); popup(chat, title, text); };

/* ---------- prices ---------- */
const price = (provider, model) => { if (provider === 'ollama') return { in: 0, out: 0 }; const m = (store.providers()[provider]?.models || []).find((x) => x.id === model); if (m?.price && m.price.in >= 0) return m.price; if (provider === 'anthropic') return ANTHROPIC_PRICES[model.replace(/-\d{8}$/, '')] || null; const ns = { google: 'google', openai: 'openai', mistral: 'mistralai', deepseek: 'deepseek', xai: 'x-ai' }[provider]; return ns ? prices[`${ns}/${model}`] || null : null; };
async function loadPrices() { try { const c = JSON.parse(fs.readFileSync(store.path('prices.json'), 'utf8')); prices = c.list; if (Date.now() - c.ts < 864e5) return; } catch {} if (!store.settings().priceList || !store.settings().onboarded || testMode) return; try { const r = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(15000) }); const list = {}; for (const m of (await r.json()).data) if (!m.id.includes(':')) list[m.id] = { in: +m.pricing.prompt * 1e6, out: +m.pricing.completion * 1e6 }; prices = list; fs.writeFileSync(store.path('prices.json'), JSON.stringify({ ts: Date.now(), list })); } catch {} }

/* ---------- new versions ---------- */
const tellUpdate = (update) => send(null, { type: 'update', update });
function lookForUpdate() { if (testMode && !process.env.GEIST_UPDATE_URL) return; updates.auto().then(tellUpdate).catch(() => {}); }

/* ---------- what the interface may ask for ---------- */
const need = (id) => { const c = store.chat(id); if (!c) throw new Error('This chat no longer exists.'); return c; };
const view = (c) => { const { undo, busy, ...r } = c; return { ...r, undoable: Object.keys(undo || {}), running: engine.running().includes(c.id) }; };
const providerView = () => PROVIDERS.map(({ match, prefer, ...p }) => { const c = store.providers()[p.id]; return { ...p, connected: !!c, hasKey: !!store.getSecret(`provider:${p.id}`), base: c?.base || p.base, models: (c?.models || []).map((m) => ({ ...m, price: price(p.id, m.id) })) }; });
const launch = (chat, o) => { engine.run(chat, o).catch((e) => send(chat.id, { type: 'failed', text: e.message })); awake(); };
function awake() { const on = engine.running().length > 0; if (on && keepAwake === null) keepAwake = powerSaveBlocker.start('prevent-app-suspension'); else if (!on && keepAwake !== null) { powerSaveBlocker.stop(keepAwake); keepAwake = null; } }
async function takeFile(owner, name, buf) { if (buf.length > 100e6) throw new Error(`${name} is over 100 MB.`); const e = ext(name); if (MIME[e]?.startsWith('image/') && buf.length > 20e6) throw new Error('This picture is over 20 MB.'); const { mime, text } = await extract(name, buf); return store.putFile(owner, name, mime, buf, text); }
const boot = () => ({ settings: store.settings(), tasks: tasks.list(), providers: providerView(), chats: store.index(), projects: store.projects(), version: app.getVersion(), update: updates.known(), platform: process.platform, running: engine.running(), dark: dark(), encrypted: safeStorage.isEncryptionAvailable(), canCount: !testMode && process.env.DO_NOT_TRACK !== '1' });
const count = () => { if (!testMode) countUser({ store }).catch(() => {}); };

const api = {
  boot, setSettings: (v) => { const before = store.settings().sidekick; const s = store.setSettings(v); if (v.sidekick) sidekick.changed(before, s.sidekick); const quickOk = applySettings(s); if ('updateCheck' in v || 'onboarded' in v) { tellUpdate(updates.known()); lookForUpdate(); } if (v.countMe) count(); return { ...s, quickOk }; },
  async checkUpdate() { const r = await updates.check(); tellUpdate(r.newer ? { version: r.latest } : null); return r; },
  openUpdate: () => { const v = updates.latest(); openLink(v ? releasePage(v) : RELEASES); },
  openLink, clipboard: () => clipboard.readText().slice(0, 500), copy: (t) => clipboard.writeText(String(t)),
  async copyImage(t) { clipboard.writeImage(nativeImage.createFromDataURL(t)); },
  // providers
  async connect(id, { key, base } = {}) {
    const p = providerById(id); if (!p) throw new Error('Unknown provider'); const old = store.providers()[id]; const b = (base || old?.base || p.base).trim().replace(/\/$/, ''); const moved = p.custom && old && b !== (old.base || p.base); // a saved key stays with the address it was typed for
    const k = key ? cleanKey(key) : moved ? '' : store.getSecret(`provider:${id}`);
    if (p.custom) { let u; try { u = new URL(b); } catch { throw new Error('Type the full web address, starting with https://'); } if (u.protocol !== 'https:' && !(u.protocol === 'http:' && localHost(u.hostname))) throw new Error('For your safety the address must start with https://'); }
    if (!k && !p.local && !p.custom) throw new Error('Paste your key first.');
    let models; try { models = await listModels(p, { key: k, base: b }); } catch (e) { const f = friendlyError(e, p); throw new Error(`${f.title}. ${f.text}`); }
    models = models.filter((m) => isChatModel(m.id)); if (!models.length && !p.local) throw new Error('This key works, but it has no chat models.');
    if (k || moved) store.setSecret(`provider:${id}`, k); store.setProvider(id, { base: b === p.base ? undefined : b, models, at: Date.now() });
    const s = store.settings(); const def = pickDefault(p, models); if (def && (!s.provider || !store.providers()[s.provider])) store.setSettings({ provider: id, model: def, ...(p.local ? { effort: 'low' } : {}) }); return { providers: providerView(), settings: store.settings(), model: def };
  },
  async signInProvider(id) { // the person pressed “Sign in”: their browser opens, and the key comes back here by itself
    if (!providerById(id)?.signIn) throw new Error('Unknown provider'); joining?.abort(); const ac = (joining = new AbortController());
    const test = testMode && process.env.GEIST_OPENROUTER_URL; const base = test ? `${test}/api/v1` : providerById(id).base;
    let key; try { key = await openRouterKey(openLink, ac.signal, { site: test || undefined, api: base }); } catch (e) { if (ac.signal.aborted) return null; throw e; }
    if (ac.signal.aborted) return null; const r = await api.connect(id, { key, base }); showMain(); return r;
  },
  cancelProviderSignIn: () => { joining?.abort(); },
  useProvider(id) { const c = store.providers()[id]; const m = pickDefault(providerById(id), c.models); return store.setSettings({ provider: id, model: m }); },
  disconnect(id) { store.setSecret(`provider:${id}`, ''); store.setProvider(id, null); if (store.settings().provider === id) { const n = Object.keys(store.providers())[0]; store.setSettings(n ? { provider: n, model: pickDefault(providerById(n), store.providers()[n].models) } : { provider: null, model: null }); } return { providers: providerView(), settings: store.settings() }; },
  async ollamaUp() { try { const r = await fetch(`${store.providers().ollama?.base || providerById('ollama').base}/api/tags`, { signal: AbortSignal.timeout(1500) }); return { up: r.ok, models: ((await r.json()).models || []).map((m) => m.name) }; } catch { return { up: false, models: [] }; } },
  async ollamaPull(name) { if (!/^[\w./:-]{1,120}$/.test(name)) throw new Error('That is not a model name.'); const r = await fetch(`${providerById('ollama').base}/api/pull`, { method: 'POST', body: JSON.stringify({ model: name }) }); if (!r.ok) throw new Error(await r.text()); let buf = ''; const dec = new TextDecoder(); for await (const c of r.body) { buf += dec.decode(c, { stream: true }); const ls = buf.split('\n'); buf = ls.pop(); for (const l of ls) if (l.trim()) { const e = JSON.parse(l); if (e.error) throw new Error(e.error); send(null, { type: 'pull', name, status: e.status, pct: e.total ? Math.round((e.completed || 0) / e.total * 100) : null }); } } return true; },
  // chats
  chats: () => store.index(), chat: (id) => view(need(id)),
  newChat: (v = {}) => { const { project, mode, folder, private: priv, provider, model, effort, style, web: w, research, permission } = v; if (folder && !allowedFolders.has(folder) && !store.index().some((m) => store.chat(m.id)?.folder === folder)) throw new Error('Choose the folder first.'); return view(store.newChat({ project, mode, folder, private: priv, provider, model, effort, style, web: w, research, permission })); },
  setChat: (id, v) => { const c = need(id); const ok = ['title', 'starred', 'project', 'provider', 'model', 'effort', 'style', 'web', 'research', 'permission', 'leaf']; for (const k of ok) if (k in v) c[k] = v[k]; if (v.title) c.renamed = true; if (Object.keys(c.messages).length) store.saveChat(c, false); return view(c); },
  deleteChats: (ids) => { for (const id of ids) { engine.stop(id); store.deleteChat(id); } return store.index(); },
  send: (id, { text, files, edit }) => { const c = need(id); if (c.busy) throw new Error('Wait for the answer, or press Stop.'); const m = engine.addUser(c, { text: String(text || ''), files: files || [], ...(edit ? { parent: c.messages[edit].parent } : {}) }); launch(c); return view(c) && m; },
  retry: (id, msgId, o = {}) => { const c = need(id); if (c.busy) throw new Error('Wait for the answer, or press Stop.'); c.leaf = c.messages[msgId].parent; launch(c, o); },
  resume: (id) => { const c = need(id); launch(c, { resume: c.leaf }); },
  pickBranch: (id, msgId) => { const c = need(id); let cur = msgId; for (;;) { const kids = Object.values(c.messages).filter((m) => m.parent === cur).sort((a, b) => b.ts - a.ts); if (!kids.length) break; cur = kids[0].id; } c.leaf = cur; store.saveChat(c, false); return view(c); },
  rate: (id, msgId, v) => { const c = need(id); c.messages[msgId].rating = v; store.saveChat(c, false); },
  stop: (id) => engine.stop(id), answer: (askId, v) => engine.answer(askId, v), undo: (id, msgId) => engine.undo(need(id), msgId), nudge: (id, text) => engine.nudge(id, text),
  // sidekick and the task list
  sidekick: () => sidekick.chat().id, tasks: () => tasks.list(), addTask: ({ title, about, due } = {}) => tasks.add({ title, about, due }), setTask: (id, { state, title, note, due } = {}) => tasks.set(id, { state, title, note, due }),
  removeTask: (id) => { const t = tasks.get(id); if (t?.chat) engine.stop(t.chat); tasks.remove(id); }, startTask: (id) => sidekick.start(null, { id }),
  recentFolders: () => [...new Set([...store.schedules().map((s) => s.folder), ...store.index().slice(0, 150).map((m) => store.chat(m.id)?.folder)].filter(Boolean))].filter((f) => fs.existsSync(f)).slice(0, 8),
  // the phone link
  phone() {
    const s = store.settings(); const list = s.phone ? addresses({ wifi: s.phoneWifi }) : []; const link = s.phone && list[0] && remote.on ? pairLink(list[0].ip, remote.port(), store.getSecret('phone:key')) : null;
    let qr = null; if (link) { const q = qrcode(0, 'M'); q.addData(link); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 12, scalable: true }); }
    return { on: remote.on, error: remote.error, addresses: list, link, qr };
  },
  phoneForget() { remote.forget(); return api.phone(); },
  search: (q) => store.search(q),
  // files
  addFile: (owner, name, bytes) => takeFile(owner, name, Buffer.from(bytes)), fileText: (f) => store.fileText(f).slice(0, 200000), fileData: (f) => `data:${f.mime};base64,${store.fileBytes(f).toString('base64')}`,
  async pickFolder() { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a folder' }); if (r.canceled) return null; allowedFolders.add(r.filePaths[0]); return r.filePaths[0]; },
  async saveMade(chat, made) { const src = madePath(chat, made); const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), made.name) }); if (r.canceled) return null; fs.copyFileSync(src, r.filePath); return r.filePath; },
  async openMade(chat, made) { const dir = path.join(app.getPath('temp'), 'cheapgeist'); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, path.basename(made.name)); fs.copyFileSync(madePath(chat, made), f); if (/\.(docx|xlsx|pptx|pdf|csv|txt|md|png|jpg|json)$/i.test(f)) { const e = await shell.openPath(f); if (e) throw new Error(e); } else shell.showItemInFolder(f); },
  async saveText(name, text) { const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), path.basename(name).replace(/[<>:"|?*/\\]/g, '_')) }); if (r.canceled) return null; fs.writeFileSync(r.filePath, text); return r.filePath; },
  openFolder: (id) => shell.openPath(need(id).folder),
  frame: (type, content, isDark) => `artifact://page/${putPage(framePage(type, String(content), isDark))}`,
  // projects
  projects: () => store.projects(), saveProject: (v) => { const old = v.id ? store.project(v.id) : {}; const { id, name, about, instructions, starred } = v; return store.saveProject({ ...old, ...Object.fromEntries(Object.entries({ id, name, about, instructions, starred }).filter(([, x]) => x !== undefined)) }); }, deleteProject: (id) => { store.deleteProject(id); return store.projects(); },
  addProjectFile: async (id, name, bytes) => { const f = await takeFile(id, name, Buffer.from(bytes)); const p = store.project(id); return store.saveProject({ ...p, files: [...p.files, f] }); }, addProjectText: (id, name, text) => { const p = store.project(id); return store.saveProject({ ...p, files: [...p.files, store.putFile(id, `${name}.txt`, 'text/plain', Buffer.from(text), text)] }); },
  dropProjectFile: (id, fid) => { const p = store.project(id); const f = p.files.find((x) => x.id === fid); if (f) store.dropFile(f); return store.saveProject({ ...p, files: p.files.filter((x) => x.id !== fid) }); },
  // memory, skills, connectors, schedules
  memory: () => store.memory(), setMemory: (v) => { store.setMemory(v); return v; },
  skills: () => store.skills(), saveSkill: (id, raw) => { store.saveSkill(id, raw); return store.skills(); }, toggleSkill: (id, off) => { store.toggleSkill(id, off); return store.skills(); }, deleteSkill: (id) => { store.deleteSkill(id); return store.skills(); },
  async importSkill(name, bytes) { const buf = Buffer.from(bytes); if (/\.md$/i.test(name)) store.saveSkill(null, buf.toString('utf8')); else { const z = await JSZip.loadAsync(buf); const main = Object.keys(z.files).filter((n) => /(^|\/)SKILL\.md$/i.test(n)).sort((a, b) => a.length - b.length)[0]; if (!main) throw new Error('This file has no SKILL.md inside, so it is not a skill.'); const root = main.replace(/SKILL\.md$/i, ''); const extra = {}; let size = 0; for (const [n, f] of Object.entries(z.files)) if (!f.dir && n.startsWith(root) && n !== main) { const b = await f.async('nodebuffer'); size += b.length; if (size > 30e6) throw new Error('This skill is too big.'); extra[n.slice(root.length)] = b; } store.saveSkill(null, await z.file(main).async('string'), extra); } return store.skills(); },
  connectors: () => mcp.state(),
  directory: () => ({ list: DIRECTORY, callback: HOME_CALLBACK }), findConnectors: (q, cursor) => searchRegistry(String(q || '').slice(0, 100), cursor),
  /** Add or change a connector, then connect. The person has just pressed a button, so signing in may open the browser. */
  async saveConnector(v) {
    if (!v.name?.trim()) throw new Error('Give it a name.'); if (!v.url && !v.command) throw new Error('Add a web address or a command.'); if (v.url) { try { new URL(v.url); } catch { throw new Error('Type the full web address, starting with https://'); } }
    const list = store.connectors(); const old = list.find((c) => c.id === v.id); const id = old?.id || uid(); const c = { ...old, id, name: v.name.trim(), url: v.url || undefined, command: v.command || undefined, args: (v.args || []).map(String), scope: v.scope || old?.scope, from: v.from || old?.from, off: false };
    if (v.command && (old?.command !== c.command || JSON.stringify(old?.args) !== JSON.stringify(c.args)) && !(await mayRun(c.name, runLine({ command: v.command, args: c.args })))) return mcp.state();
    if (old && (old.url !== c.url || old.command !== c.command || JSON.stringify(old.args) !== JSON.stringify(c.args))) delete c.rules; // "always allow" was for what it was before
    if (old?.url && old.url !== c.url && !v.secrets) store.setSecret(`connector:${id}`, ''); if (v.secrets) store.setSecret(`connector:${id}`, Object.keys(v.secrets).length ? JSON.stringify(v.secrets) : ''); if (v.own?.id) mcp.signIn.setOwn(c, v.own.id, v.own.secret);
    store.setConnectors(old ? list.map((x) => x.id === id ? c : x) : [...list, c]); await mcp.start(c, true); if (win && !win.isDestroyed() && c.url) showMain(); return mcp.state();
  },
  async signInConnector(id) { const c = store.connectors().find((x) => x.id === id); if (!c) throw new Error('This connector is gone.'); await mcp.start(c, true); showMain(); return mcp.state(); }, cancelSignIn: (id) => { mcp.cancel(id); },
  async openExtension(bytes) { const buf = Buffer.from(bytes); if (buf.length > 200e6) throw new Error('This extension is too big.'); const { run, ...x } = await readExtension(buf); const token = uid(); waiting.clear(); waiting.set(token, buf); return { ...x, token }; },
  async addExtension(token, values) { const buf = waiting.get(token); if (!buf) throw new Error('Open the extension again.'); const x = await readExtension(buf); const miss = x.config.find((f) => f.required && (values[f.id] == null || [].concat(values[f.id]).join('') === '')); if (miss) throw new Error(`Fill in “${miss.title}”.`); if (!(await mayRun(x.name, runLine(x.run)))) return mcp.state(); const id = uid(); await unpack(buf, store.path('extensions', id)); waiting.delete(token); store.setSecret(`connector:${id}`, JSON.stringify(values)); const c = { id, name: x.name, ext: x.run, about: x.about, version: x.version, off: false }; store.setConnectors([...store.connectors(), c]); await mcp.start(c, true); return mcp.state(); },
  async pickPath(kind) { const r = await dialog.showOpenDialog(win, { properties: [kind === 'directory' ? 'openDirectory' : 'openFile'] }); return r.canceled ? null : r.filePaths[0]; },
  connectorPrompt: (id, name, args) => mcp.prompt(id, name, args || {}), async connectorFile(owner, id, uri, name) { const r = await mcp.resource(id, uri); let n = path.basename(name || uri).replace(/[<>:"|?*/\\]/g, '_') || 'file'; if (r.text && !ext(n)) n += '.txt'; return takeFile(owner, n, r.bytes); },
  async toggleConnector(id, off) { store.setConnectors(store.connectors().map((c) => c.id === id ? { ...c, off } : c)); if (off) await mcp.stop(id); else await mcp.start(store.connectors().find((c) => c.id === id)); return mcp.state(); }, async deleteConnector(id) { await mcp.stop(id); mcp.signIn.forget(id); if (/^[\w-]+$/.test(id)) fs.rmSync(store.path('extensions', id), { recursive: true, force: true }); store.setSecret(`connector:${id}`, ''); store.setConnectors(store.connectors().filter((c) => c.id !== id)); return mcp.state(); }, ruleConnector: (id, tool, rule) => { store.setConnectors(store.connectors().map((c) => c.id === id ? { ...c, rules: { ...c.rules, [tool]: rule } } : c)); return mcp.state(); },
  schedules: () => store.schedules(), saveSchedule: (v) => { const { title, prompt, every, time, day, folder, provider, model, off, id } = v; if (folder && !allowedFolders.has(folder) && !store.schedules().some((x) => x.folder === folder)) throw new Error('Choose the folder first.'); const s = { ...store.schedules().find((x) => x.id === id), id: id || uid(), title, prompt, every, time, day, folder, provider, model, off: !!off }; s.next = nextRun(s); store.setSchedules([...store.schedules().filter((x) => x.id !== s.id), s]); return store.schedules(); }, deleteSchedule: (id) => { store.setSchedules(store.schedules().filter((s) => s.id !== id)); return store.schedules(); }, runSchedule: (id) => startSchedule(store.schedules().find((s) => s.id === id)),
  usage: () => store.usage(),
  async transcribe(bytes) { const s = store.settings(), key = (p) => store.getSecret(`provider:${p}`); const o = key('groq') ? ['https://api.groq.com/openai/v1', key('groq'), 'whisper-large-v3-turbo'] : key('openai') ? ['https://api.openai.com/v1', key('openai'), 'gpt-4o-mini-transcribe'] : null; if (!o) throw new Error('no-voice'); const f = new FormData(); f.append('file', new Blob([Buffer.from(bytes)], { type: 'audio/webm' }), 'voice.webm'); f.append('model', o[2]); const r = await fetch(`${o[0]}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${o[1]}` }, body: f, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error('The voice service could not listen to that. Try again.'); return (await r.json()).text; },
  canTranscribe: () => !!(store.getSecret('provider:groq') || store.getSecret('provider:openai')),
  improve: (text, provider, model) => engine.complete(provider, model, 'You turn a rough idea into clear standing instructions for an AI assistant. Reply with only the instructions.', text),
  // the browser, the mouse and keyboard, and plugins
  browserOpen: () => browser.show(), browserInfo: () => browser.info(), browserGo: (t) => browser.go(t), browserBack: () => browser.back(), browserReload: () => browser.reload(), browserStop: () => { const id = browser.holder(); if (id) engine.stop(id); }, browserClear: () => browser.clear(),
  plugins: () => plugins.state(), addShelfPlugin: (id) => plugins.addShelf(id), openPluginStore: (t) => plugins.openStore(t), closePluginStore: (r) => plugins.closeStore(r), lookPlugin: (r, n) => plugins.look(r, n), addPlugin: (t) => plugins.add(t), removePlugin: (id) => plugins.remove(id),
  // your data
  exportChat: async (id) => { const c = need(id); return api.saveText(`${c.title || 'chat'}.md`, `# ${c.title}\n\n${thread(c).map((m) => `**${m.role === 'user' ? 'You' : 'Assistant'}**\n\n${plain(m)}`).join('\n\n---\n\n')}\n`); },
  async exportAll() { const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), `Cheapgeist backup ${new Date().toISOString().slice(0, 10)}.zip`) }); if (r.canceled) return null; const z = new JSZip(); const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name), n = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(f, n); else if (inBackup(n)) z.file(n, fs.readFileSync(f)); } }; walk(store.root, ''); fs.writeFileSync(r.filePath, await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })); return r.filePath; },
  async importAll() { const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Cheapgeist backup', extensions: ['zip'] }], properties: ['openFile'] }); if (r.canceled) return 0; const z = await JSZip.loadAsync(fs.readFileSync(r.filePaths[0])); let n = 0; if (z.file('tasks.json')) { const have = new Set(tasks.list().map((t) => t.id)); const more = [].concat(JSON.parse(await z.file('tasks.json').async('string'))).filter((t) => t && /^\w+$/.test(t.id) && typeof t.title === 'string' && !have.has(t.id)).map((t) => ({ ...t, chat: t.chat && /^\w+$/.test(t.chat) ? t.chat : null, state: t.state === 'working' ? 'stopped' : t.state })); if (more.length) store.setTasks([...tasks.list(), ...more]); } for (const [k, f] of Object.entries(z.files)) { if (f.dir || !/^(chats|projects|files|made|skills)\//.test(k)) continue; const t = path.resolve(store.root, k); if (!t.startsWith(store.root + path.sep) || fs.existsSync(t)) continue; const b = await f.async('nodebuffer'); if (/^chats\/[\w-]+\.json$/.test(k)) { const c = JSON.parse(b); delete c.folder; delete c.allow; delete c.undo; delete c.permission; store.saveChat(c, false); n++; } else { fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, b); } } return n; },
  openData: () => shell.openPath(store.root), deleteAll: () => { for (const id of engine.running()) engine.stop(id); store.wipe(); return store.index(); },
  quickSend: (text) => { const c = store.newChat({}); engine.addUser(c, { text }); launch(c); quick?.hide(); showMain(); send(null, { type: 'open', chat: c.id }); }, quickHide: () => quick?.hide(),
};
const waiting = new Map(); // extensions opened but not added yet
let joining = null; // a model provider's sign-in that is waiting in the browser
async function mayRun(name, line) { if (line.length > 2000) throw new Error('This asks to run a command too long to show you in full, so it was not added.'); if (testMode && process.env.GEIST_TEST_YES) return true; const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Cancel', 'Add it'], defaultId: 0, cancelId: 0, title: 'Cheapgeist', message: `Let “${name}” run on this computer?`, detail: `It starts this program whenever Cheapgeist is open:\n\n${line}\n\nOnly add connectors from people you trust.` }); return r.response === 1; }
const allowedFolders = new Set(); if (testMode && process.env.GEIST_TEST_FOLDER) allowedFolders.add(process.env.GEIST_TEST_FOLDER);
const madePath = (chat, made) => { if (!/^\w+$/.test(made.id) || !/^[\w-]+$/.test(chat)) throw new Error('Bad file'); return store.path('made', chat, `${made.id}-${path.basename(made.name)}`); };
function startSchedule(s) { const c = store.newChat({ title: s.title, renamed: true, folder: s.folder, provider: s.provider, model: s.model, schedule: s.id }); engine.addUser(c, { text: s.prompt }); launch(c); send(null, { type: 'chats' }); return c.id; }

app.on('second-instance', showMain); app.on('activate', showMain); app.on('before-quit', () => { quitting = true; }); app.on('window-all-closed', () => { if (!tray) app.quit(); }); app.on('will-quit', () => { hands?.end(); globalShortcut.unregisterAll(); mcp?.stopAll(); remote?.stop(); });
app.on('web-contents-created', (_, wc) => wc.on('will-attach-webview', (e) => e.preventDefault()));
app.whenReady().then(async () => {
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  const plainKey = !safeStorage.isEncryptionAvailable(); const crypt = plainKey ? { enc: (s) => `p:${Buffer.from(s).toString('base64')}`, dec: (s) => Buffer.from(s.slice(2), 'base64').toString() } : { enc: (s) => safeStorage.encryptString(s).toString('base64'), dec: (s) => safeStorage.decryptString(Buffer.from(s, 'base64')) };
  store = createStore(path.join(app.getPath('userData'), 'data'), crypt);
  updates = createUpdates({ store, current: app.getVersion(), url: testMode ? process.env.GEIST_UPDATE_URL : undefined });
  protocol.handle('app', (req) => { const u = new URL(req.url); return u.host === 'cheapgeist' ? serve(UI, decodeURIComponent(u.pathname).slice(1) || 'index.html', { 'content-security-policy': APP_CSP }) : new Response('', { status: 404 }); });
  protocol.handle('artifact', artifactHandler);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb((wc === win?.webContents) && ((perm === 'media' && d.isMainFrame && !(d.mediaTypes || []).includes('video')) || perm === 'clipboard-sanitized-write') && d.isMainFrame)); session.defaultSession.setPermissionCheckHandler((wc, perm, origin, d) => wc === win?.webContents && d.isMainFrame !== false && ['media', 'clipboard-sanitized-write'].includes(perm));
  extract = createExtractor(pdfToText); web = createWeb((...a) => extract(...a)); mcp = createConnectors(store, () => send(null, { type: 'connectors' }), { openLink, runtime: createRuntime({ root: store.path('runtime'), npmZip: path.join(DIST, 'npm.zip'), forceOwn: !!process.env.GEIST_OWN_NODE }) });
  browser = createBrowser({ prefs, guard, background: bg, onEvent: (e) => send(null, e) });
  hands = createScreen({ dir: store.path('runtime'), script: HANDS, electron: { desktopCapturer, screen, globalShortcut, BrowserWindow }, onStop: (id) => engine.stop(id), hide: () => { let n = browser.minimize(); for (const w of [win, quick]) if (w && !w.isDestroyed() && w.isVisible() && !w.isMinimized()) { w === quick ? w.hide() : w.minimize(); n = true; } return n; }, back: () => { if (!quitting) showMain(); } });
  plugins = createPlugins({ store, shelf: SHELF, mayRun, connectors: { start: (c) => mcp.start(c), remove: (id) => api.deleteConnector(id) } });
  tasks = createTasks(store, () => send(null, { type: 'tasks', tasks: tasks.list() }));
  const tools = builtinTools({ store, web, extract: (...a) => extract(...a), toPdf, runJs, mcp, tasks, startTask: (chat, a) => sidekick.start(chat, a), hands: [...browserTools(browser), ...screenTools(hands)] }); const trash = (f) => shell.trashItem(f);
  engine = createEngine({ store, tools, price, trash, notify, emit: (id, e) => { send(id, e); sidekick.watch(id, e); if (e.type === 'end') { awake(); browser.release(id); hands.finish(id); } } });
  sidekick = createSidekick({ store, tasks, engine, launch, emit: send, notify: tell });
  remote = createRemote({ api, store, ui: UI, rt: FRAME, page: (t) => { const p = pages.get(t); return p && { html: p.html, csp: p.csp || ART_CSP }; }, madePath, ...(process.env.GEIST_PHONE_PORT ? { port: +process.env.GEIST_PHONE_PORT } : {}) });
  ipcMain.handle('api', async (e, method, args) => { if (!e.senderFrame?.url.startsWith('app://cheapgeist/') || e.senderFrame.parent || !Object.hasOwn(api, method)) return { error: 'Not allowed' }; try { return { value: await api[method](...args) }; } catch (x) { return { error: x.message || String(x) }; } });
  nativeTheme.on('updated', () => { if (win && !win.isDestroyed()) { win.setBackgroundColor(bg()); if (process.platform !== 'darwin') win.setTitleBarOverlay(overlay()); } send(null, { type: 'theme', dark: dark() }); });
  applySettings(store.settings()); createWindow(!process.argv.includes('--hidden')); mcp.startAll(); scheduler = createScheduler(store, startSchedule); scheduler.begin(); sidekick.begin(); loadPrices(); setInterval(loadPrices, 6 * 3600e3); lookForUpdate(); count(); setInterval(lookForUpdate, 6 * 3600e3);
  if (testMode) globalThis.cheapgeistTest = { showQuick, scheduler, store, pages, browser, hands, sidekick, remote };
});
