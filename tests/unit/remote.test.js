import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import { gunzipSync } from 'node:zlib';
import { createRemote, mayConnect, addresses, newKey } from '../../src/main/remote.js';
import { createStore } from '../../src/main/store.js';
import { tmpDir } from './helpers.js';

const nets = { Tailscale: [{ address: '100.90.1.2', family: 'IPv4' }], 'Wi-Fi': [{ address: '192.168.1.5', family: 'IPv4' }], Carrier: [{ address: '100.70.0.9', family: 'IPv4' }] };

test('only Tailscale and this computer may connect, and home Wi-Fi only when ticked', () => {
  const ok = (l, r, wifi) => mayConnect(l, r, { wifi }, nets);
  assert.ok(ok('127.0.0.1', '127.0.0.1')); assert.ok(ok('100.90.1.2', '100.64.0.7')); assert.ok(ok('::ffff:100.90.1.2', '::ffff:100.101.0.1'));
  assert.ok(!ok('100.70.0.9', '100.70.0.8'), 'the same range on another adapter is not Tailscale');
  assert.ok(!ok('192.168.1.5', '192.168.1.9')); assert.ok(ok('192.168.1.5', '192.168.1.9', true)); assert.ok(!ok('192.168.1.5', '8.8.8.8', true));
  assert.deepEqual(addresses({}, nets), [{ ip: '100.90.1.2', kind: 'tailscale' }]); assert.deepEqual(addresses({ wifi: true }, nets).map((a) => a.kind), ['tailscale', 'wifi']);
});

async function rig(t) {
  const dir = tmpDir(t); const ui = path.join(dir, 'ui'), rt = path.join(dir, 'rt'); fs.mkdirSync(ui); fs.mkdirSync(rt);
  fs.writeFileSync(path.join(ui, 'index.html'), '<!doctype html><script src="app.js"></script>'); fs.writeFileSync(path.join(ui, 'app.js'), 'go()'); fs.writeFileSync(path.join(dir, 'secret.txt'), 'SECRET');
  const store = createStore(path.join(dir, 'data'), { enc: (v) => v, dec: (v) => v }); const key = newKey(); store.setSecret('phone:key', key);
  const calls = []; const rec = (name) => (...a) => { calls.push([name, ...a]); return name === 'frame' ? 'artifact://page/abc123' : name === 'recentFolders' ? ['/ok'] : { name }; };
  const api = Object.fromEntries(['boot', 'send', 'setSettings', 'newChat', 'setChat', 'saveConnector', 'deleteAll', 'pickFolder', 'phone', 'connect', 'saveSchedule', 'recentFolders', 'frame', 'addFile'].map((n) => [n, rec(n)]));
  const remote = createRemote({ api, store, ui, rt, page: (id) => (id === 'abc123' ? { html: '<script src="artifact://rt/react.js"></script>', csp: "default-src 'none'; script-src artifact:" } : null), madePath: () => path.join(dir, 'secret.txt'), port: 0 });
  await remote.start({ wifi: false }); t.after(() => remote.stop());
  const base = `http://127.0.0.1:${remote.port()}`;
  const post = (method, args = [], k = key) => fetch(`${base}/api`, { method: 'POST', headers: { authorization: `Bearer ${k}` }, body: JSON.stringify({ method, args }) });
  t.ui = ui;
  return { remote, base, key, post, calls, store };
}

test('nothing works without the key, and the key stops working when phones are unlinked', async (t) => {
  const { post, remote, base, calls } = await rig(t);
  assert.equal((await post('boot', [], 'wrong')).status, 401); assert.equal((await fetch(`${base}/events`)).status, 401); assert.equal((await fetch(`${base}/notices`)).status, 401); assert.equal(calls.length, 0);
  assert.deepEqual(await (await post('boot')).json(), { value: { name: 'boot' } });
  remote.forget(); assert.equal((await post('boot')).status, 401);
});

