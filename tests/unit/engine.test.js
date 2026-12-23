import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { createEngine, friendlyError } from '../../src/main/engine.js';
import { ApiError } from '../../src/main/adapters.js';
import { createStore, thread } from '../../src/main/store.js';
import { builtinTools } from '../../src/main/tools.js';
import { createExtractor } from '../../src/main/extract.js';
import { serve, reply, sendJson, sseText, tmpDir } from './helpers.js';

const err = (status, message) => new ApiError(status, JSON.stringify({ error: { message } }));
test('friendlyError maps statuses to an action', () => {
  const p = { name: 'OpenAI' };
  for (const [e, action] of [[err(401, 'Incorrect API key provided'), 'key'], [err(403, 'permission denied for key'), 'key'], [err(400, 'API key not valid. Please pass a valid API key.'), 'key'], [err(402, 'Payment required'), 'credit'], [err(429, 'You exceeded your current quota, check your billing details'), 'credit'], [err(400, 'Your credit balance is too low'), 'credit'], [err(429, 'Rate limit reached'), 'retry'], [err(400, "This model's maximum context length is 8192 tokens"), 'model'], [err(404, 'The model does not exist'), 'model'], [err(500, 'boom'), 'retry'], [err(400, 'weird'), 'retry']])
    assert.equal(friendlyError(e, p).action, action, `${e.status} ${e.message}`);
  assert.match(friendlyError(err(429, 'Rate limit reached'), p).title, /slow down/);
  assert.match(friendlyError(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }), { name: 'On this computer', local: true }).title, /Ollama is not running/);
  assert.equal(friendlyError(new TypeError('fetch failed'), p).title, 'No connection');
  assert.equal(friendlyError(new Error('odd'), p).title, 'Something went wrong');
});
test('friendlyError: Gemini free-tier per-minute limit says slow down, not add credit', () => {
  const e = err(429, 'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits. Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests. Please retry in 34s.');
  assert.match(friendlyError(e, { name: 'Google Gemini' }).title, /slow down/);
});

const call = (name, args) => sseText([{ choices: [{ delta: { content: 'Writing.', tool_calls: [{ index: 0, id: 'call_1', function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }] }, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }, '[DONE]']);
const say = (text) => sseText([{ choices: [{ delta: { content: text }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 20, completion_tokens: 7 } }, '[DONE]']);

async function rig(t, handler, onAsk) {
  const s = await serve(t, handler || ((_q, res, r) => reply(res, !r.json.tools ? say('A title') : r.json.messages.some((m) => m.role === 'tool') ? say('All done.') : call('write_file', { path: 'hello.txt', content: 'hi' }))));
  const base = tmpDir(t), folder = path.join(base, 'work'); fs.mkdirSync(folder);
  const store = createStore(path.join(base, 'data'), { enc: (v) => v, dec: (v) => v });
  store.setProvider('custom', { base: s.url, models: [{ id: 'm' }] }); store.setSecret('provider:custom', 'K');
  const events = []; let engine;
  engine = createEngine({ store, tools: builtinTools({ store, web: {}, extract: createExtractor(async () => ''), mcp: { tools: () => [] } }), price: () => ({ in: 1, out: 2 }), trash: async () => {}, emit: (_id, e) => { events.push(e); if (e.type === 'part' && e.part.status === 'ask' && e.part.ask) setImmediate(() => onAsk?.(engine, e.part.ask, chat)); } });
  const chat = store.newChat({ folder, provider: 'custom', model: 'm' }); engine.addUser(chat, { text: 'make hello.txt' });
  return { s, store, engine, chat, folder, events };
}
const settled = () => new Promise((r) => setTimeout(r, 150));

test('a full turn: tool call, approval, tool run, final answer', async (t) => {
  const asked = [];
  const { s, engine, chat, folder, events, store } = await rig(t, null, (en, ask) => { asked.push(ask); en.answer(ask.id, 'yes'); });
  const msg = await engine.run(chat); await settled();
  assert.equal(msg.error, undefined); assert.equal(asked.length, 1); assert.equal(asked[0].title, 'Create this file?');
  assert.equal(fs.readFileSync(path.join(folder, 'hello.txt'), 'utf8'), 'hi');
  assert.deepEqual(msg.parts.map((p) => p.t), ['text', 'tool', 'text']); assert.equal(msg.parts[1].status, 'done'); assert.equal(msg.parts[1].ask, undefined); assert.equal(msg.parts[1].json, undefined);
  assert.deepEqual(msg.usage, { in: 30, out: 12 }); assert.ok(Math.abs(msg.cost - (30 + 24) / 1e6) < 1e-12);
  const second = s.requests[1].json.messages; assert.equal(second.at(-1).role, 'tool'); assert.equal(second.at(-1).tool_call_id, 'call_1'); assert.equal(second.at(-1).content, 'Saved.');
  assert.ok(events.some((e) => e.type === 'end')); assert.deepEqual(engine.running(), []); assert.equal(thread(store.chat(chat.id)).length, 2);
  assert.equal(engine.undo(chat, msg.id), 1); assert.ok(!fs.existsSync(path.join(folder, 'hello.txt')));
});
test('saying no leaves the file alone and tells the model', async (t) => {
  const { s, engine, chat, folder } = await rig(t, null, (en, ask) => en.answer(ask.id, 'no'));
  const msg = await engine.run(chat); await settled();
  assert.ok(!fs.existsSync(path.join(folder, 'hello.txt'))); assert.equal(msg.parts[1].status, 'denied'); assert.match(s.requests[1].json.messages.at(-1).content, /said no/);
});
test('"always" allows the next edit without asking', async (t) => {
  const { engine, chat } = await rig(t, null, (en, ask) => en.answer(ask.id, 'always'));
  await engine.run(chat); await settled(); assert.equal(chat.permission, 'edits'); assert.deepEqual(chat.allow, ['edits']);
});
test('stopping while waiting for approval', async (t) => {
  const { s, engine, chat, folder } = await rig(t, null, (en, _a, c) => en.stop(c.id));
  const msg = await engine.run(chat); await settled();
  assert.equal(msg.stop, 'stopped'); assert.equal(msg.error, undefined); assert.ok(!fs.existsSync(path.join(folder, 'hello.txt'))); assert.deepEqual(engine.running(), []);
  assert.equal(s.requests.filter((r) => r.json.tools).length, 1);
});
test('a rejected key ends the turn with a friendly error', async (t) => {
  const { engine, chat } = await rig(t, (_q, res) => sendJson(res, 401, { error: { message: 'bad key' } }));
  const msg = await engine.run(chat); assert.equal(msg.error.action, 'key'); assert.deepEqual(engine.running(), []);
});
test('the same file is not made twice in one answer', async (t) => {
  let n = 0; const file = { filename: 'list.txt', content: 'milk' };
  const { s, engine, chat } = await rig(t, (_q, res, r) => reply(res, !r.json.tools ? say('A title') : n++ < 2 ? call('create_file', file) : say('Done.')));
  const msg = await engine.run(chat); await settled(); const made = msg.parts.filter((p) => p.t === 'tool');
  assert.equal(made.length, 2); assert.ok(made[0].meta.made); assert.equal(made[1].meta, undefined); assert.match(s.requests.filter((r) => r.json.tools).at(-1).json.messages.at(-1).content, /already made/);
});
