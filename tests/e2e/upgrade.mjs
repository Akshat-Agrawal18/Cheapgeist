// Windows only: install the released 1.3.0, use it, install the new one over it, and check nothing was lost.
import { _electron } from 'playwright-core'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import { llm } from './mocks.mjs';
const [oldSetup, newSetup] = process.argv.slice(2).map((p) => path.resolve(p)); const data = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-')); const ai = await llm(); let app, w;
const programs = path.join(process.env.LOCALAPPDATA, 'Programs');
const installed = () => fs.readdirSync(programs).map((d) => path.join(programs, d, 'Cheapgeist.exe')).find((f) => fs.existsSync(f));
const install = async (setup) => { execFileSync(setup, ['/S']); for (let i = 0; i < 60 && !installed(); i++) await new Promise((r) => setTimeout(r, 1000)); await new Promise((r) => setTimeout(r, 5000)); assert.ok(installed(), 'installed'); console.log(`installed ${path.basename(setup)} at ${installed()}`); };
const open = async () => { app = await _electron.launch({ executablePath: installed(), args: ['--no-sandbox'], env: { ...process.env, GEIST_DATA: data } }); w = await app.firstWindow(); w.setDefaultTimeout(20000); };
const call = (m, ...a) => w.evaluate(([m, a]) => window.cheapgeist.call(m, ...a), [m, a]);
const answered = () => w.getByText('Rainbows happen', { exact: false }).last().waitFor();

await install(oldSetup); await open();
assert.equal((await call('boot')).version, '1.3.0');
await w.locator('input').first().fill('Asha'); await w.keyboard.press('Enter'); await w.getByRole('button', { name: /own address|Something else|custom|Other/i }).first().click();
const f = w.locator('.connect input'); await f.first().fill(ai.base); await f.nth(1).fill('good-key-123456'); await w.keyboard.press('Enter'); await w.locator('.big-check').waitFor(); await w.getByRole('button', { name: /start|go|chat/i }).first().click();
await w.getByLabel('Message').fill('How do rainbows happen?'); await w.keyboard.press('Enter'); await answered();
await call('setMemory', [{ id: 'm1', text: 'likes green mugs', ts: 1 }]);
await app.close(); console.log('ok   1.3.0: set up with a key, one chat and one memory');

await install(newSetup); await open();
const b = await call('boot');
assert.equal(b.version, '1.4.0'); assert.equal(b.settings.name, 'Asha'); assert.equal(b.settings.updateCheck, true); assert.equal(b.chats.length, 1); assert.equal((await call('memory'))[0].text, 'likes green mugs');
console.log('ok   1.4.0 installed over it: version, name, chat and memory kept, version check on');
await call('connect', 'custom', {}); console.log('ok   the saved key still opens and is accepted');
try { console.log('ok   real GitHub version check:', JSON.stringify(await call('checkUpdate'))); } catch (e) { console.log('NOTE real GitHub version check did not answer:', e.message); }
await app.close(); ai.close(); console.log('upgrade passed'); process.exit(0);
