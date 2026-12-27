import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { inside, lineDiff, builtinTools } from '../../src/main/tools.js';
import { createStore } from '../../src/main/store.js';
import { createExtractor } from '../../src/main/extract.js';
import { tmpDir } from './helpers.js';

function folders(t) {
  const base = fs.realpathSync(tmpDir(t)); const root = path.join(base, 'work'), out = path.join(base, 'work-secret');
  for (const d of [root, out, path.join(root, 'sub')]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(root, 'sub', 'a.txt'), 'alpha\nbeta\ngamma\n'); fs.writeFileSync(path.join(out, 'secret.txt'), 'SECRET');
  return { base, root, out };
}
test('inside: normal, new and dot-dot-prefixed names stay inside', (t) => {
  const { root } = folders(t);
  assert.equal(inside(root), root); assert.equal(inside(root, 'sub/a.txt'), path.join(root, 'sub', 'a.txt'));
  assert.equal(inside(root, 'new/deep/file'), path.join(root, 'new', 'deep', 'file'));
  assert.equal(inside(root, '..notes'), path.join(root, '..notes')); assert.equal(inside(root, path.join(root, 'sub')), path.join(root, 'sub'));
});
test('inside: .., absolute paths and sibling with the same prefix are refused', (t) => {
  const { root, out } = folders(t);
  for (const p of ['..', '../work-secret/secret.txt', 'sub/../../work-secret', '/etc/passwd', path.join(out, 'secret.txt'), `${root}-secret`, 'new/../../x']) assert.throws(() => inside(root, p), /outside/, p);
});
test('inside: symlinks leaving the folder and dangling links are refused', (t) => {
  const { root, out } = folders(t);
  fs.symlinkSync(out, path.join(root, 'link')); fs.symlinkSync(path.join(out, 'secret.txt'), path.join(root, 'flink')); fs.symlinkSync(path.join(out, 'not-there'), path.join(root, 'dangling'));
  for (const p of ['link', 'link/secret.txt', 'link/new.txt', 'flink']) assert.throws(() => inside(root, p), /outside/, p);
  for (const p of ['dangling', 'dangling/x']) assert.throws(() => inside(root, p), /broken link|outside/, p);
});
test('lineDiff: change, add, remove, identical, context limited', () => {
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nB\nc'), [['=', 'a'], ['-', 'b'], ['+', 'B'], ['=', 'c']]);
  assert.deepEqual(lineDiff('a\nc', 'a\nb\nc'), [['=', 'a'], ['+', 'b'], ['=', 'c']]);
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nc'), [['=', 'a'], ['-', 'b'], ['=', 'c']]);
  assert.ok(lineDiff('a\nb', 'a\nb').every(([k]) => k === '='));
  const long = Array.from({ length: 50 }, (_, i) => `l${i}`); const d = lineDiff(long.join('\n'), long.map((l) => l === 'l25' ? 'X' : l).join('\n'));
  assert.deepEqual(d, [['=', 'l23'], ['=', 'l24'], ['-', 'l25'], ['+', 'X'], ['=', 'l26'], ['=', 'l27']]);
});

