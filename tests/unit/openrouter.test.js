import { test } from 'node:test'; import assert from 'node:assert/strict'; import { createHash } from 'node:crypto';
import { openRouterKey } from '../../src/main/oauth.js'; import { friendlyError } from '../../src/main/engine.js'; import { ApiError } from '../../src/main/adapters.js';
import { providerById, PROVIDERS } from '../../src/shared/providers.js'; import { serve, sendJson } from './helpers.js';

test('OpenRouter sign-in opens its page, takes the code back on this computer and swaps it for a key', async (t) => {
  let asked;
  const site = await serve(t, (_q, res, { url, json }) => {
    const ok = url === '/api/v1/auth/keys' && json.code === 'abc' && json.code_challenge_method === 'S256' && createHash('sha256').update(json.code_verifier).digest('base64url') === asked.get('code_challenge');
    sendJson(res, ok ? 200 : 403, ok ? { key: 'sk-or-v1-new' } : {});
  });
  const open = (link) => { const u = new URL(link); asked = u.searchParams; assert.equal(u.origin + u.pathname, `${site.url}/auth`); assert.equal(asked.get('key_label'), 'Cheapgeist'); setImmediate(() => fetch(`${asked.get('callback_url')}?code=abc&state=${asked.get('state')}`)); };
  assert.equal(await openRouterKey(open, new AbortController().signal, { site: site.url, api: `${site.url}/api/v1` }), 'sk-or-v1-new');
});
test('OpenRouter sign-in refuses a page with the wrong state, and Cancel ends the wait', async () => {
  const ac = new AbortController(); let page;
  const open = (link) => { const p = new URL(link).searchParams; page = fetch(`${p.get('callback_url')}?code=abc&state=nope`).then((r) => { setTimeout(() => ac.abort(), 10); return r.status; }); };
  await assert.rejects(openRouterKey(open, ac.signal, { api: 'http://127.0.0.1:9' }), /cancelled/);
  assert.equal(await page, 400);
});
test('a new free OpenRouter account is told what to do', () => {
  const p = providerById('openrouter'); const err = (status, message) => new ApiError(status, JSON.stringify({ error: { message } }));
  assert.equal(friendlyError(err(429, 'Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day'), p).action, 'brain');
  assert.equal(friendlyError(err(404, 'No endpoints available matching your guardrail restrictions and data policy.'), p).action, 'privacy');
});
test('free ways in come first and everything paid says so', () => {
  assert.equal(PROVIDERS[0].id, 'openrouter');
  for (const p of PROVIDERS) if (p.paid) assert.equal(p.badge, 'Paid', p.id);
  assert.ok(PROVIDERS.findIndex((p) => p.paid) > PROVIDERS.findLastIndex((p) => p.free));
});
