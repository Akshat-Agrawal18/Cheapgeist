import { test } from 'node:test'; import assert from 'node:assert/strict';
import { isNewer, latestRelease, releasePage, createUpdates } from '../../src/main/updates.js';
import { createStore } from '../../src/main/store.js';
import { serve, sendJson, tmpDir } from './helpers.js';

test('isNewer compares version numbers, not text', () => {
  assert.ok(isNewer('1.10.0', '1.9.9')); assert.ok(isNewer('v2.0.0', '1.4.0')); assert.ok(isNewer('1.4.1', '1.4.0'));
  for (const [a, b] of [['1.4.0', '1.4.0'], ['1.3.9', '1.4.0'], ['1.5', '1.4.0'], ['1.5.0-beta', '1.4.0'], ['latest', '1.4.0'], ['', '1.4.0'], [undefined, '1.4.0']]) assert.equal(isNewer(a, b), false, String(a));
});
test('latestRelease takes only a plain version number from the answer', async (t) => {
  let body = { tag_name: 'v1.5.0', html_url: 'https://evil.test/get' };
  const s = await serve(t, (_q, res) => sendJson(res, 200, body));
  assert.equal(await latestRelease(s.url), '1.5.0'); assert.equal(releasePage('1.5.0'), 'https://github.com/Akshat-Agrawal18/Cheapgeist/releases/tag/v1.5.0');
  body = { tag_name: 'v1.5.0/../../x' }; await assert.rejects(latestRelease(s.url));
  assert.throws(() => releasePage('1.5.0?x=1'));
});
test('checks once a day, remembers the answer, and can be switched off', async (t) => {
  const s = await serve(t, (_q, res) => sendJson(res, 200, { tag_name: 'v1.5.0' }));
  const store = createStore(tmpDir(t), { enc: (v) => v, dec: (v) => v }); let now = 1e12;
  const u = createUpdates({ store, current: '1.4.0', url: s.url, now: () => now });
  assert.equal(await u.auto(), null); assert.equal(s.requests.length, 0, 'nothing is asked before setup is finished');
  store.setSettings({ onboarded: true });
  assert.deepEqual(await u.auto(), { version: '1.5.0' }); await u.auto(); assert.equal(s.requests.length, 1);
  now += 25 * 3600e3; await u.auto(); assert.equal(s.requests.length, 2);
  store.setSettings({ updateCheck: false }); now += 25 * 3600e3; assert.equal(await u.auto(), null); assert.equal(s.requests.length, 2); assert.equal(u.known(), null);
  assert.deepEqual(await u.check(), { latest: '1.5.0', newer: true }, 'the button still works');
  assert.equal(createUpdates({ store, current: '1.5.0', url: s.url, now: () => now }).known(), null, 'no notice once updated');
});
test('a clock that was set back does not stop the daily check', async (t) => {
  const s = await serve(t, (_q, res) => sendJson(res, 200, { tag_name: 'v1.5.0' }));
  const store = createStore(tmpDir(t), { enc: (v) => v, dec: (v) => v }); store.setSettings({ onboarded: true }); let now = 1e12;
  const u = createUpdates({ store, current: '1.4.0', url: s.url, now: () => now });
  await u.auto(); now -= 400 * 24 * 3600e3; await u.auto(); assert.equal(s.requests.length, 2);
});
test('a failed check is quiet when automatic and explained when asked for', async (t) => {
  const s = await serve(t, (_q, res) => sendJson(res, 403, { message: 'rate limit' }));
  const store = createStore(tmpDir(t), { enc: (v) => v, dec: (v) => v }); store.setSettings({ onboarded: true });
  const u = createUpdates({ store, current: '1.4.0', url: s.url });
  assert.equal(await u.auto(), null); await assert.rejects(u.check(), /Could not check/);
});