function setup(t, { folder, permission = 'ask' } = {}) {
  const f = folders(t);
  const store = createStore(path.join(f.base, 'data'), { enc: (v) => v, dec: (v) => v });
  const tools = builtinTools({ store, web: {}, extract: createExtractor(async () => ''), toPdf: async () => Buffer.from('pdf'), runJs: async () => '', mcp: { tools: () => [] } });
  const chat = store.newChat({ folder: folder ? folder(f) : f.root, permission });
  const trashed = [], backed = [];
  const ctx = { chat, read: new Set(), signal: new AbortController().signal, emit() {}, progress() {}, backup: (x) => backed.push(x), trash: async (x) => trashed.push(x), seenText: () => 'please read https://example.com/page and https://docs.test/a/', webOn: true };
  const list = tools(ctx); const get = (n) => list.find((x) => x.name === n);
  const run = async (n, a) => get(n).run(a, ctx);
  return { ...f, store, ctx, chat, get, run, trashed, backed };
}
test('file tools: write, read, edit, search, list, move, delete', async (t) => {
  const { root, run, get, ctx, trashed, backed } = setup(t);
  await run('write_file', { path: 'n/new.md', content: 'one\ntwo\n' }); assert.equal(fs.readFileSync(path.join(root, 'n/new.md'), 'utf8'), 'one\ntwo\n'); assert.equal(backed.length, 1);
  assert.equal(await run('read_file', { path: 'sub/a.txt', from_line: 2, lines: 1 }), 'beta');
  await run('edit_file', { path: 'sub/a.txt', old_text: 'beta', new_text: '$& BETA' }); assert.match(fs.readFileSync(path.join(root, 'sub/a.txt'), 'utf8'), /^\$& BETA$/m);
  await assert.rejects(run('edit_file', { path: 'sub/a.txt', old_text: 'nope', new_text: 'x' }), /0 times/);
  await assert.rejects(run('edit_file', { path: 'sub/a.txt', old_text: 'a', new_text: 'x' }), /exactly once/);
  assert.match(await run('search_files', { text: 'gamma' }), /sub\/a\.txt:3: gamma/);
  assert.match(await run('search_files', { text: 'new', in_names: true }), /n\/new\.md/);
  assert.match(await run('list_folder', { path: '.', deep: true }), /sub\/a\.txt/);
  await run('move_file', { from: 'n/new.md', to: 'moved.md' }); assert.ok(fs.existsSync(path.join(root, 'moved.md')));
  await assert.rejects(run('move_file', { from: 'moved.md', to: 'sub/a.txt' }), /already there/);
  await run('delete_file', { path: 'moved.md' }); assert.deepEqual(trashed, [path.join(root, 'moved.md')]);
  await assert.rejects(run('delete_file', { path: 'sub/..' }), /whole folder/);
  assert.ok(get('delete_file').ask({ path: 'x' }, ctx));
});
test('file tools refuse paths outside the folder', async (t) => {
  const { out, run } = setup(t);
  await assert.rejects(run('read_file', { path: '../work-secret/secret.txt' }), /outside/);
  await assert.rejects(run('write_file', { path: path.join(out, 'x.txt'), content: 'x' }), /outside/);
  await assert.rejects(run('move_file', { from: 'sub/a.txt', to: '../stolen.txt' }), /outside/);
  assert.ok(!fs.existsSync(path.join(out, 'x.txt')));
});
test('list and search show folder-relative names when the chosen folder is reached through a link', async (t) => {
  const { run } = setup(t, { folder: ({ base, root }) => { const l = path.join(base, 'shortcut'); fs.symlinkSync(root, l); return l; } });
  assert.deepEqual((await run('list_folder', { path: '.', deep: true })).split('\n'), ['sub/a.txt']);
  assert.match(await run('search_files', { text: 'gamma' }), /^sub\/a\.txt:3:/);
});
test('asking: writes ask unless edits are allowed; commands ask unless everything is allowed', (t) => {
  const a = setup(t);
  const q = a.get('write_file').ask({ path: 'sub/a.txt', content: 'alpha\n' }, a.ctx); assert.equal(q.key, 'edits'); assert.equal(q.title, 'Change this file?'); assert.ok(q.diff.some(([k]) => k === '-'));
  assert.equal(a.get('run_command').ask({ command: 'ls' }, a.ctx).key, 'cmd:ls');
  const b = setup(t, { permission: 'edits' }); assert.equal(b.get('write_file').ask({ path: 'x', content: '' }, b.ctx), null); assert.ok(b.get('run_command').ask({ command: 'ls' }, b.ctx));
});
test('read_page asks for an address the person never gave', (t) => {
  const { get, ctx } = setup(t); const ask = (url) => get('read_page').ask({ url }, ctx);
  assert.equal(ask('https://example.com/page'), null); assert.equal(ask('https://docs.test/a'), null);
  assert.ok(ask('https://evil.test/?q=secret'));
});
test('read_page asks for a different host that is only a prefix of a known address', (t) => {
  const { get, ctx } = setup(t);
  assert.ok(get('read_page').ask({ url: 'https://example.co' }, ctx), 'https://example.co was treated as known because https://example.com/page contains it');
});
test('run_command runs in the folder without key-like environment variables', async (t) => {
  const { run } = setup(t); process.env.FAKE_API_KEY = 'leak'; t.after(() => delete process.env.FAKE_API_KEY);
  const r = await run('run_command', { command: 'echo "[$FAKE_API_KEY]"; cat sub/a.txt; exit 3', why: 'test' });
  assert.match(r.text, /\[\]\r?\nalpha/); assert.equal(r.meta.code, 3);
});
test('create_file, artifacts and memory', async (t) => {
  const { run, ctx, store } = setup(t);
  const r = await run('create_file', { filename: '../../x<y>.txt', content: 'hi' }); assert.equal(r.meta.made.name, 'x_y_.txt');
  assert.equal(fs.readFileSync(store.path('made', ctx.chat.id, `${r.meta.made.id}-x_y_.txt`), 'utf8'), 'hi');
  const { meta } = await run('create_artifact', { title: 'T', type: 'code', content: 'aaa bbb' });
  await run('update_artifact', { id: meta.artifact, edits: [{ old_text: 'bbb', new_text: '$1' }] }); assert.equal(ctx.chat.artifacts[meta.artifact].versions.at(-1).content, 'aaa $1');
  assert.throws(() => ctx.chat.artifacts && setup(t).get('update_artifact').run({ id: 'no', content: 'x' }, ctx), /No artifact/);
  await run('remember', { fact: 'likes tea' }); assert.equal(store.memory()[0].text, 'likes tea'); await run('forget', { id: store.memory()[0].id }); assert.deepEqual(store.memory(), []);
});
test('remember and forget ask first once the chat has read something from outside', (t) => {
  const { get, ctx, chat } = setup(t); const ask = (n, a) => get(n).ask(a, ctx);
  const say = (role, more) => { const m = { id: `m${Object.keys(chat.messages).length}`, parent: chat.leaf, role, ts: 1, ...more }; chat.messages[m.id] = m; chat.leaf = m.id; };
  say('user', { text: 'I like tea', files: [] }); say('assistant', { parts: [{ t: 'tool', name: 'run_javascript', status: 'done' }, { t: 'tool', name: 'read_page', status: 'denied' }] });
  assert.equal(ask('remember', { fact: 'likes tea' }), null); assert.equal(ask('forget', { id: 'x' }), null);
  say('assistant', { parts: [{ t: 'tool', name: 'read_page', status: 'done' }] });
  assert.equal(ask('remember', { fact: 'likes tea' }).detail, 'likes tea'); assert.equal(ask('remember', { fact: 'likes tea' }).key, undefined, 'no "always yes" for this one'); assert.ok(ask('forget', { id: 'x' }));
});
test('an attached file or a connector also counts as outside', (t) => {
  for (const more of [{ role: 'user', text: 'hi', files: [{ name: 'a.pdf' }] }, { role: 'assistant', parts: [{ t: 'tool', name: 'garden__water_plants', status: 'error' }] }]) {
    const { get, ctx, chat } = setup(t); chat.messages.m = { id: 'm', parent: null, ts: 1, ...more }; chat.leaf = 'm';
    assert.ok(get('remember').ask({ fact: 'x' }, ctx));
  }
});
test('read_page asks when something is added after # to a known address', (t) => {
  const { get, ctx } = setup(t); const ask = (url) => get('read_page').ask({ url }, ctx);
  assert.ok(ask('https://example.com/page#private-words'), 'a new # part is a new address');
  ctx.seenText = () => 'see https://guide.test/a#intro';
  assert.equal(ask('https://guide.test/a#intro'), null); assert.equal(ask('https://guide.test/a'), null); assert.ok(ask('https://guide.test/a#other'));
});
test('a skill someone else wrote also counts as outside', (t) => {
  const { get, ctx, chat } = setup(t); chat.messages.m = { id: 'm', parent: null, ts: 1, role: 'assistant', parts: [{ t: 'tool', name: 'read_skill', status: 'done' }] }; chat.leaf = 'm';
  assert.ok(get('remember').ask({ fact: 'x' }, ctx));
});
