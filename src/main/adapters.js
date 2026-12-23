// One streaming interface over five wire formats.
// Input history: {role:'user', parts:[{type:'text'|'image'|'pdf', ...}]} and
//                {role:'assistant', steps:[{text, reasoning, calls:[{id,name,input,result,isError}], raw}]}
// `raw` is the provider's own copy of a step. It is only kept while a turn is running, because signed
// reasoning must be returned within a tool loop but is safe to leave out of finished turns.
import { isChatModel, pickDefault } from '../shared/providers.js'; import { createHash } from 'node:crypto';

export class ApiError extends Error {
  constructor(status, body, retryAfter) {
    let msg = body;
    try { const j = JSON.parse(body); const e = Array.isArray(j) ? j[0]?.error : j.error; msg = e?.message ?? (typeof e === 'string' ? e : j.message) ?? body; } catch {}
    super(String(msg).slice(0, 600)); this.status = status; this.body = body; this.retryAfter = retryAfter;
  }
}
const sleep = (ms, signal) => new Promise((res, rej) => { const t = setTimeout(res, ms); signal?.addEventListener('abort', () => { clearTimeout(t); rej(signal.reason); }, { once: true }); });

async function post(url, headers, body, signal) {
  for (let attempt = 0; ; attempt++) {
    let r;
    try { r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal }); }
    catch (e) { if (signal?.aborted || attempt >= 2) throw e; await sleep(700 * 2 ** attempt, signal); continue; }
    if (r.ok) return r;
    const text = await r.text(), after = Number(r.headers.get('retry-after')) || 0;
    if ((r.status === 429 || r.status === 529 || r.status >= 500) && attempt < 2 && after <= 20 && !/quota|billing|credit/i.test(text)) { await sleep((after || 1.5 * 2 ** attempt) * 1000, signal); continue; }
    throw new ApiError(r.status, text, after);
  }
}
/** Providers differ in which extras a model accepts. Try with them, and drop the ones it complains about. */
async function postLenient(url, headers, body, signal, optional) {
  const b = { ...body };
  for (;;) {
    try { return await post(url, headers, b, signal); }
    catch (e) {
      if (!(e instanceof ApiError) || ![400, 404, 422].includes(e.status)) throw e;
      const drop = optional.find(([re, apply]) => re.test(e.body) && apply(b));
      if (!drop) throw e;
    }
  }
}
const dropKey = (k) => (b) => (b[k] === undefined ? false : (delete b[k], true));

async function* lines(res) {
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let i; while ((i = buf.indexOf('\n')) >= 0) { yield buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); }
  }
  if (buf.trim()) yield buf;
}
async function* sse(res) {
  let data = [];
  const flush = function* () { if (data.length) { const s = data.join('\n'); data = []; if (s !== '[DONE]') { try { yield JSON.parse(s); } catch {} } } };
  for await (const l of lines(res)) { if (l === '') yield* flush(); else if (l.startsWith('data:')) data.push(l.slice(5).replace(/^ /, '')); }
  yield* flush();
}
const parseArgs = (s) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' ? { input: v } : { input: {}, bad: true }; } catch { return { input: {}, bad: true }; } };
const pdfAsText = (p) => ({ type: 'text', text: `<file name="${p.name}">\n${p.text || '(no readable text)'}\n</file>` });
const resultText = (c) => c.result ?? '(stopped before it finished)';

