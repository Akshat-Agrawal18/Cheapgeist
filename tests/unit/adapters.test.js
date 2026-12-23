import { test, describe } from 'node:test'; import assert from 'node:assert/strict';
import { stream, listModels, ApiError } from '../../src/main/adapters.js';
import { serve, reply, sendJson, sseText, ndjson, collect, joined, dribble } from './helpers.js';

const WORDS = 'Héllo 🌿 wörld — 日本語';
const THINK = 'Let me think… 🤔';
const ARGS = { path: 'notes/été 🌿.txt', lines: 3 };
const ARGSTR = JSON.stringify(ARGS);
const pieces = (s) => [s.slice(0, 4), s.slice(4, 11), s.slice(11)];
const half = (s) => { const c = [...s]; return [c.slice(0, 7).join(''), c.slice(7).join('')]; };

/* ---- one realistic answer per wire format: reasoning, text, one tool call, usage ---- */
const WIRE = {
  anthropic: {
    model: 'claude-opus-5-6', path: '/messages', usage: { in: 100 + 30 + 20, out: 42, cached: 30 },
    body: () => sseText([
      { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 100, cache_read_input_tokens: 30, cache_creation_input_tokens: 20, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'ping' },
      ...half(THINK).map((t) => ({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: t } })),
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'SIG123' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      ...half(WORDS).map((t) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: t } })),
      { type: 'content_block_stop', index: 1 },
      { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_01', name: 'read_file', input: {} } },
      ...pieces(ARGSTR).map((p) => ({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: p } })),
      { type: 'content_block_stop', index: 2 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 42 } },
      { type: 'message_stop' },
    ]),
    partial: () => sseText([{ type: 'message_start', message: { usage: { input_tokens: 1 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'partial' } }]),
    midError: () => sseText([{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]),
    midStatus: 529,
    errorBody: (m) => ({ type: 'error', error: { type: 'x_error', message: m } }),
  },
  responses: {
    model: 'gpt-6', path: '/responses', usage: { in: 120, out: 42, cached: 30 },
    body: () => sseText([
      { type: 'response.created', response: { id: 'resp_1', status: 'in_progress' } },
      { type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning', id: 'rs_1', summary: [] } },
      { type: 'response.reasoning_summary_part.added', output_index: 0, summary_index: 0, part: { type: 'summary_text', text: '' } },
      ...half(THINK).map((t) => ({ type: 'response.reasoning_summary_text.delta', output_index: 0, summary_index: 0, delta: t })),
      { type: 'response.output_item.done', output_index: 0, item: { type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: THINK }], encrypted_content: 'ENC' } },
      { type: 'response.output_item.added', output_index: 1, item: { type: 'message', id: 'msg_1', role: 'assistant', content: [] } },
      ...half(WORDS).map((t) => ({ type: 'response.output_text.delta', output_index: 1, content_index: 0, delta: t })),
      { type: 'response.output_item.done', output_index: 1, item: { type: 'message', id: 'msg_1', role: 'assistant', content: [{ type: 'output_text', text: WORDS }] } },
      { type: 'response.output_item.added', output_index: 2, item: { type: 'function_call', id: 'fc_1', call_id: 'call_abc', name: 'read_file', arguments: '' } },
      ...pieces(ARGSTR).map((p) => ({ type: 'response.function_call_arguments.delta', output_index: 2, item_id: 'fc_1', delta: p })),
      { type: 'response.function_call_arguments.done', output_index: 2, item_id: 'fc_1', arguments: ARGSTR },
      { type: 'response.output_item.done', output_index: 2, item: { type: 'function_call', id: 'fc_1', call_id: 'call_abc', name: 'read_file', arguments: ARGSTR } },
      { type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 120, input_tokens_details: { cached_tokens: 30 }, output_tokens: 42 } } },
    ]),
    partial: () => sseText([{ type: 'response.output_text.delta', output_index: 0, delta: 'partial' }]),
    midError: () => sseText([{ type: 'error', code: 'server_error', message: 'Overloaded', param: null }]),
    midStatus: 500,
    errorBody: (m) => ({ error: { message: m, type: 'x_error', code: null } }),
  },
  openai: {
    model: 'some-model', path: '/chat/completions', usage: { in: 120, out: 42, cached: 30 },
    body: () => ': OPENROUTER PROCESSING\n\n' + sseText([
      { choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] },
      ...half(THINK).map((t) => ({ choices: [{ index: 0, delta: { reasoning_content: t } }] })),
      ...half(WORDS).map((t) => ({ choices: [{ index: 0, delta: { content: t } }] })),
      { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_abc', type: 'function', function: { name: 'read_file', arguments: '' } }] } }] },
      ...pieces(ARGSTR).map((p) => ({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: p } }] } }] })),
      { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
      { choices: [], usage: { prompt_tokens: 120, completion_tokens: 42, total_tokens: 162, prompt_tokens_details: { cached_tokens: 30 } } },
      '[DONE]',
    ]),
    partial: () => sseText([{ choices: [{ index: 0, delta: { content: 'partial' } }] }]),
    midError: () => sseText([{ error: { message: 'Overloaded', code: 502 } }]),
    midStatus: 502,
    errorBody: (m) => ({ error: { message: m, type: 'x_error' } }),
  },
  gemini: {
    model: 'gemini-3-flash', path: '/models/gemini-3-flash:streamGenerateContent?alt=sse', usage: { in: 120, out: 42, cached: 30 },
    body: () => sseText([
      { candidates: [{ content: { role: 'model', parts: [{ text: THINK, thought: true }] }, index: 0 }], usageMetadata: { promptTokenCount: 120 } },
      ...half(WORDS).map((t) => ({ candidates: [{ content: { role: 'model', parts: [{ text: t }] }, index: 0 }] })),
      { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'read_file', args: ARGS }, thoughtSignature: 'TS' }] }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 12, cachedContentTokenCount: 30, totalTokenCount: 162 } },
    ], '\r\n'),
    partial: () => sseText([{ candidates: [{ content: { parts: [{ text: 'partial' }] } }] }], '\r\n'),
    midError: () => sseText([{ error: { code: 503, message: 'Overloaded', status: 'UNAVAILABLE' } }], '\r\n'),
    midStatus: 503,
    errorBody: (m) => [{ error: { code: 400, message: m, status: 'X' } }],
  },
  ollama: {
    model: 'qwen3:8b', path: '/api/chat', usage: { in: 120, out: 42, cached: 0 }, type: 'application/x-ndjson',
    body: () => ndjson([
      ...half(THINK).map((t) => ({ model: 'qwen3:8b', message: { role: 'assistant', content: '', thinking: t }, done: false })),
      ...half(WORDS).map((t) => ({ model: 'qwen3:8b', message: { role: 'assistant', content: t }, done: false })),
      { model: 'qwen3:8b', message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_file', arguments: ARGS } }] }, done: false },
      { model: 'qwen3:8b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 120, eval_count: 42 },
    ]),
    partial: () => ndjson([{ message: { role: 'assistant', content: 'partial' }, done: false }]),
    midError: () => ndjson([{ error: 'Overloaded' }]),
    midStatus: 500,
    errorBody: (m) => ({ error: m }),
  },
};

const opts = (kind, base, extra = {}) => ({ provider: kind, base, key: 'KEY', model: WIRE[kind].model, system: 'SYS', messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }], ...extra });
const TOOLS = [{ name: 'read_file', description: 'Read', schema: { type: 'object', properties: { path: { type: 'string' }, lines: { type: 'integer' } }, required: ['path'], additionalProperties: false } }];

