import './electron-stub.js';
import { test } from 'node:test'; import assert from 'node:assert/strict';
const { parseKeys, offLimits, toScreen } = await import('../../src/main/screen.js'); const { serious, secretField } = await import('../../src/main/browser.js'); const { forgetPictures } = await import('../../src/main/engine.js');

test('keys: common shortcuts, other spellings, and the ones refused', () => {
  assert.deepEqual(parseKeys('Ctrl + S').codes, [17, 83]); assert.deepEqual(parseKeys('return').names, ['Return']); assert.deepEqual(parseKeys('ctrl++').codes, [17, 187]); assert.deepEqual(parseKeys('alt+f4').codes, [18, 115]); assert.equal(parseKeys('esc').escape, true);
  for (const k of ['win+r', 'super', 'ctrl+alt+del', '', 'a+b+c+d+e', 'banana']) assert.throws(() => parseKeys(k), undefined, k);
});
test('terminals and password managers are off limits, ordinary apps are not', () => {
  for (const n of ['powershell.exe', 'CMD', 'WindowsTerminal.exe', 'KeePassXC', '1Password.exe', 'regedit.exe', 'consent.exe', 'gnome-terminal-server']) assert.equal(offLimits(n), true, n);
  for (const n of ['notepad.exe', 'WINWORD.EXE', 'chrome', '']) assert.equal(offLimits(n), false, n);
});
test('a point on the picture becomes the same spot on the screen', () => {
  const pic = { width: 1000, height: 500 }; assert.deepEqual(toScreen(500, 250, pic, { x: 0, y: 0, width: 2000, height: 1000 }), [1000, 500]); assert.deepEqual(toScreen(0, 0, pic, { x: -1920, y: 40, width: 1920, height: 960 }), [-1920, 40]);
  assert.ok(toScreen(1000, 500, pic, { x: 0, y: 0, width: 2000, height: 1000 })[0] < 2000); for (const [x, y] of [[-1, 0], [1001, 0], [NaN, 1], [undefined, 1]]) assert.throws(() => toScreen(x, y, pic, { x: 0, y: 0, width: 1, height: 1 }), /outside/);
});
test('buttons that need a yes, and boxes Cheapgeist never fills', () => {
  for (const name of ['Place order', 'Buy now', 'Send', 'Delete account', 'Checkout']) assert.equal(serious({ role: 'button', name }), true, name);
  for (const name of ['Next', 'Search', 'Show more']) assert.equal(serious({ role: 'button', name }), false, name); assert.equal(serious({ role: 'link', name: 'Order history' }), false); assert.equal(serious({ role: 'link', name: 'Unsubscribe' }), true);
  assert.equal(secretField({ type: 'password' }), true); assert.equal(secretField({ type: 'text', auto: 'cc-number' }), true); assert.equal(secretField({ type: 'text', name: 'Security code' }), true); assert.equal(secretField({ type: 'text', name: 'City' }), false);
});
test('only the newest pictures of the screen are kept', () => {
  const c = (n, name = 'screen_look') => ({ name, result: `p${n}`, images: ['x'] }); const steps = [{ calls: [c(1), c(9, 'read_file')] }, { calls: [c(2), c(3)] }, { calls: [c(4)] }]; forgetPictures(steps, 3);
  assert.equal(steps[0].calls[0].images, undefined); assert.match(steps[0].calls[0].result, /older picture removed/); assert.deepEqual([steps[0].calls[1], steps[1].calls[0], steps[1].calls[1], steps[2].calls[0]].map((x) => x.images?.length), [1, 1, 1, 1]);
});