/* ---------- Anthropic ---------- */
const adaptive = (m) => /(opus|sonnet)-4-[6-9]|(opus|sonnet|haiku|fable|mythos)-[5-9]/.test(m);
async function* anthropic(o) {
  const messages = [];
  for (const m of o.messages) {
    if (m.role === 'user') messages.push({ role: 'user', content: m.parts.map((p) => p.type === 'image' ? { type: 'image', source: { type: 'base64', media_type: p.mime, data: p.data } } : p.type === 'pdf' ? (p.data ? { type: 'document', title: p.name, source: { type: 'base64', media_type: 'application/pdf', data: p.data } } : pdfAsText(p)) : { type: 'text', text: p.text }) });
    else for (const s of m.steps) {
      const content = s.raw?.kind === 'anthropic' && s.raw.model === o.model ? s.raw.data : [...(s.text?.trim() ? [{ type: 'text', text: s.text }] : []), ...s.calls.map((c) => ({ type: 'tool_use', id: safeId(c.id), name: c.name, input: c.input }))];
      if (content.length) messages.push({ role: 'assistant', content });
      if (s.calls.length) messages.push({ role: 'user', content: s.calls.map((c) => ({ type: 'tool_result', tool_use_id: s.raw?.kind === 'anthropic' ? c.id : safeId(c.id), is_error: !!c.isError, content: c.images?.length ? [{ type: 'text', text: resultText(c) }, ...c.images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } }))] : resultText(c) })) });
    }
  }
  const body = { model: o.model, stream: true, system: o.system, messages: mergeUsers(messages), max_tokens: Math.min(o.maxOutput || 32000, 64000), cache_control: { type: 'ephemeral' } };
  if (o.tools?.length) body.tools = o.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema, eager_input_streaming: true }));
  if (adaptive(o.model)) { body.thinking = { type: 'adaptive', display: 'summarized' }; if (o.effort) body.output_config = { effort: o.effort }; }
  else if (o.effort === 'high' || o.effort === 'max') body.thinking = { type: 'enabled', budget_tokens: 8000 };
  const res = await postLenient(`${o.base}/messages`, { 'x-api-key': o.key, 'anthropic-version': '2023-06-01' }, body, o.signal, [
    [/effort|output_config/, dropKey('output_config')], [/thinking/, dropKey('thinking')], [/cache_control/, dropKey('cache_control')],
    [/eager_input/, (b) => b.tools?.[0]?.eager_input_streaming ? (b.tools = b.tools.map(({ eager_input_streaming, ...t }) => t), true) : false],
    [/max_tokens/, (b) => b.max_tokens > 8192 ? (b.max_tokens = 8192, true) : false],
  ]);
  const blocks = [], usage = { in: 0, out: 0, cached: 0 }; let whole = false, stop = 'end';
  for await (const e of sse(res)) {
    if (e.type === 'message_start') { const u = e.message.usage; usage.cached = u.cache_read_input_tokens || 0; usage.written = u.cache_creation_input_tokens || 0; usage.in = u.input_tokens + usage.cached + usage.written; usage.out = u.output_tokens || 0; }
    else if (e.type === 'content_block_start') { const b = blocks[e.index] = { ...e.content_block }; if (b.type === 'tool_use') { b.json = ''; yield { type: 'tool_start', id: b.id, name: b.name }; } }
    else if (e.type === 'content_block_delta') {
      const b = blocks[e.index], d = e.delta;
      if (d.type === 'text_delta') { b.text = (b.text || '') + d.text; yield { type: 'text', delta: d.text }; }
      else if (d.type === 'thinking_delta') { b.thinking = (b.thinking || '') + d.thinking; if (d.thinking) yield { type: 'thinking', delta: d.thinking }; }
      else if (d.type === 'signature_delta') b.signature = (b.signature || '') + d.signature;
      else if (d.type === 'input_json_delta') { b.json += d.partial_json; yield { type: 'tool_delta', id: b.id, delta: d.partial_json }; }
    } else if (e.type === 'message_delta') { whole = true; if (e.usage?.output_tokens) usage.out = e.usage.output_tokens; const r = e.delta?.stop_reason; stop = r === 'max_tokens' ? 'length' : r === 'refusal' ? 'refusal' : r === 'tool_use' ? 'tools' : 'end'; }
    else if (e.type === 'error') throw new ApiError(e.error?.type === 'overloaded_error' ? 529 : 500, JSON.stringify(e));
  }
  const calls = [];
  const data = blocks.filter(Boolean).map((b) => { if (b.type !== 'tool_use') return b; const { json, ...rest } = b; const a = parseArgs(json || JSON.stringify(b.input)); calls.push({ id: b.id, name: b.name, ...a }); return { ...rest, input: a.input }; }).filter((b) => b.type !== 'text' || b.text);
  if (!whole) throw new Error('terminated'); // the line was cut before the answer was complete
  yield { type: 'done', stop, usage, calls: stop === 'tools' ? calls : [], raw: { kind: 'anthropic', model: o.model, data } };
}
const safeId = (id) => /^[\w-]{1,64}$/.test(id) ? id : 'call_' + createHash('sha1').update(String(id)).digest('hex').slice(0, 20);
function mergeUsers(ms) { const out = []; for (const m of ms) { const l = out.at(-1); if (l && l.role === m.role && m.role === 'user') l.content = [...l.content, ...m.content]; else out.push({ ...m }); } return out; }

