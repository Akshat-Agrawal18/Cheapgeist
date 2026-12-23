import './electron-stub.js';
import { test } from 'node:test'; import assert from 'node:assert/strict';
const { isPrivate, createWeb } = await import('../../src/main/web.js');

test('private and special IPv4', () => {
  for (const ip of ['0.0.0.0', '10.0.0.1', '127.0.0.1', '127.255.255.255', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '100.127.0.1', '224.0.0.1', '255.255.255.255']) assert.equal(isPrivate(ip), true, ip);
});
test('public IPv4, including neighbours of private ranges', () => {
  for (const ip of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '172.15.0.1', '172.32.0.1', '192.169.0.1', '169.253.0.1', '100.63.0.1', '100.128.0.1', '11.0.0.1', '223.255.255.255']) assert.equal(isPrivate(ip), false, ip);
});
test('private IPv6 and mapped addresses', () => {
  for (const ip of ['::1', '::', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'FE80::1', 'febf::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::7f00:1']) assert.equal(isPrivate(ip), true, ip);
});
test('public IPv6', () => { for (const ip of ['2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8']) assert.equal(isPrivate(ip), false, ip); });
test('decimal, hex, octal and short forms normalise to private through URL', () => {
  for (const u of ['http://2130706433/', 'http://0x7f000001/', 'http://0177.0.0.1/', 'http://127.1/', 'http://[0:0:0:0:0:ffff:127.0.0.1]/', 'http://[0:0:0:0:0:0:0:1]/']) assert.equal(isPrivate(new URL(u).hostname.replace(/^\[|\]$/g, '')), true, u);
});
test('read() refuses local and non-web addresses before opening any window', async () => {
  const web = createWeb(async () => ({ text: '' }));
  for (const u of ['http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:169.254.169.254]/', 'http://localhost/', 'http://router/', 'http://nas.local/', 'file:///etc/passwd', 'ftp://example.com/', 'not a url'])
    await assert.rejects(web.read(u), /only opens public web pages/, u);
});
test('read() refuses local names written with a trailing dot', async () => {
  const web = createWeb(async () => ({ text: '' }));
  for (const u of ['http://nas.local./', 'http://printer.lan./']) await assert.rejects(web.read(u), /only opens public web pages/, u);
});
