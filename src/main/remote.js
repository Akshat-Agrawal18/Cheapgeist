// The phone link: the same interface, served from this computer to the person's own phone.
// Off until switched on. Answers only over Tailscale (and, if ticked, the home network), and only to the right long key.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { thread, plain } from './store.js';

export const PHONE_PORT = 41738;
export const newKey = () => randomBytes(32).toString('base64url');
export const pairLink = (ip, port, key) => `http://${ip}:${port}/#k=${key}`;

const v4 = (ip) => String(ip || '').replace(/^::ffff:/, '');
const loop = (ip) => v4(ip).startsWith('127.') || ip === '::1';
/** Tailscale hands out addresses from 100.64.0.0/10. Some networks use that range too, so the adapter's name is checked as well. */
export const isTailnet = (ip) => { const [a, b] = v4(ip).split('.').map(Number); return a === 100 && b >= 64 && b < 128; };
export const isHome = (ip) => { const [a, b] = v4(ip).split('.').map(Number); return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32); };
const tailscale = (name) => /tailscale|^utun/i.test(name);
export function mayConnect(local, remote, { wifi }, nets = os.networkInterfaces()) {
  if (loop(local) && loop(remote)) return true;
  const name = Object.entries(nets).find(([, list]) => list.some((a) => a.address === v4(local)))?.[0] || '';
  if (isTailnet(local) && isTailnet(remote) && tailscale(name)) return true;
  return !!wifi && isHome(local) && isHome(remote);
}
/** Where a phone can reach this computer, best first. */
export function addresses({ wifi }, nets = os.networkInterfaces()) {
  const all = Object.entries(nets).flatMap(([name, list]) => list.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, ip: a.address })));
  const tail = all.filter((a) => isTailnet(a.ip) && tailscale(a.name)).map((a) => ({ ip: a.ip, kind: 'tailscale' }));
  const home = wifi ? all.filter((a) => isHome(a.ip) && !/^(vEthernet|docker|br-|veth|VirtualBox|VMware)/i.test(a.name)).map((a) => ({ ip: a.ip, kind: 'wifi' })) : [];
  return [...tail, ...home];
}
// A name that only resolves to this computer, so another website cannot point a browser at us under its own name.
const hostOk = (h) => /^(\d{1,3}(\.\d{1,3}){3}|localhost|[\w-]+(\.[\w-]+)*\.ts\.net)(:\d+)?$/i.test(h || '');

