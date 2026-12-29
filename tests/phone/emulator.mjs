// Drives the real Android app on a virtual phone against the real desktop app (with a pretend model).
import { _android, _electron } from 'playwright-core'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict'; import electron from 'electron';
import { llm } from '../e2e/mocks.mjs';
const PKG = 'app.cheapgeist.phone'; const API = +process.env.API; fs.mkdirSync('shots', { recursive: true });
const results = []; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ai = await llm(); const data = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-'));
const app = await _electron.launch({ executablePath: electron, args: ['.', '--no-sandbox'], env: { ...process.env, GEIST_DATA: data } });
const w = await app.firstWindow(); await w.waitForFunction(() => window.cheapgeist);
const call = (m, ...a) => w.evaluate(([m, a]) => window.cheapgeist.call(m, ...a), [m, a]);
await call('setSettings', { onboarded: true, name: 'Test', updateCheck: false, priceList: false });
await call('connect', 'custom', { key: 'good-key-123456', base: ai.base });
const provider = (await call('boot')).providers.find((p) => p.id === 'custom');
await call('setSettings', { provider: 'custom', model: provider.models[0].id, phone: true });
for (let i = 0; i < 50 && !(await app.evaluate(() => globalThis.cheapgeistTest.remote.on)); i++) await sleep(100);
const { key, port } = await app.evaluate(() => ({ key: globalThis.cheapgeistTest.store.getSecret('phone:key'), port: globalThis.cheapgeistTest.remote.port() }));

const [device] = await _android.devices(); device.setDefaultTimeout(60000);
const sh = async (c) => String(await device.shell(c));
await device.installApk(process.env.APK);
if (API >= 33) await sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
let page; const errors = [];
const attach = async () => { await sleep(1500); const view = await device.webView({ pkg: PKG }); page = await view.page(); page.setDefaultTimeout(45000); page.on('pageerror', (e) => errors.push(String(e).slice(0, 200))); };
const launch = () => sh(`am start -W -n ${PKG}/.MainActivity`);
// Android's own windows (the confirm dialog) are outside the web page: read them from the screen and tap.
const screen = async () => { await sh('uiautomator dump /sdcard/ui.xml'); return sh('cat /sdcard/ui.xml'); };
const tapId = async (id) => { let xml = ''; for (let i = 0; i < 30; i++) { xml = await screen(); const m = xml.match(new RegExp(`resource-id="${id}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`)); if (m) { await sh(`input tap ${(+m[1] + +m[3]) >> 1} ${(+m[2] + +m[4]) >> 1}`); return xml; } await sleep(1000); } throw new Error(`no ${id} on screen: ${[...xml.matchAll(/text="([^"]+)"/g)].map((x) => x[1]).join(' | ').slice(0, 200)}`); };
const see = async () => { try { return (await page.evaluate(() => `${location.pathname}${location.hash.slice(0, 5)} ${document.body.innerText}`)).replace(/\s+/g, ' ').slice(0, 160); } catch { return 'page gone'; } };
const shot = async (n) => { try { fs.writeFileSync(`shots/api${API}-${n}.png`, await device.screenshot()); } catch {} };
let told = false;
// When the page disappears, Android's log says why.
const why = async () => { if (told) return; told = true; const log = await sh('logcat -d -t 3000'); const lines = log.split('\n').filter((l) => /FATAL|AndroidRuntime|Fatal signal|chromium.*(crash|ERROR)|DEBUG   :|has died|Renderer|render process|cheapgeist/i.test(l)).map((l) => l.slice(33, 260)); console.log(`::warning title=Log::${lines.slice(-45).join('%0A')}`); };
const step = async (name, f) => { try { await f(); results.push(`ok ${name}`); console.log('ok  ', name); } catch (e) { results.push(`FAIL ${name}: ${String(e.message || e).split('\n').slice(0, 3).join(' ').slice(0, 220)} [screen: ${await see()}]`); if ((await see()) === 'page gone') await why(); console.log('FAIL', name, e); } await shot(name.replace(/\W+/g, '-')); };
const send = async (text) => { await page.getByLabel('Message').fill(text); await page.getByRole('button', { name: 'Send', exact: true }).click(); };
const fresh = async () => { await page.evaluate(() => window.cheapgeistBack && document.querySelector('.panel') && window.cheapgeistBack()); await page.getByRole('button', { name: 'New chat' }).first().click(); await page.getByText('Ask me anything').first().waitFor({ state: 'attached' }).catch(() => {}); };

