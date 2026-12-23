import { test } from 'node:test'; import assert from 'node:assert/strict'; import JSZip from 'jszip';
import { repoOf, placeOf, readPlugin, connectorOf } from '../../src/main/plugins.js';

test('store addresses: every way people write them, and nothing else', () => {
  for (const a of ['someone/store', 'https://github.com/someone/store', 'github.com/someone/store.git', 'https://www.github.com/someone/store/tree/main?x=1', 'git@github.com:someone/store.git', '  someone/store ']) assert.equal(repoOf(a), 'someone/store', a);
  for (const a of ['', 'store', 'https://gitlab.com/a/b', 'https://evil.example/github.com/a/b', 'a/..', '../../etc', null]) assert.throws(() => repoOf(a), /GitHub address/, String(a));
});
test('where a plugin lives, and which sources are refused', () => {
  assert.deepEqual(placeOf({ source: './plugins/a' }, 'o/s'), { repo: 'o/s', ref: 'HEAD', dir: 'plugins/a' });
  assert.deepEqual(placeOf({ source: 'a' }, 'o/s', 'plugins'), { repo: 'o/s', ref: 'HEAD', dir: 'plugins/a' });
  assert.deepEqual(placeOf({ source: { source: 'git-subdir', url: 'https://github.com/x/y.git', path: 'sub', sha: 'abc123' } }, 'o/s'), { repo: 'x/y', ref: 'abc123', dir: 'sub' });
  for (const source of ['../../elsewhere', { source: 'npm', package: 'x' }, { source: 'url', url: 'https://gitlab.com/a/b' }, { source: 'github', repo: 'a/b', ref: '../../c' }, undefined]) assert.ok(placeOf({ source }, 'o/s').no, JSON.stringify(source));
});
test('a plugin gives skills, commands and connectors; scripts and agents are left out and named', async () => {
  const z = new JSZip(), p = 'store-1/plugins/bread/'; z.file(`${p}.claude-plugin/plugin.json`, JSON.stringify({ name: 'bread', version: '1.2', homepage: 'http://not-secure.example' }));
  z.file(`${p}skills/bake/SKILL.md`, '---\nname: Bake\ndescription: Bakes.\n---\nDo it.'); z.file(`${p}commands/slice-it.md`, 'Slice $ARGUMENTS'); z.file(`${p}commands/README.md`, 'no'); z.file(`${p}hooks/hooks.json`, '{}'); z.file(`${p}agents/x.md`, 'x');
  z.file(`${p}.mcp.json`, JSON.stringify({ mcpServers: { shop: { type: 'http', url: 'https://shop.example/mcp' }, plain: { url: 'http://shop.example/mcp' } } })); z.file('store-1/plugins/bread-two/skills/other/SKILL.md', 'x');
  const r = await readPlugin(await z.generateAsync({ type: 'nodebuffer' }), { name: 'bread' }, 'plugins/bread');
  assert.deepEqual(r.skills.map((s) => s.name), ['Bake', 'Slice it']); assert.match(r.skills[1].raw, /Slice \(what the person asked for\)/); assert.deepEqual(r.connectors.map((c) => c.url), ['https://shop.example/mcp']); assert.deepEqual(r.skipped, ['helper agents', 'automatic scripts']); assert.equal(r.version, '1.2'); assert.equal(r.homepage, '');
});
test('a plugin cannot point outside itself', async () => {
  const z = new JSZip(); z.file('r/a/.claude-plugin/plugin.json', JSON.stringify({ name: 'a', skills: ['../b'], mcpServers: './x.json' })); z.file('r/b/SKILL.md', 'secret'); z.file('r/a/readme.md', 'x');
  assert.deepEqual((await readPlugin(await z.generateAsync({ type: 'nodebuffer' }), { name: 'a' }, 'a')).skills, []);
  await assert.rejects(readPlugin(Buffer.from('not a zip'), { name: 'a' }, ''), /could not be opened/); await assert.rejects(readPlugin(await z.generateAsync({ type: 'nodebuffer' }), { name: 'a' }, 'missing'), /empty/);
});
test('connector entries: defaults filled in, missing values asked for', () => {
  assert.deepEqual(connectorOf('my-shop', { url: 'https://${HOST:-shop.example}/mcp', headers: { Authorization: 'Bearer ${TOKEN}', 'X-Mode': 'fast' } }), { name: 'My shop', url: 'https://shop.example/mcp', secrets: { 'X-Mode': 'fast' }, needs: ['Authorization'] });
  assert.equal(connectorOf('x', { url: 'https://${HOST}/mcp' }), null); assert.equal(connectorOf('x', { command: ['sh'] }), null); assert.equal(connectorOf('x', null), null);
});
