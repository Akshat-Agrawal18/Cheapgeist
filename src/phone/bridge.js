// The phone's side of the phone link: the same calls the window makes, sent to the computer.
(() => {
  const KEY = 'cheapgeist-key', listeners = new Set();
  const paired = /[#&]k=([\w-]{20,})/.exec(location.hash), opened = /[#&]chat=([\w-]+)/.exec(location.hash);
  if (paired) localStorage.setItem(KEY, paired[1]);
  if (paired || opened) history.replaceState(null, '', location.pathname);
  const key = () => localStorage.getItem(KEY) || '';
  const auth = () => ({ authorization: `Bearer ${key()}` });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const emit = (chat, e) => listeners.forEach((f) => f(chat, e));
  document.documentElement.dataset.phone = '';

  function screen(title, text) {
    let d = document.getElementById('unpaired'); if (!d) { d = document.createElement('div'); d.id = 'unpaired'; document.body.appendChild(d); }
    d.innerHTML = '<div><h1></h1><p></p></div>'; d.querySelector('h1').textContent = title; d.querySelector('p').textContent = text;
  }
  const unpaired = () => { localStorage.removeItem(KEY); screen('Link this phone', 'On your computer, open Cheapgeist, then Settings, then Phone, and scan the code shown there.'); };
  function banner(show) {
    let d = document.getElementById('offline'); if (!show) return d?.remove();
    if (!d) { d = document.createElement('div'); d.id = 'offline'; d.setAttribute('role', 'status'); d.textContent = 'Looking for your computer…'; document.body.appendChild(d); }
  }
  function copy(text) { const a = document.createElement('textarea'); a.value = String(text); a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); }

  async function send(method, args) {
    let r;
    try { r = await fetch('/api', { method: 'POST', headers: { ...auth(), 'content-type': 'application/json' }, body: JSON.stringify({ method, args: args.map((a) => (a instanceof Uint8Array ? { __bytes: b64(a) } : a)) }) }); }
    catch { throw new Error('Could not reach your computer.'); }
    if (r.status === 401) { unpaired(); throw new Error('This phone is not linked.'); }
    if (!r.ok) throw new Error(await r.text());
    const v = await r.json(); if (v.error) throw new Error(v.error); return v.value;
  }
  async function call(method, ...args) {
    if (method === 'openLink') { window.open(args[0], '_blank', 'noopener'); return; }
    if (method === 'copy') return copy(args[0]);
    if (method === 'clipboard' || method === 'quickHide') return '';
    if (method === 'openMade' || method === 'saveMade') { location.href = await send('download', args); return 'Downloads'; }
    if (method === 'saveText' || method === 'exportChat') { location.href = await send(method, args); return 'Downloads'; }
    if (method === 'pickFolder') throw new Error('Choose one of the folders you have used on your computer.');
    if (method === 'openFolder') throw new Error('That folder is on your computer.');
    return send(method, args);
  }

  let stream = null;
  async function listen() {
    let wait = 1000, had = false;
    while (key()) {
      stream = new AbortController();
      try {
        const r = await fetch('/events', { headers: auth(), signal: stream.signal });
        if (r.status === 401) return unpaired();
        if (!r.ok) throw new Error();
        banner(false); if (had) emit(null, { type: 'resync' }); had = true; wait = 1000;
        const read = r.body.getReader(), dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { value, done } = await read.read(); if (done) break; buf += dec.decode(value, { stream: true });
          let i; while ((i = buf.indexOf('\n\n')) >= 0) { const m = buf.slice(0, i); buf = buf.slice(i + 2); if (m.startsWith('data: ')) { const [chat, e] = JSON.parse(m.slice(6)); emit(chat, e); } }
        }
      } catch {}
      if (!document.hidden) banner(true);
      await sleep(wait); wait = Math.min(wait * 2, 15000);
    }
  }
  // A phone that slept may hold a connection that is already dead, so start a fresh one on return.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) stream?.abort(); });

  window.cheapgeist = { platform: 'phone', call, on: (f) => { listeners.add(f); return () => listeners.delete(f); } };
  addEventListener('DOMContentLoaded', () => {
    if (!key()) return unpaired();
    listen();
    if (opened) setTimeout(() => emit(null, { type: 'open', chat: opened[1] }), 1200);
    if (paired && /Android/.test(navigator.userAgent) && !/CheapgeistPhone/.test(navigator.userAgent)) {
      const a = document.createElement('a'); a.id = 'openapp'; a.textContent = 'Open in the Cheapgeist app';
      a.href = `intent://pair?u=${encodeURIComponent(location.origin)}&k=${key()}#Intent;scheme=cheapgeist;package=app.cheapgeist.phone;end`;
      document.body.appendChild(a);
    }
  });
})();