/* ---------- OpenAI Responses ---------- */
const reasons = (m) => /^(gpt-([5-9]|\d\d)|o\d)/.test(m);
async function* responses(o) {
  const input = [];
  for (const m of o.messages) {
    if (m.role === 'user') input.push({ role: 'user', content: m.parts.map((p) => p.type === 'image' ? { type: 'input_image', image_url: `data:${p.mime};base64,${p.data}` } : p.type === 'pdf' ? (p.data ? { type: 'input_file', filename: p.name, file_data: `data:application/pdf;base64,${p.data}` } : { type: 'input_text', text: pdfAsText(p).text }) : { type: 'input_text', text: p.text }) });
    else for (const s of m.steps) {
      if (s.raw?.kind === 'responses' && s.raw.model === o.model) input.push(...s.raw.data);
      else { if (s.text?.trim()) input.push({ role: 'assistant', content: s.text }); for (const c of s.calls) input.push({ type: 'function_call', call_id: safeId(c.id), name: c.name, arguments: JSON.stringify(c.input) }); }
      for (const c of s.calls) { const t = (c.isError ? 'Error: ' : '') + resultText(c); input.push({ type: 'function_call_output', call_id: s.raw?.kind === 'responses' ? c.id : safeId(c.id), output: c.images?.length ? [{ type: 'input_text', text: t }, ...c.images.map((i) => ({ type: 'input_image', image_url: `data:${i.mime};base64,${i.data}` }))] : t }); }
    }
  }
  const body = { model: o.model, instructions: o.system, input, stream: true, store: false };
  if (o.tools?.length) body.tools = o.tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.schema, strict: false }));
  if (reasons(o.model)) { body.include = ['reasoning.encrypted_content']; body.reasoning = { summary: 'auto', ...(o.effort ? { effort: o.effort === 'max' ? 'xhigh' : o.effort } : {}) }; }
  const res = await postLenient(`${o.base}/responses`, { authorization: `Bearer ${o.key}` }, body, o.signal, [
    [/summary|verified/i, (b) => b.reasoning?.summary ? (b.reasoning = { ...b.reasoning, summary: undefined }, true) : false],
    [/xhigh|effort/i, (b) => b.reasoning?.effort === 'xhigh' ? (b.reasoning = { ...b.reasoning, effort: 'high' }, true) : false],
    [/reasoning|effort/i, dropKey('reasoning')], [/encrypted|include/i, dropKey('include')],
  ]);
  const raw = [], calls = [], usage = { in: 0, out: 0, cached: 0 }; let whole = false, stop = 'end'; const ids = {};
  for await (const e of sse(res)) {
    if (e.type === 'response.output_text.delta' || e.type === 'response.refusal.delta') yield { type: 'text', delta: e.delta };
    else if (e.type === 'response.reasoning_summary_text.delta') yield { type: 'thinking', delta: e.delta };
    else if (e.type === 'response.reasoning_summary_part.added' && e.summary_index > 0) yield { type: 'thinking', delta: '\n\n' };
    else if (e.type === 'response.output_item.added' && e.item?.type === 'function_call') { ids[e.output_index] = e.item.call_id; yield { type: 'tool_start', id: e.item.call_id, name: e.item.name }; }
    else if (e.type === 'response.function_call_arguments.delta') yield { type: 'tool_delta', id: ids[e.output_index], delta: e.delta };
    else if (e.type === 'response.output_item.done') {
      const it = e.item;
      if (it.type === 'function_call') { calls.push({ id: it.call_id, name: it.name, ...parseArgs(it.arguments) }); raw.push({ type: 'function_call', call_id: it.call_id, name: it.name, arguments: it.arguments }); }
      else if (it.type === 'reasoning' && it.encrypted_content) raw.push({ type: 'reasoning', summary: it.summary ?? [], encrypted_content: it.encrypted_content });
      else if (it.type === 'message') raw.push({ type: 'message', role: 'assistant', content: it.content, ...(it.phase ? { phase: it.phase } : {}) });
    } else if (e.type === 'response.completed' || e.type === 'response.incomplete') { whole = true; const u = e.response.usage; if (u) { usage.in = u.input_tokens; usage.out = u.output_tokens; usage.cached = u.input_tokens_details?.cached_tokens || 0; } if (e.type === 'response.incomplete') stop = e.response.incomplete_details?.reason === 'content_filter' ? 'refusal' : 'length'; }
    else if (e.type === 'response.failed') throw new ApiError(500, JSON.stringify({ error: e.response.error }));
    else if (e.type === 'error') throw new ApiError(500, JSON.stringify({ error: e.error ?? e }));
  }
  if (!whole) throw new Error('terminated'); // the line was cut before the answer was complete
  yield { type: 'done', stop: calls.length && stop === 'end' ? 'tools' : stop, usage, calls: stop === 'end' ? calls : [], raw: { kind: 'responses', model: o.model, data: raw } };
}