// What the phone may ask for. Anything that runs a program, adds a key, opens a window here or wipes data stays on the computer.
const PASS = new Set(['boot', 'chats', 'chat', 'deleteChats', 'resume', 'pickBranch', 'rate', 'stop', 'answer', 'undo', 'search', 'nudge', 'addFile', 'fileText', 'fileData', 'projects', 'saveProject', 'deleteProject', 'addProjectFile', 'addProjectText', 'dropProjectFile', 'memory', 'setMemory', 'skills', 'saveSkill', 'toggleSkill', 'deleteSkill', 'importSkill', 'connectors', 'connectorPrompt', 'connectorFile', 'schedules', 'deleteSchedule', 'runSchedule', 'usage', 'transcribe', 'canTranscribe', 'useProvider', 'checkUpdate', 'sidekick', 'tasks', 'addTask', 'setTask', 'removeTask', 'startTask', 'recentFolders']);
const SETTINGS = new Set(['name', 'about', 'theme', 'textSize', 'font', 'enter', 'provider', 'model', 'effort', 'style', 'styles', 'webSearch', 'memory', 'pastChats', 'artifacts', 'showCost', 'disabledModels', 'sidekick']);
const pick = (v, ok) => Object.fromEntries(Object.entries(v || {}).filter(([k]) => ok(k)));
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2', png: 'image/png', svg: 'image/svg+xml', json: 'application/json' };
const APP_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src blob:; worker-src 'self' blob:; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export function createRemote({ api, store, ui, rt, page, madePath, port = PHONE_PORT }) {
  let server = null, opts = {}, beat = null, error = '';
  const streams = new Set(), files = new Map(), fails = new Map(); let notices = [], last = 0;

  /** A short-lived link, so phones download without ever putting the key in an address. It works a few times, not once:
   *  the Android app's first look at it and the system's downloader are two separate requests. */
  function shortLink(name, type, body) { const t = randomBytes(24).toString('base64url'); files.set(t, { name, type, body, until: Date.now() + 5 * 60e3, uses: 4 }); if (files.size > 30) files.delete(files.keys().next().value); return `/file/${t}/${encodeURIComponent(name)}`; }
  // End each live stream cleanly: a phone then asks again, and is told whether it is still linked.
  const hangUp = () => { for (const r of streams) r.end(); streams.clear(); };
  const safeName = (n) => String(n || 'file').replace(/[<>:"|?*/\\\x00-\x1f]/g, '_').slice(0, 120);

  async function call(method, args) {
    if (method === 'setSettings') return api.setSettings(pick(args[0], (k) => SETTINGS.has(k)));
    if (method === 'newChat') { const v = { ...args[0] }; delete v.permission; return api.newChat(v); }
    if (method === 'setChat') { const v = { ...args[1] }; if (v.permission !== 'ask') delete v.permission; return api.setChat(args[0], v); }
    if (method === 'send') { const r = await api.send(args[0], args[1]); const c = store.chat(args[0]); if (c) c.fromPhone = true; return r; }
    if (method === 'retry') return api.retry(args[0], args[1], pick(args[2], (k) => k === 'provider' || k === 'model'));
    if (method === 'saveSchedule') { const v = { ...args[0] }; if (v.folder && !api.recentFolders().includes(v.folder)) delete v.folder; return api.saveSchedule(v); }
    if (method === 'frame') { const u = await api.frame(...args); return `/artifact/${new URL(u).pathname.slice(1)}`; }
    if (method === 'download') { const [chat, made] = args; return shortLink(safeName(made?.name), 'application/octet-stream', fs.readFileSync(madePath(chat, made))); }
    if (method === 'saveText') return shortLink(safeName(args[0]), 'text/plain; charset=utf-8', Buffer.from(String(args[1])));
    if (method === 'exportChat') { const c = store.chat(args[0]); if (!c) throw new Error('This chat no longer exists.'); return shortLink(safeName(`${c.title || 'chat'}.md`), 'text/markdown; charset=utf-8', Buffer.from(`# ${c.title}\n\n${thread(c).map((m) => `**${m.role === 'user' ? 'You' : 'Assistant'}**\n\n${plain(m)}`).join('\n\n---\n\n')}\n`)); }
    if (!PASS.has(method) || !Object.hasOwn(api, method)) throw new Error('Do that on your computer.');
    return api[method](...args);
  }

  const send = (res, code, body, headers = {}) => { res.writeHead(code, { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', ...headers }); res.end(body); };
  const packs = (req) => /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const json = (res, code, v) => { const text = JSON.stringify(v); const pack = text.length > 4096 && packs(res.req); send(res, code, pack ? gzipSync(text, { level: 4 }) : text, { 'content-type': 'application/json', ...(pack ? { 'content-encoding': 'gzip' } : {}) }); };
  const keyOk = (req) => { const want = store.getSecret('phone:key'); const got = String(req.headers.authorization || '').replace(/^Bearer /, ''); if (!want) return false; const a = createHash('sha256').update(got).digest(), b = createHash('sha256').update(want).digest(); return timingSafeEqual(a, b); };
  const tooMany = (ip) => { const f = fails.get(ip); return !!f && f.n >= 20 && Date.now() - f.at < 60e3; };
  const failed = (ip) => { const f = fails.get(ip); if (!f || Date.now() - f.at > 60e3) fails.set(ip, { n: 1, at: Date.now() }); else f.n++; if (fails.size > 1000) fails.clear(); };

  // Each file is read and packed once, and carries a fingerprint: the second time a phone opens the app, almost nothing is sent.
  const assets = new Map();
  function staticFile(res, root, rel, headers) {
    const f = path.normalize(path.join(root, rel)); if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, 'Not found');
    const at = fs.statSync(f).mtimeMs; let a = assets.get(f);
    if (a?.at !== at) {
      let body = fs.readFileSync(f); if (rel === 'index.html') body = Buffer.from(body.toString().replace('<script src="app.js"', '<script src="bridge.js"></script><script src="app.js"'));
      a = { at, body, tag: `"${createHash('sha1').update(body).digest('base64url')}"`, small: /\.(html|js|css|json|svg)$/.test(rel) && body.length > 1024 ? gzipSync(body) : null }; assets.set(f, a);
    }
    const pack = a.small && packs(res.req);
    const head = { 'content-type': TYPES[rel.split('.').pop()] || 'application/octet-stream', 'cache-control': rel.startsWith('fonts/') ? 'public, max-age=31536000' : 'no-cache', etag: a.tag, vary: 'accept-encoding', ...(pack ? { 'content-encoding': 'gzip' } : {}), ...headers };
    if (res.req.headers['if-none-match'] === a.tag) return send(res, 304, undefined, head);
    send(res, 200, pack ? a.small : a.body, head);
  }

  async function body(req, limit) { const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > limit) throw new Error('That is too big to send from the phone.'); chunks.push(c); } return Buffer.concat(chunks).toString(); }

  async function handle(req, res) {
    const ip = req.socket.remoteAddress; if (!hostOk(req.headers.host)) return send(res, 421, 'Unknown host');
    const url = new URL(req.url, 'http://phone'); const p = url.pathname;
    if (req.method === 'GET' && p.startsWith('/artifact/')) {
      const a = page(p.slice(10)); if (!a) return send(res, 404, 'Gone'); const origin = `http://${req.headers.host}`;
      // Sandboxed even if opened on its own, so a creation can never reach the key this page keeps.
      return send(res, 200, a.html.replaceAll('artifact://rt/', '/rt/'), { 'content-type': TYPES.html, 'content-security-policy': `${a.csp.replaceAll('artifact:', origin)}; sandbox allow-scripts allow-pointer-lock` });
    }
    if (req.method === 'GET' && p.startsWith('/rt/')) return staticFile(res, rt, p.slice(4), { 'access-control-allow-origin': '*' });
    if (req.method === 'GET' && p.startsWith('/file/')) { const t = p.split('/')[2]; const f = files.get(t); if (f && (--f.uses <= 0 || f.until < Date.now())) files.delete(t); if (!f || f.until < Date.now()) return send(res, 404, 'This link is used up or too old. Press the button again.'); return send(res, 200, f.body, { 'content-type': f.type, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` }); }
    if (p === '/api' || p === '/events' || p === '/notices') {
      if (tooMany(ip)) return send(res, 429, 'Too many tries. Wait a minute.');
      if (!keyOk(req)) { failed(ip); return json(res, 401, { error: 'This phone is not paired.' }); }
      if (p === '/events' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.write(': hello\n\n'); streams.add(res); res.on('close', () => streams.delete(res)); return; }
      if (p === '/notices' && req.method === 'GET') { const after = +url.searchParams.get('after') || 0; return json(res, 200, { notices: notices.filter((n) => n.id > after), last }); }
      if (p === '/api' && req.method === 'POST') {
        try {
          const { method, args = [] } = JSON.parse(await body(req, 140e6)); if (typeof method !== 'string' || !Array.isArray(args)) throw new Error('Bad request');
          const value = await call(method, args.map((a) => (a && typeof a === 'object' && typeof a.__bytes === 'string' ? Buffer.from(a.__bytes, 'base64') : a))); return json(res, 200, { value });
        } catch (e) { return json(res, 200, { error: e.message || String(e) }); }
      }
      return send(res, 405, 'No');
    }
    if (req.method !== 'GET') return send(res, 405, 'No');
    return staticFile(res, ui, p === '/' ? 'index.html' : decodeURIComponent(p.slice(1)), { 'content-security-policy': APP_CSP });
  }

  return {
    get on() { return !!server?.listening; }, get error() { return error; }, port: () => server?.address()?.port || port,
    start(o) {
      const changed = server && !!o.wifi !== !!opts.wifi; opts = o; if (changed) { hangUp(); server.closeAllConnections(); } if (server) return Promise.resolve(); error = '';
      const s = server = http.createServer((q, r) => handle(q, r).catch(() => { if (!r.headersSent) send(r, 500, 'Something went wrong'); else r.end(); }));
      s.on('connection', (sock) => { if (!mayConnect(sock.localAddress, sock.remoteAddress, opts)) sock.destroy(); });
      beat = setInterval(() => { for (const r of streams) r.write(': still here\n\n'); }, 20000); beat.unref?.();
      return new Promise((ok) => { s.once('error', (e) => { error = e.code === 'EADDRINUSE' ? `Another program is using port ${port}.` : e.message; if (server === s) server = null; ok(); }); s.listen(port, '0.0.0.0', () => ok()); });
    },
    stop() { clearInterval(beat); hangUp(); files.clear(); server?.closeAllConnections?.(); server?.close(); server = null; },
    /** Send what the computer's window hears to the phone too. */
    emit(chat, e) { if (!streams.size) return; const line = `data: ${JSON.stringify([chat, e])}\n\n`; for (const r of streams) { if (r.writableLength > 8e6) { r.destroy(); streams.delete(r); } else r.write(line); } },
    notice(title, text, chat) { last = Math.max(last + 1, Date.now()); notices = [...notices, { id: last, title: String(title).slice(0, 80), text: String(text || '').slice(0, 200), chat }].slice(-50); },
    /** Forget every phone: the old key stops working at once. */
    forget() { store.setSecret('phone:key', newKey()); hangUp(); notices = []; },
  };
}