for (const [kind, w] of Object.entries(WIRE)) describe(kind, () => {
  for (const size of [undefined, 3]) test(`text, reasoning, tool call, usage (${size ? `${size}-byte TCP chunks` : 'one write'})`, async (t) => {
    const s = await serve(t, (_q, res) => reply(res, w.body(), { type: w.type, size }));
    const ev = await collect(stream(kind, opts(kind, s.url, { tools: TOOLS })));
    assert.equal(s.requests[0].url, w.path);
    assert.equal(joined(ev, 'text'), WORDS);
    assert.equal(joined(ev, 'thinking'), THINK);
    const start = ev.find((e) => e.type === 'tool_start'); assert.equal(start.name, 'read_file');
    assert.deepEqual(JSON.parse(ev.filter((e) => e.type === 'tool_delta' && e.id === start.id).map((e) => e.delta).join('')), ARGS);
    const done = ev.at(-1); assert.equal(done.type, 'done'); assert.equal(done.stop, 'tools');
    assert.equal(done.calls.length, 1); assert.equal(done.calls[0].id, start.id); assert.equal(done.calls[0].name, 'read_file'); assert.deepEqual(done.calls[0].input, ARGS); assert.ok(!done.calls[0].bad);
    for (const [k, v] of Object.entries(w.usage)) assert.equal(done.usage[k], v, `usage.${k}`);
  });

  for (const [status, attempts] of [[401, 1], [402, 1], [429, 3], [500, 3]]) test(`HTTP ${status} becomes ApiError after ${attempts} attempt(s)`, async (t) => {
    const s = await serve(t, (_q, res) => sendJson(res, status, w.errorBody(`nope ${status}`), { 'retry-after': '0.01' }));
    await assert.rejects(collect(stream(kind, opts(kind, s.url))), (e) => { assert.ok(e instanceof ApiError); assert.equal(e.status, status); assert.equal(e.message, `nope ${status}`); return true; });
    assert.equal(s.requests.length, attempts);
  });

  test('error event mid-stream rejects with a numeric status', async (t) => {
    const s = await serve(t, async (_q, res) => reply(res, w.partial() + w.midError(), { type: w.type, size: 11 }));
    const seen = [];
    await assert.rejects(async () => { for await (const e of stream(kind, opts(kind, s.url))) seen.push(e); }, (e) => { assert.ok(e instanceof ApiError, e.stack); assert.equal(e.status, w.midStatus); assert.match(e.message, /Overloaded/); return true; });
    assert.equal(joined(seen, 'text'), 'partial');
  });

  test('abort while streaming', async (t) => {
    const s = await serve(t, (_q, res) => { res.writeHead(200, { 'content-type': w.type || 'text/event-stream' }); res.write(w.partial()); });
    const ac = new AbortController(), seen = [];
    await assert.rejects(async () => { for await (const e of stream(kind, opts(kind, s.url, { signal: ac.signal }))) { seen.push(e); ac.abort(new Error('stopped')); } }, /stopped|abort/i);
    assert.equal(joined(seen, 'text'), 'partial'); assert.ok(!seen.some((e) => e.type === 'done'));
  });
});