/* ---------- OpenAI-style chat completions (OpenRouter, Groq, Mistral, DeepSeek, xAI, custom) ---------- */
async function* chat(o) {
  const tid = o.provider === 'mistral' ? (id) => createHash('sha1').update(String(id)).digest('hex').slice(0, 9) : safeId;
  const messages = [{ role: 'system', content: o.system }];
  for (const m of o.messages) {
    if (m.role === 'user') { const c = m.parts.map((p) => p.type === 'image' ? { type: 'image_url', image_url: { url: `data:${p.mime};base64,${p.data}` } } : p.type === 'pdf' ? pdfAsText(p) : { type: 'text', text: p.text }); messages.push({ role: 'user', content: c.every((x) => x.type === 'text') ? c.map((x) => x.text).join('\n\n') : c }); }
    else for (const s of m.steps) {
      const own = s.raw?.kind === 'openai' && s.raw.model === o.model;
      if (!s.text?.trim() && !s.calls.length) continue;
      messages.push({ role: 'assistant', content: s.text || (s.calls.length ? null : ''), ...(own ? s.raw.data : {}), ...(s.calls.length ? { tool_calls: s.calls.map((c) => ({ id: tid(c.id), type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } })) } : {}) });
      for (const c of s.calls) messages.push({ role: 'tool', tool_call_id: tid(c.id), content: (c.isError ? 'Error: ' : '') + resultText(c) });
      const imgs = s.calls.flatMap((c) => c.images || []); if (imgs.length) messages.push({ role: 'user', content: [{ type: 'text', text: 'Images returned by the tools above:' }, ...imgs.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } }))] });
    }
  }
  const body = { model: o.model, messages, stream: true, stream_options: { include_usage: true } };
  if (o.tools?.length) body.tools = o.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }));
  const eff = o.effort === 'max' ? 'high' : o.effort;
  if (eff) { if (o.provider === 'openrouter') body.reasoning = { effort: eff }; else if (o.provider !== 'mistral' && o.provider !== 'deepseek') body.reasoning_effort = eff; }
  const res = await postLenient(`${o.base}/chat/completions`, { ...(o.key ? { authorization: `Bearer ${o.key}` } : {}), ...(o.provider === 'openrouter' ? { 'x-title': 'Cheapgeist' } : {}) }, body, o.signal, [
    [/reasoning|effort/i, (b) => dropKey('reasoning_effort')(b) || dropKey('reasoning')(b)], [/stream_options|include_usage/i, dropKey('stream_options')],
    [/tool|function/i, dropKey('tools')],
  ]);
  const calls = [], usage = { in: 0, out: 0, cached: 0 }; let whole = false, stop = 'end', reasoning = '', details = [];
  for await (const e of sse(res)) {
    if (e.error) throw new ApiError([e.error.status_code, e.error.code, e.error.status].map(Number).find((n) => n >= 400 && n < 600) || (/rate.?limit|RESOURCE_EXHAUSTED/i.test(JSON.stringify(e.error)) ? 429 : 500), JSON.stringify(e));
    const u = e.usage ?? e.x_groq?.usage; if (u) { usage.in = u.prompt_tokens || 0; usage.out = u.completion_tokens || 0; usage.cached = u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0; if (typeof u.cost === 'number') usage.cost = u.cost; }
    const c = e.choices?.[0]; if (!c) continue; const d = c.delta ?? {};
    const r = d.reasoning_content ?? d.reasoning; if (typeof r === 'string' && r) { reasoning += r; yield { type: 'thinking', delta: r }; }
    if (d.reasoning_details) details.push(...d.reasoning_details);
    if (typeof d.content === 'string') { if (d.content) yield { type: 'text', delta: d.content }; }
    else if (Array.isArray(d.content)) for (const x of d.content) { if (x.type === 'text') yield { type: 'text', delta: x.text }; else if (x.type === 'thinking') for (const y of x.thinking || []) if (y.text) yield { type: 'thinking', delta: y.text }; }
    for (const [n, t] of (d.tool_calls || []).entries()) {
      const i = t.index ?? n; let k = calls[i];
      if (!k) { k = calls[i] = { id: t.id || `call_${Date.now().toString(36)}${i}`, name: t.function?.name || '', json: '' }; yield { type: 'tool_start', id: k.id, name: k.name }; }
      if (t.function?.arguments) { const a = typeof t.function.arguments === 'string' ? t.function.arguments : JSON.stringify(t.function.arguments); k.json += a; yield { type: 'tool_delta', id: k.id, delta: a }; }
    }
    if (c.finish_reason) whole = true; if (c.finish_reason) stop = c.finish_reason === 'length' ? 'length' : c.finish_reason === 'content_filter' ? 'refusal' : 'end';
  }
  const done = calls.filter(Boolean).map(({ json, ...k }) => ({ ...k, ...parseArgs(json) }));
  const data = o.provider === 'deepseek' && reasoning ? { reasoning_content: reasoning } : details.length ? { reasoning_details: mergeDetails(details) } : {};
  if (!whole) throw new Error('terminated'); // the line was cut before the answer was complete
  yield { type: 'done', stop: done.length && stop === 'end' ? 'tools' : stop, usage, calls: stop === 'end' ? done : [], raw: { kind: 'openai', model: o.model, data } };
}
function mergeDetails(ds) { const out = []; for (const d of ds) { const l = out.at(-1); if (l && l.type === d.type && l.index === d.index) { for (const k of ['text', 'summary', 'data']) if (d[k]) l[k] = (l[k] || '') + d[k]; if (d.signature) l.signature = d.signature; } else out.push({ ...d }); } return out; }