test('the phone cannot run programs, add keys, wipe data or raise permissions', async (t) => {
  const { post, calls } = await rig(t);
  for (const m of ['saveConnector', 'deleteAll', 'pickFolder', 'phone', 'connect', '__proto__', 'constructor']) assert.match((await (await post(m)).json()).error, /on your computer/, m);
  await post('setSettings', [{ theme: 'dark', screen: true, browser: true, phone: false, openAtLogin: true }]); assert.deepEqual(calls.at(-1), ['setSettings', { theme: 'dark' }]);
  await post('newChat', [{ permission: 'all', project: 'p' }]); assert.deepEqual(calls.at(-1), ['newChat', { project: 'p' }]);
  await post('setChat', ['c', { permission: 'all', title: 'x' }]); assert.deepEqual(calls.at(-1), ['setChat', 'c', { title: 'x' }]);
  await post('saveSchedule', [{ title: 't', folder: '/etc' }]); assert.deepEqual(calls.at(-1), ['saveSchedule', { title: 't' }]);
  await post('addFile', ['home', 'a.txt', { __bytes: Buffer.from('hi').toString('base64') }]); assert.equal(String(calls.at(-1)[3]), 'hi');
});

test('pages: the app gets the bridge, creations are sandboxed, files cannot be walked to, downloads expire', async (t) => {
  const { base, post } = await rig(t);
  const home = await fetch(`${base}/`); assert.match(await home.text(), /bridge\.js"><\/script><script src="app\.js/); assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
  for (const p of ['/..%2Fsecret.txt', '/%2e%2e/secret.txt', '/rt/..%2Fsecret.txt', '/nothing']) assert.equal((await fetch(base + p)).status, 404, p);
  assert.equal((await (await post('frame', ['html', 'x'])).json()).value, '/artifact/abc123');
  const art = await fetch(`${base}/artifact/abc123`); assert.match(art.headers.get('content-security-policy'), /script-src http:\/\/127\.0\.0\.1:\d+; sandbox allow-scripts/); assert.match(await art.text(), /src="\/rt\/react\.js"/);
  const link = (await (await post('download', ['c', { id: 'x', name: 'a "b".txt' }])).json()).value; const got = await fetch(base + link);
  assert.equal(await got.text(), 'SECRET'); assert.match(got.headers.get('content-disposition'), /^attachment/);
  // The Android app asks twice (its first look, then the system's downloader); after a few goes the link is dead.
  for (const want of [200, 200, 200, 404]) assert.equal((await fetch(base + link)).status, want);
});

test('the app is sent packed, and not sent again when the phone already has it', async (t) => {
  const { base, remote, post } = await rig(t);
  const ask = (path, headers) => new Promise((ok) => http.get({ host: '127.0.0.1', port: remote.port(), path, headers }, (r) => { const got = []; r.on('data', (c) => got.push(c)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(got) })); }));
  fs.writeFileSync(path.join(t.ui, 'app.js'), 'go();'.repeat(1000));
  const first = await ask('/app.js', { 'accept-encoding': 'gzip' });
  assert.equal(first.headers['content-encoding'], 'gzip'); assert.ok(first.body.length < 500); assert.equal(String(gunzipSync(first.body)), 'go();'.repeat(1000));
  const again = await ask('/app.js', { 'accept-encoding': 'gzip', 'if-none-match': first.headers.etag });
  assert.equal(again.status, 304); assert.equal(again.body.length, 0);
  assert.equal((await ask('/app.js', {})).headers['content-encoding'], undefined);
});

test('a request under another site’s name is turned away', async (t) => {
  const { remote } = await rig(t);
  const code = await new Promise((ok) => http.get({ host: '127.0.0.1', port: remote.port(), path: '/', headers: { host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(code, 421);
});

test('the phone hears events and notices', async (t) => {
  const { base, key, remote } = await rig(t); const ac = new AbortController();
  const r = await fetch(`${base}/events`, { headers: { authorization: `Bearer ${key}` }, signal: ac.signal }); const read = r.body.getReader(); let got = '';
  remote.emit('c1', { type: 'title', title: 'Hi' });
  while (!got.includes('title')) got += new TextDecoder().decode((await read.read()).value); ac.abort();
  assert.match(got, /data: \["c1",\{"type":"title","title":"Hi"\}\]/);
  remote.notice('Ready', 'x'.repeat(500), 'c1'); const n = (await (await fetch(`${base}/notices?after=0`, { headers: { authorization: `Bearer ${key}` } })).json()).notices;
  assert.equal(n.length, 1); assert.equal(n[0].text.length, 200);
  assert.equal((await (await fetch(`${base}/notices?after=${n[0].id}`, { headers: { authorization: `Bearer ${key}` } })).json()).notices.length, 0);
});