test('mid-stream error whose code is a string (Groq/OpenRouter style) still has a numeric status', async (t) => {
  const s = await serve(t, (_q, res) => reply(res, sseText([{ error: { message: 'Rate limit reached', type: 'tokens', code: 'rate_limit_exceeded' } }])));
  await assert.rejects(collect(stream('openai', opts('openai', s.url))), (e) => { assert.equal(typeof e.status, 'number', `status is ${JSON.stringify(e.status)}`); return true; });
});

test('abort during retry back-off stops promptly', async (t) => {
  const s = await serve(t, (_q, res) => sendJson(res, 500, { error: { message: 'x' } }));
  const ac = new AbortController(), t0 = Date.now(); setTimeout(() => ac.abort(new Error('stopped')), 100);
  await assert.rejects(collect(stream('openai', opts('openai', s.url, { signal: ac.signal }))), /stopped/);
  assert.ok(Date.now() - t0 < 1000);
});

test('429 about quota is not retried', async (t) => {
  const s = await serve(t, (_q, res) => sendJson(res, 429, { error: { message: 'You exceeded your current quota' } }));
  await assert.rejects(collect(stream('openai', opts('openai', s.url))), ApiError); assert.equal(s.requests.length, 1);
});

test('a rejected optional setting is dropped and the request retried', async (t) => {
  const s = await serve(t, (_q, res, r) => r.json.reasoning_effort ? sendJson(res, 400, { error: { message: 'Unrecognized request argument: reasoning_effort' } }) : reply(res, WIRE.openai.body()));
  const ev = await collect(stream('openai', opts('openai', s.url, { effort: 'high' })));
  assert.equal(joined(ev, 'text'), WORDS); assert.equal(s.requests.length, 2); assert.equal(s.requests[1].json.reasoning_effort, undefined);
});