/* ---------- Gemini ---------- */
/** Gemini understands a subset of JSON Schema. */
export function geminiSchema(s) {
  if (!s || typeof s !== 'object') return s;
  if (Array.isArray(s.type)) { const t = s.type.filter((x) => x !== 'null'); s = { ...s, type: t[0], nullable: t.length < s.type.length || undefined }; }
  const any = s.anyOf ?? s.oneOf; const out = {};
  for (const k of ['type', 'description', 'enum', 'required', 'nullable', 'format', 'minimum', 'maximum', 'minItems', 'maxItems']) if (s[k] !== undefined) out[k] = s[k];
  if (out.format && !['enum', 'date-time', 'int32', 'int64', 'float', 'double'].includes(out.format)) delete out.format;
  if (out.enum) { out.enum = out.enum.map(String); out.type = 'string'; }
  if (any) out.anyOf = any.map(geminiSchema);
  if (s.properties) out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, geminiSchema(v)]));
  if (out.required) { out.required = out.required.filter((k) => out.properties?.[k]); if (!out.required.length) delete out.required; }
  if (s.items) out.items = geminiSchema(s.items); else if (out.type === 'array') out.items = { type: 'string' };
  if (!out.type && !out.anyOf) out.type = out.properties ? 'object' : 'string';
  return out;
}
async function* gemini(o) {
  const contents = [], push = (role, parts) => { const l = contents.at(-1); if (l?.role === role) l.parts.push(...parts); else contents.push({ role, parts: [...parts] }); };
  for (const m of o.messages) {
    if (m.role === 'user') push('user', m.parts.map((p) => p.type === 'image' ? { inlineData: { mimeType: p.mime, data: p.data } } : p.type === 'pdf' ? (p.data ? { inlineData: { mimeType: 'application/pdf', data: p.data } } : { text: pdfAsText(p).text }) : { text: p.text }));
    else for (const s of m.steps) {
      const own = s.raw?.kind === 'gemini' && s.raw.model === o.model;
      const parts = own ? s.raw.data : [...(s.text?.trim() ? [{ text: s.text }] : []), ...s.calls.map((c, i) => ({ functionCall: { name: c.name, args: c.input }, ...(i ? {} : { thoughtSignature: 'skip_thought_signature_validator' }) }))];
      if (parts.length) push('model', parts);
      if (s.calls.length) push('user', [...s.calls.map((c) => ({ functionResponse: { ...(own && c.native ? { id: c.native } : {}), name: c.name, response: c.isError ? { error: resultText(c) } : { result: resultText(c) } } })), ...s.calls.flatMap((c) => (c.images || []).map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } })))]);
    }
  }
  const body = { systemInstruction: { parts: [{ text: o.system }] }, contents, generationConfig: { thinkingConfig: { includeThoughts: true } } };
  if (o.effort) { const e = o.effort === 'max' ? 'high' : o.effort; if (/gemini-2\.5/.test(o.model)) body.generationConfig.thinkingConfig.thinkingBudget = { low: 1024, medium: 8192, high: 24576 }[e]; else body.generationConfig.thinkingConfig.thinkingLevel = e; }
  if (o.tools?.length) body.tools = [{ functionDeclarations: o.tools.map((t) => ({ name: t.name, description: t.description, ...(Object.keys(t.schema.properties || {}).length ? { parameters: geminiSchema(t.schema) } : {}) })) }];
  const res = await postLenient(`${o.base}/models/${encodeURIComponent(o.model)}:streamGenerateContent?alt=sse`, { 'x-goog-api-key': o.key }, body, o.signal, [[/thinking|thought/i, dropKey('generationConfig')], [/function calling|tool/i, dropKey('tools')]]);
  const data = [], calls = [], usage = { in: 0, out: 0, cached: 0 }; let whole = false, stop = 'end';
  for await (const e of sse(res)) {
    if (e.error) throw new ApiError([e.error.status_code, e.error.code, e.error.status].map(Number).find((n) => n >= 400 && n < 600) || (/rate.?limit|RESOURCE_EXHAUSTED/i.test(JSON.stringify(e.error)) ? 429 : 500), JSON.stringify(e));
    const u = e.usageMetadata; if (u) { usage.in = u.promptTokenCount || 0; usage.out = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0); usage.cached = u.cachedContentTokenCount || 0; }
    if (e.promptFeedback?.blockReason) { stop = 'refusal'; whole = true; }
    const c = e.candidates?.[0]; if (!c) continue;
    for (const p of c.content?.parts || []) {
      if (p.thought) { if (p.text) yield { type: 'thinking', delta: p.text }; continue; }
      const l = data.at(-1);
      if (p.text !== undefined && !p.functionCall && l?.text !== undefined && !l.thoughtSignature && !p.thoughtSignature) l.text += p.text; else if (p.text !== '' || p.thoughtSignature) data.push({ ...p });
      if (p.text) yield { type: 'text', delta: p.text };
      if (p.functionCall) { const id = p.functionCall.id || `call_${Date.now().toString(36)}_${calls.length}`; calls.push({ id, native: p.functionCall.id, name: p.functionCall.name, input: p.functionCall.args || {} }); yield { type: 'tool_start', id, name: p.functionCall.name }; yield { type: 'tool_delta', id, delta: JSON.stringify(p.functionCall.args || {}) }; }
    }
    if (c.finishReason) whole = true; if (c.finishReason && c.finishReason !== 'STOP') stop = c.finishReason === 'MAX_TOKENS' ? 'length' : /SAFETY|PROHIBITED|BLOCK|RECITATION/.test(c.finishReason) ? 'refusal' : stop;
  }
  if (!whole) throw new Error('terminated'); // the line was cut before the answer was complete
  yield { type: 'done', stop: calls.length && stop === 'end' ? 'tools' : stop, usage, calls: stop === 'end' ? calls : [], raw: { kind: 'gemini', model: o.model, data } };
}

