import { test } from 'node:test'; import assert from 'node:assert/strict';
import { detectProvider, cleanKey, pickDefault, isChatModel, providerById, PROVIDERS } from '../../src/shared/providers.js';

test('detectProvider by key shape, null when unsure', () => {
  const k = { google: ['AIzaSyA-1234', 'AQ.Ab8RN6'], anthropic: ['sk-ant-api03-x'], openai: ['sk-proj-x', 'sk-svcacct-x', 'sk-None-x'], openrouter: ['sk-or-v1-x'], groq: ['gsk_x'], xai: ['xai-x'], nvidia: ['nvapi-x'] };
  for (const [id, keys] of Object.entries(k)) for (const x of keys) assert.equal(detectProvider(x), id, x);
  for (const x of ['sk-abc123', 'abcdef', '', null, undefined]) assert.equal(detectProvider(x), null, String(x));
  assert.equal(detectProvider('  Bearer sk-ant-x\n'), 'anthropic');
});
test('a key pasted as a quoted "Bearer …" string is still cleaned', () => { assert.equal(cleanKey('"Bearer sk-ant-x"'), 'sk-ant-x'); });
test('cleanKey strips what people paste around keys', () => {
  for (const s of ['  sk-abc  ', '"sk-abc"', "'sk-abc'", '`sk-abc`', 'Bearer sk-abc', 'bearer  sk-abc\n', 'OPENAI_API_KEY=sk-abc', 'export OPENAI_API_KEY="sk-abc"', 'sk-\nabc', '\ufeffsk-abc\u200b']) assert.equal(cleanKey(s), 'sk-abc', JSON.stringify(s));
  assert.equal(cleanKey(undefined), '');
});
const pick = (id, ids) => pickDefault(providerById(id), ids.map((x) => (typeof x === 'string' ? { id: x } : x)));
test('pickDefault chooses the intended model per provider', () => {
  assert.equal(pick('anthropic', ['claude-haiku-5-5', 'claude-opus-5-5', 'claude-opus-5-6', 'claude-sonnet-5-6']), 'claude-opus-5-6');
  assert.equal(pick('openai', ['gpt-4', 'gpt-5.5', 'gpt-6', 'gpt-6-mini', 'o3']), 'gpt-6');
  assert.equal(pick('google', ['gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-3-flash-lite', 'gemini-3-flash', 'gemini-3-flash-image', 'gemini-3-pro']), 'gemini-3-flash');
  assert.equal(pick('xai', ['grok-3', 'grok-4.5', 'grok-4']), 'grok-4.5');
  assert.equal(pick('openrouter', ['a/b', 'c/d:free', 'openrouter/free']), 'openrouter/free');
  assert.equal(pick('google', ['gemini-3-flash-preview']), 'gemini-3-flash-preview');
  assert.equal(pick('custom', []), null);
  for (const p of PROVIDERS) assert.equal(pickDefault(p, [{ id: 'only-model' }]), 'only-model', p.id);
});
test('isChatModel', () => {
  for (const id of ['gpt-6', 'claude-opus-5-6', 'gemini-3-flash', 'llama-3.3-70b', 'mistral-large-latest', 'grok-4', 'deepseek-chat', 'o3']) assert.equal(isChatModel(id), true, id);
  for (const id of ['text-embedding-3-large', 'whisper-1', 'tts-1', 'dall-e-3', 'gpt-image-1', 'omni-moderation-latest', 'gpt-realtime', 'gpt-4o-audio-preview', 'imagen-4', 'veo-3', 'llama-guard-4', 'mistral-ocr-latest', 'babbage-002', 'sora-2']) assert.equal(isChatModel(id), false, id);
});