test('two parallel chat-completions tool calls with interleaved argument pieces', async (t) => {
  const d = (tc) => ({ choices: [{ delta: { tool_calls: tc } }] });
  const s = await serve(t, (_q, res) => reply(res, sseText([d([{ index: 0, id: 'a', function: { name: 'f', arguments: '{"x":' } }]), d([{ index: 1, id: 'b', function: { name: 'g', arguments: '{"y":' } }]), d([{ index: 0, function: { arguments: '1}' } }]), d([{ index: 1, function: { arguments: '2}' } }]), { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }])));
  const done = (await collect(stream('openai', opts('openai', s.url)))).at(-1);
  assert.deepEqual(done.calls.map((c) => [c.id, c.name, c.input]), [['a', 'f', { x: 1 }], ['b', 'g', { y: 2 }]]);
});

test('unparsable tool arguments are flagged as bad', async (t) => {
  const s = await serve(t, (_q, res) => reply(res, sseText([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'f', arguments: '{"x":' } }] }, finish_reason: 'tool_calls' }] }])));
  const done = (await collect(stream('openai', opts('openai', s.url)))).at(-1);
  assert.equal(done.calls[0].bad, true); assert.deepEqual(done.calls[0].input, {});
});

test('SSE split exactly inside a 4-byte character', async (t) => {
  const bytes = Buffer.from(sseText([{ choices: [{ delta: { content: 'a🌿b' }, finish_reason: 'stop' }] }]));
  const cut = bytes.indexOf(Buffer.from('🌿')) + 2;
  const s = await serve(t, async (_q, res) => { res.writeHead(200); res.write(bytes.subarray(0, cut)); await new Promise((r) => setTimeout(r, 40)); res.end(bytes.subarray(cut)); });
  assert.equal(joined(await collect(stream('openai', opts('openai', s.url))), 'text'), 'a🌿b');
});

/* ---- request bodies for a history with an image, a tool call and its result ---- */
const HISTORY = [
  { role: 'user', parts: [{ type: 'image', mime: 'image/png', data: 'AAAA' }, { type: 'text', text: 'what is this?' }] },
  { role: 'assistant', steps: [{ text: 'Looking.', calls: [{ id: 'call_1', name: 'read_file', input: { path: 'a.txt' }, result: 'CONTENT', isError: false }] }, { text: 'Done.', calls: [] }] },
  { role: 'user', parts: [{ type: 'text', text: 'thanks' }] },
];
async function sent(t, kind, extra = {}) {
  const w = WIRE[kind]; const s = await serve(t, (_q, res) => reply(res, w.body(), { type: w.type }));
  await collect(stream(kind, opts(kind, s.url, { messages: HISTORY, tools: TOOLS, ...extra })));
  return s.requests[0];
}

test('anthropic request body', async (t) => {
  const r = await sent(t, 'anthropic', { effort: 'high' }), b = r.json;
  assert.equal(r.headers['x-api-key'], 'KEY'); assert.ok(r.headers['anthropic-version']);
  assert.equal(b.system, 'SYS'); assert.equal(b.stream, true); assert.equal(b.model, 'claude-opus-5-6'); assert.equal(b.output_config.effort, 'high');
  assert.deepEqual(b.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant', 'user']);
  assert.deepEqual(b.messages[0].content[0], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } });
  assert.deepEqual(b.messages[1].content, [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 'call_1', name: 'read_file', input: { path: 'a.txt' } }]);
  assert.deepEqual(b.messages[2].content, [{ type: 'tool_result', tool_use_id: 'call_1', is_error: false, content: 'CONTENT' }]);
  assert.deepEqual(b.tools[0].input_schema, TOOLS[0].schema);
});

