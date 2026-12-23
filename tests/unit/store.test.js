import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { createStore, parseSkill, thread, checkId } from '../../src/main/store.js';
import { tmpDir } from './helpers.js';

const crypt = { enc: (v) => Buffer.from(v).reverse().toString('base64'), dec: (v) => Buffer.from(v, 'base64').reverse().toString() };
const make = (t) => { const base = tmpDir(t); const root = path.join(base, 'data'); return { base, root, store: createStore(root, crypt), reopen: () => createStore(root, crypt) }; };
const msg = (id, parent, role, text) => ({ id, parent, role, ...(role === 'user' ? { text } : { parts: [{ t: 'text', s: 0, text }] }) });

test('chats round trip through disk, without the busy flag; index and search work', (t) => {
  const { store, reopen } = make(t);
  const c = store.newChat({ title: 'Gardening 🌿' }); c.messages = { a: msg('a', null, 'user', 'How do I prune roses?') }; c.leaf = 'a'; c.busy = true; store.saveChat(c);
  const again = reopen(); const back = again.chat(c.id);
  assert.equal(back.title, 'Gardening 🌿'); assert.equal(back.busy, undefined); assert.equal(back.messages.a.text, 'How do I prune roses?');
  assert.equal(again.index()[0].id, c.id); assert.equal(again.search('prune roses')[0].id, c.id); assert.deepEqual(again.search('tulip'), []);
});
test('branches: thread follows the chosen leaf', () => {
  const c = { messages: { a: msg('a', null, 'user', '1'), b: msg('b', 'a', 'assistant', '2'), c: msg('c', 'a', 'assistant', '2bis'), d: msg('d', 'c', 'user', '3') }, leaf: 'd' };
  assert.deepEqual(thread(c).map((m) => m.id), ['a', 'c', 'd']); assert.deepEqual(thread(c, 'b').map((m) => m.id), ['a', 'b']); assert.deepEqual(thread({ messages: {}, leaf: null }), []);
});
test('private chats never reach the disk', (t) => {
  const { store, root } = make(t); const c = store.newChat({ private: true }); store.saveChat(c);
  assert.equal(store.chat(c.id), c); assert.ok(!fs.existsSync(path.join(root, 'chats', `${c.id}.json`))); assert.equal(store.index().length, 0);
});
test('deleting a chat removes its json and files', (t) => {
  const { store, root, reopen } = make(t); const c = store.newChat(); const f = store.putFile(c.id, 'a.txt', 'text/plain', Buffer.from('x'), 'x');
  c.messages = { a: { ...msg('a', null, 'user', 'hi'), files: [f] } }; c.leaf = 'a'; store.saveChat(c); fs.mkdirSync(path.join(root, 'made', c.id), { recursive: true });
  store.deleteChat(c.id);
  for (const p of [`chats/${c.id}.json`, `files/${c.id}`, `made/${c.id}`]) assert.ok(!fs.existsSync(path.join(root, p)), p);
  assert.equal(store.chat(c.id), null); assert.equal(reopen().index().length, 0);
});
test('bad ids are rejected everywhere ids become paths', (t) => {
  const { store, base } = make(t); fs.writeFileSync(path.join(base, 'data', 'x.json'), '{"id":"x"}');
  for (const id of ['../x', '..', 'a/b', 'a\\b', '', 'a'.repeat(65)]) assert.throws(() => checkId(id), /Bad id/, id);
  assert.throws(() => store.chat('../x'), /Bad id/); assert.throws(() => store.deleteChat('../x'), /Bad id/);
  assert.throws(() => store.project('../x'), /Bad id/); assert.throws(() => store.deleteProject('../x'), /Bad id/); assert.throws(() => store.saveProject({ id: '../x' }), /Bad id/);
  assert.throws(() => store.putFile('../x', 'a', 'text/plain', Buffer.from('')), /Bad id/);
  assert.throws(() => store.fileBytes({ owner: '..', id: 'secrets' }), /Bad id/);
  assert.throws(() => store.saveSkill('../x', '# hi'), /Bad id/); assert.throws(() => store.deleteSkill('..'), /Bad id/); assert.throws(() => store.toggleSkill('../x', true), /Bad id/);
  assert.ok(fs.existsSync(path.join(base, 'data', 'x.json')));
});
test('saveChat refuses an id that would write outside the chats folder (e.g. from an imported backup)', (t) => {
  const { store, base } = make(t);
  try { store.saveChat({ id: '../../escaped', title: '', created: 1, updated: 1, messages: {}, leaf: null, artifacts: {} }); } catch {}
  assert.ok(!fs.existsSync(path.join(base, 'escaped.json')), 'a file was written outside the data folder');
});
test('keys are stored only encrypted', (t) => {
  const { store, root, reopen } = make(t); store.setSecret('provider:openai', 'sk-proj-SECRET');
  const raw = fs.readFileSync(path.join(root, 'secrets.json'), 'utf8'); assert.ok(!raw.includes('sk-proj-SECRET')); assert.equal(JSON.parse(raw)['provider:openai'], crypt.enc('sk-proj-SECRET'));
  assert.equal(reopen().getSecret('provider:openai'), 'sk-proj-SECRET');
  assert.equal(createStore(root, { enc: crypt.enc, dec: () => { throw new Error('other machine'); } }).getSecret('provider:openai'), '');
  store.setSecret('provider:openai', ''); assert.equal(store.getSecret('provider:openai'), ''); assert.ok(!fs.readFileSync(path.join(root, 'secrets.json'), 'utf8').includes('openai'));
});
test('projects: save, list, delete detaches chats', (t) => {
  const { store } = make(t); const p = store.saveProject({ name: 'P' }); const c = store.newChat({ project: p.id }); store.saveChat(c);
  assert.equal(store.projects()[0].name, 'P'); store.deleteProject(p.id); assert.ok(!store.project(p.id)); assert.equal(store.chat(c.id).project, null);
});
test('parseSkill: quoted, folded and CRLF frontmatter, BOM, none', () => {
  assert.deepEqual(parseSkill('---\nname: "Cooking"\ndescription: >\n  Helps with\n  dinner.\n---\nBody\n'), { name: 'Cooking', description: 'Helps with dinner.', body: 'Body\n', raw: '---\nname: "Cooking"\ndescription: >\n  Helps with\n  dinner.\n---\nBody\n' });
  const k = parseSkill('\ufeff---\r\nname: A\r\ndescription: B\r\n---\r\nText'); assert.equal(k.name, 'A'); assert.equal(k.description, 'B'); assert.equal(k.body, 'Text');
  const n = parseSkill('# Just text'); assert.equal(n.name, 'Untitled skill'); assert.equal(n.body, '# Just text');
});
test('skills: save, list, toggle, delete; extra files cannot escape', (t) => {
  const { store, root } = make(t);
  const id = store.saveSkill(null, '---\nname: My Skill!\ndescription: d\n---\nbody', { 'ref/a.md': 'A', '../../evil.txt': 'E' });
  assert.equal(id, 'my-skill'); assert.ok(fs.existsSync(path.join(root, 'skills', id, 'ref', 'a.md'))); assert.ok(!fs.existsSync(path.join(root, 'evil.txt')));
  store.toggleSkill(id, true); assert.equal(store.skills()[0].off, true); store.toggleSkill(id, false); assert.equal(store.skills()[0].off, false);
  store.deleteSkill(id); assert.deepEqual(store.skills(), []);
});
test('corrupt index.json is rebuilt from the chats, and a copy of the damaged file is kept', (t) => {
  const { store, root, reopen } = make(t); const c = store.newChat({ title: 'keep me' }); store.saveChat(c);
  fs.writeFileSync(path.join(root, 'index.json'), '{"tr');
  assert.equal(reopen().index()[0].title, 'keep me'); assert.ok(fs.readdirSync(root).some((f) => f.startsWith('index.json.damaged-')));
});
test('one corrupt chat file does not stop the store', (t) => {
  const { root, reopen } = make(t); fs.writeFileSync(path.join(root, 'chats', 'bad.json'), 'nonsense');
  const s = reopen(); assert.deepEqual(s.index(), []); assert.equal(s.chat('bad'), null);
});
test('corrupt settings.json is recovered from the previous good copy (read() falls back to .bak)', (t) => {
  const { store, root, reopen } = make(t); store.setSettings({ name: 'Ada' }); store.setSettings({ theme: 'dark' });
  fs.writeFileSync(path.join(root, 'settings.json'), '{"name":');
  assert.equal(reopen().settings().name, 'Ada');
});
test('corrupt secrets.json does not lose the saved keys', (t) => {
  const { store, root, reopen } = make(t); store.setSecret('provider:a', 'k1'); store.setSecret('provider:b', 'k2');
  fs.writeFileSync(path.join(root, 'secrets.json'), '\0\0\0');
  assert.equal(reopen().getSecret('provider:a'), 'k1');
});
test('usage adds up per provider/model and counts unpriced turns', (t) => {
  const { store } = make(t); store.addUsage('p', 'm', { in: 1, out: 2 }, 0.5); store.addUsage('p', 'm', { in: 3, out: 4 }, null);
  assert.deepEqual(Object.values(store.usage())[0]['p/m'], { in: 4, out: 6, n: 2, cost: 0.5, unpriced: 1 });
});