await sh('logcat -c');
await step('installs and opens on the linking screen', async () => { await launch(); await attach(); await page.getByText('Link your computer').waitFor(); });
await step('a pairing link asks before linking', async () => { await sh(`am start -W -n ${PKG}/.MainActivity -a android.intent.action.VIEW -d 'cheapgeist://pair?u=http://10.0.2.2:${port}&k=${key}'`); await sleep(2500); await shot('dialog'); assert.match(await tapId('android:id/button1'), /Link to this computer\?/); await attach(); });
const version = async () => { console.log('::notice title=WebView::' + await page.evaluate(() => navigator.userAgent)); };
await step('shows the computer’s app', async () => { await page.getByLabel('Message').waitFor(); await version(); });
await step('a message gets an answer', async () => { await send('hello from the phone'); await page.getByText('Rainbows happen').waitFor(); });
await step('a made file saves to Downloads', async () => { await fresh(); await send('make me a spreadsheet'); await page.getByText('Your sheet is ready').waitFor(); await page.getByRole('button', { name: 'Save', exact: true }).click(); let got = ''; for (let i = 0; i < 30 && !got.includes('Apple,2'); i++) { await sleep(1000); got = await sh('cat /sdcard/Download/fruit*.csv'); } assert.match(got, /Apple,2/, `Downloads holds: ${await sh('ls /sdcard/Download')}`); });
await step('a question from a background task can be answered', async () => { const t = await call('addTask', { title: 'quiz me' }); await call('startTask', t.id); await sleep(3000); await page.getByRole('button', { name: 'Show the side list' }).click(); await page.getByRole('button', { name: /^Tasks/ }).click(); await page.getByRole('button', { name: 'Open its chat' }).first().click(); await page.getByRole('button', { name: 'Sage', exact: true }).click(); await page.getByText('You picked it').waitFor(); });
await step('a creation runs, boxed in', async () => { await fresh(); await send('leaf game please'); await page.getByText('Your leaf counter is ready').waitFor(); await page.locator('.panel iframe').waitFor(); await sleep(4000); });
await step('back button closes what is open', async () => { const keys = /mInputShown=true/.test(await sh('dumpsys input_method')); await sh('input keyevent KEYCODE_BACK'); if (keys) { await sleep(1200); await sh('input keyevent KEYCODE_BACK'); } console.log(`::notice title=Back::keyboard was ${keys ? 'open, so the first press closed it' : 'closed'}`); await page.locator('.panel').waitFor({ state: 'detached' }); });
await step('a finished answer becomes a notification', async () => { await sh(`cmd jobscheduler run -f ${PKG} 7`); await sleep(5000); await fresh(); await send('one more thing'); await page.getByText('Rainbows happen').waitFor(); await sleep(1500); let out = ''; for (let i = 0; i < 10 && !out.includes(`pkg=${PKG}`); i++) { await sh(`cmd jobscheduler run -f ${PKG} 7`); await sleep(4000); out = await sh('dumpsys notification --noredact'); } assert.ok(out.includes(`pkg=${PKG}`), 'no notification posted'); await sh('cmd statusbar expand-notifications'); await sleep(2000); await shot('shade'); await sh('cmd statusbar collapse'); });
await step('reconnects after the app is closed', async () => { await sh(`am force-stop ${PKG}`); await sleep(1000); await launch(); await attach(); await page.getByLabel('Message').waitFor(); });
await step('says so when the computer cannot be reached, then recovers', async () => { await call('setSettings', { phone: false }); await sh(`am force-stop ${PKG}`); await sleep(1000); await launch(); await attach(); await page.getByText('reach your computer').waitFor(); await shot('lost'); await call('setSettings', { phone: true }); await sleep(1000); await page.getByRole('link', { name: 'Try again' }).or(page.getByRole('button', { name: 'Try again' })).first().click(); await page.getByLabel('Message').waitFor(); });
await step('unlinking on the computer locks the phone out', async () => { await call('phoneForget'); await page.getByText('Link this phone').waitFor(); });
await step('no errors in the app window', async () => assert.deepEqual(errors, []));

console.log(`::${results.some((r) => r.startsWith('FAIL')) ? 'error' : 'notice'} title=Phone API ${API}::${results.join('%0A')}`);
await app.close().catch(() => {}); ai.close(); process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