test('anthropic: signed thinking is replayed within a tool loop', async (t) => {
  const s = await serve(t, (_q, res) => reply(res, WIRE.anthropic.body()));
  const first = (await collect(stream('anthropic', opts('anthropic', s.url)))).at(-1);
  await collect(stream('anthropic', opts('anthropic', s.url, { messages: [...HISTORY.slice(0, 1), { role: 'assistant', steps: [{ text: WORDS, raw: first.raw, calls: [{ ...first.calls[0], result: 'ok' }] }] }] })));
  const c = s.requests[1].json.messages[1].content;
  assert.deepEqual(c[0], { type: 'thinking', thinking: THINK, signature: 'SIG123' });
  assert.deepEqual(c[2], { type: 'tool_use', id: 'toolu_01', name: 'read_file', input: ARGS });
});

test('responses request body', async (t) => {
  const r = await sent(t, 'responses'), b = r.json;
  assert.equal(r.headers.authorization, 'Bearer KEY'); assert.equal(b.instructions, 'SYS'); assert.equal(b.store, false);
  assert.deepEqual(b.input[0].content[0], { type: 'input_image', image_url: 'data:image/png;base64,AAAA' });
  assert.deepEqual(b.input[1], { role: 'assistant', content: 'Looking.' });
  assert.deepEqual(b.input[2], { type: 'function_call', call_id: 'call_1', name: 'read_file', arguments: '{"path":"a.txt"}' });
  assert.deepEqual(b.input[3], { type: 'function_call_output', call_id: 'call_1', output: 'CONTENT' });
  assert.equal(b.tools[0].type, 'function'); assert.deepEqual(b.tools[0].parameters, TOOLS[0].schema);
});

test('chat completions request body', async (t) => {
  const b = (await sent(t, 'openai')).json;
  assert.deepEqual(b.messages[0], { role: 'system', content: 'SYS' });
  assert.deepEqual(b.messages[1].content[0], { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } });
  assert.deepEqual(b.messages[2], { role: 'assistant', content: 'Looking.', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }] });
  assert.deepEqual(b.messages[3], { role: 'tool', tool_call_id: 'call_1', content: 'CONTENT' });
  assert.deepEqual(b.messages.at(-1), { role: 'user', content: 'thanks' });
  assert.equal(b.stream_options.include_usage, true);
});

test('gemini request body', async (t) => {
  const r = await sent(t, 'gemini'), b = r.json;
  assert.equal(r.headers['x-goog-api-key'], 'KEY'); assert.ok(!r.url.includes('KEY'));
  assert.equal(b.systemInstruction.parts[0].text, 'SYS');
  assert.deepEqual(b.contents.map((c) => c.role), ['user', 'model', 'user', 'model', 'user']);
  assert.deepEqual(b.contents[0].parts[0], { inlineData: { mimeType: 'image/png', data: 'AAAA' } });
  assert.deepEqual(b.contents[1].parts[1].functionCall, { name: 'read_file', args: { path: 'a.txt' } });
  assert.deepEqual(b.contents[2].parts[0].functionResponse, { name: 'read_file', response: { result: 'CONTENT' } });
  assert.equal(b.tools[0].functionDeclarations[0].parameters.additionalProperties, undefined);
});

test('ollama request body', async (t) => {
  const b = (await sent(t, 'ollama')).json;
  assert.deepEqual(b.messages[1], { role: 'user', content: 'what is this?', images: ['AAAA'] });
  assert.deepEqual(b.messages[2].tool_calls, [{ function: { name: 'read_file', arguments: { path: 'a.txt' } } }]);
  assert.deepEqual(b.messages[3], { role: 'tool', tool_name: 'read_file', content: 'CONTENT' });
});