/* ---------- Ollama (local) ---------- */
async function* ollama(o) {
  const messages = [{ role: 'system', content: o.system }];
  for (const m of o.messages) {
    if (m.role === 'user') messages.push({ role: 'user', content: m.parts.filter((p) => p.type !== 'image').map((p) => p.type === 'pdf' ? pdfAsText(p).text : p.text).join('\n\n'), ...(m.parts.some((p) => p.type === 'image') ? { images: m.parts.filter((p) => p.type === 'image').map((p) => p.data) } : {}) });
    else for (const s of m.steps) { if (!s.text?.trim() && !s.calls.length) continue; messages.push({ role: 'assistant', content: s.text || '', ...(s.calls.length ? { tool_calls: s.calls.map((c) => ({ function: { name: c.name, arguments: c.input } })) } : {}) }); for (const c of s.calls) messages.push({ role: 'tool', tool_name: c.name, content: (c.isError ? 'Error: ' : '') + resultText(c) }); }
  }
  const body = { model: o.model, messages, stream: true, options: { num_ctx: o.context || 16384 } };
  if (o.effort) body.think = o.effort !== 'low';
  if (o.tools?.length) body.tools = o.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }));
  const res = await postLenient(`${o.base}/api/chat`, {}, body, o.signal, [[/think/i, dropKey('think')], [/tool/i, dropKey('tools')]]);
  const calls = [], usage = { in: 0, out: 0, cached: 0 }; let whole = false, stop = 'end';
  for await (const l of lines(res)) {
    if (!l.trim()) continue; const e = JSON.parse(l); if (e.error) throw new ApiError(500, l);
    if (e.message?.thinking) yield { type: 'thinking', delta: e.message.thinking };
    if (e.message?.content) yield { type: 'text', delta: e.message.content };
    for (const t of e.message?.tool_calls || []) { const id = `call_${Date.now().toString(36)}_${calls.length}`; calls.push({ id, name: t.function.name, input: t.function.arguments || {} }); yield { type: 'tool_start', id, name: t.function.name }; yield { type: 'tool_delta', id, delta: JSON.stringify(t.function.arguments || {}) }; }
    if (e.done) { whole = true; usage.in = e.prompt_eval_count || 0; usage.out = e.eval_count || 0; if (e.done_reason === 'length') stop = 'length'; }
  }
  if (!whole) throw new Error('terminated'); // the line was cut before the answer was complete
  yield { type: 'done', stop: calls.length && stop === 'end' ? 'tools' : stop, usage, calls: stop === 'end' ? calls : [], raw: { kind: 'ollama', model: o.model, data: null } };
}

