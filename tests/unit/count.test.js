import { test } from 'node:test'; import assert from 'node:assert/strict'; import path from 'node:path';
import { countUser } from '../../src/main/count.js';
import { tmpDir } from './helpers.js';

test('counting: nothing without a yes, then once a day with only a random number and the computer kind', async (t) => {
  const dir = tmpDir(t); let countMe = null; const sent = [];
  const store = { settings: () => ({ countMe }), path: (f) => path.join(dir, f) };
  const at = (day, env = {}) => countUser({ store, env, platform: 'darwin', now: () => Date.parse(`${day}T12:00:00Z`), send: async (_, init) => { sent.push(JSON.parse(init.body)); } });
  assert.equal(await at('2027-01-01'), false, 'not asked yet'); countMe = false; assert.equal(await at('2027-01-01'), false);
  countMe = true; assert.equal(await at('2027-01-01'), true); assert.equal(await at('2027-01-01'), false); assert.equal(await at('2027-01-02'), true);
  assert.equal(await at('2027-01-03', { DO_NOT_TRACK: '1' }), false);
  assert.equal(sent.length, 2); assert.equal(sent[0].id, sent[1].id); assert.deepEqual(Object.keys(sent[0]).sort(), ['id', 'k', 'os', 'p']); assert.equal(sent[0].os, 'mac');
});