/* ---- listModels ---- */
test('listModels anthropic', async (t) => {
  const s = await serve(t, (_q, res) => sendJson(res, 200, { data: [{ id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6', max_input_tokens: 1000000, max_tokens: 128000 }] }));
  const m = await listModels({ kind: 'anthropic' }, { key: 'K', base: s.url });
  assert.deepEqual(m, [{ id: 'claude-opus-5-6', name: 'Claude Opus 5.6', context: 1000000, maxOutput: 128000, vision: true }]);
  assert.equal(s.requests[0].headers['x-api-key'], 'K');
});
test('listModels responses / openai-compatible, and inactive models are hidden', async (t) => {
  const s = await serve(t, (_q, res) => sendJson(res, 200, { object: 'list', data: [{ id: 'a', created: 5, context_window: 8 }, { id: 'b', active: false }] }));
  for (const kind of ['responses', 'openai']) assert.deepEqual(await listModels({ kind }, { key: 'K', base: s.url }), [{ id: 'a', name: 'a', created: 5, context: 8 }]);
  assert.equal(s.requests[0].url, '/models'); assert.equal(s.requests[0].headers.authorization, 'Bearer K');
});
test('listModels openrouter checks the key and converts prices', async (t) => {
  const s = await serve(t, (q, res) => q.url === '/key' ? sendJson(res, 200, {}) : sendJson(res, 200, { data: [{ id: 'x/y', name: 'Y', context_length: 9, pricing: { prompt: '0.000002', completion: '0.00001' }, architecture: { input_modalities: ['text', 'image'] }, supported_parameters: ['tools'] }] }));
  const [m] = await listModels({ kind: 'openai', id: 'openrouter' }, { key: 'K', base: s.url });
  assert.equal(s.requests[0].url, '/key'); assert.equal(m.name, 'Y'); assert.equal(m.vision, true); assert.equal(m.tools, true);
  assert.ok(Math.abs(m.price.in - 2) < 1e-9 && Math.abs(m.price.out - 10) < 1e-9);
});
test('listModels nvidia tries the key even though the list is public', async (t) => {
  const { providerById } = await import('../../src/shared/providers.js'); const list = { data: ['nvidia/nemotron-3-content-safety', 'meta/llama-3.1-8b-instruct', 'meta/llama-3.3-70b-instruct'].map((id) => ({ id })) };
  const s = await serve(t, (q, res) => q.url === '/models' ? sendJson(res, 200, list) : sendJson(res, q.headers.authorization === 'Bearer good' ? 200 : 403, {})); const p = { ...providerById('nvidia'), base: s.url };
  assert.equal((await listModels(p, { key: 'good' })).length, 3); assert.equal(s.requests.at(-1).json.model, 'meta/llama-3.3-70b-instruct');
  await assert.rejects(listModels(p, { key: 'bad' }), (e) => e.status === 403);
});
test('listModels gemini follows pages and keeps only generateContent models', async (t) => {
  const g = (name, m = 'generateContent') => ({ name: `models/${name}`, displayName: name, inputTokenLimit: 10, supportedGenerationMethods: [m] });
  const s = await serve(t, (q, res) => sendJson(res, 200, q.url.includes('pageToken=p2') ? { models: [g('two')] } : { models: [g('one'), g('emb', 'embedContent')], nextPageToken: 'p2' }));
  assert.deepEqual((await listModels({ kind: 'gemini' }, { key: 'K', base: s.url })).map((m) => m.id), ['one', 'two']);
});
test('listModels ollama', async (t) => {
  const s = await serve(t, (_q, res) => sendJson(res, 200, { models: [{ name: 'llama3:latest' }] }));
  assert.deepEqual(await listModels({ kind: 'ollama' }, { base: s.url }), [{ id: 'llama3:latest', name: 'llama3', context: 16384, price: { in: 0, out: 0 } }]);
  assert.equal(s.requests[0].url, '/api/tags');
});
test('listModels with a bad key rejects with ApiError 401 for every kind', async (t) => {
  const s = await serve(t, (_q, res) => sendJson(res, 401, { error: { message: 'bad key' } }));
  for (const kind of Object.keys(WIRE)) await assert.rejects(listModels({ kind }, { key: 'K', base: s.url }), (e) => e instanceof ApiError && e.status === 401 && e.message === 'bad key');
});

test('an answer cut off before its end is reported, not passed off as complete', async (t) => {
  const s = await serve(t, async (_q, res) => { res.writeHead(200); res.end(sseText([{ choices: [{ delta: { content: 'half' } }] }])); });
  await assert.rejects(collect(stream('openai', opts('openai', s.url))), /terminated/);
});