export const stream = (kind, o) => ({ anthropic, responses, openai: chat, gemini, ollama })[kind](o);

/** Ask the provider which models this key can use. Doubles as the "does this key work?" check. */
export async function listModels(p, { key, base = p.base }, signal = AbortSignal.timeout(20000)) {
  const get = async (url, headers = {}) => { const r = await fetch(url, { headers, signal }); if (!r.ok) throw new ApiError(r.status, await r.text()); return r.json(); };
  if (p.kind === 'anthropic') return (await get(`${base}/models?limit=100`, { 'x-api-key': key, 'anthropic-version': '2023-06-01' })).data.map((m) => ({ id: m.id, name: m.display_name, context: m.max_input_tokens, maxOutput: m.max_tokens, vision: true }));
  if (p.kind === 'gemini') { const out = []; let t = ''; do { const j = await get(`${base}/models?pageSize=200${t && `&pageToken=${t}`}`, { 'x-goog-api-key': key }); out.push(...(j.models || [])); t = j.nextPageToken || ''; } while (t); return out.filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName, context: m.inputTokenLimit, vision: true })); }
  if (p.kind === 'ollama') return ((await get(`${base}/api/tags`)).models || []).map((m) => ({ id: m.name, name: m.name.replace(/:latest$/, ''), context: 16384, price: { in: 0, out: 0 } }));
  if (p.id === 'openrouter') await get(`${base}/key`, { authorization: `Bearer ${key}` }); // the model list is public, so check the key itself
  const j = await get(`${base}/models`, key ? { authorization: `Bearer ${key}` } : {});
  if (p.id === 'nvidia') { // the list may be public too, so ask one tiny question; only a refused key counts as a no
    const model = pickDefault(p, (j.data || j).filter((m) => isChatModel(m.id))); const r = await fetch(`${base}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: 'user', content: 'Hi' }] }), signal }).catch(() => null); if (r && [401, 403].includes(r.status)) throw new ApiError(r.status, await r.text());
  }
  return (j.data || j).filter((m) => m.active !== false).map((m) => ({ id: m.id, name: p.id === 'openrouter' ? m.name : m.id, created: m.created, context: m.context_length ?? m.context_window ?? m.max_context_length, ...(m.pricing ? { price: { in: +m.pricing.prompt * 1e6, out: +m.pricing.completion * 1e6 }, vision: m.architecture?.input_modalities?.includes('image'), tools: m.supported_parameters?.includes('tools') } : {}) }));
}
