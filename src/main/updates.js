// Is there a newer Cheapgeist? Asks GitHub for the newest version number, and nothing else. It never downloads or installs.
import fs from 'node:fs';
export const RELEASES = 'https://github.com/Akshat-Agrawal18/Cheapgeist/releases';
const LATEST = 'https://api.github.com/repos/Akshat-Agrawal18/Cheapgeist/releases/latest';
const DAY = 864e5;
const parts = (v) => /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v ?? ''))?.slice(1).map(Number) ?? null;

export function isNewer(found, current) {
  const a = parts(found), b = parts(current); if (!a || !b) return false;
  const i = a.findIndex((x, k) => x !== b[k]); return i >= 0 && a[i] > b[i];
}
/** The address is built here from a checked version number, never taken from the answer. */
export function releasePage(version) { const p = parts(version); if (!p) throw new Error('Not a version number.'); return `${RELEASES}/tag/v${p.join('.')}`; }
export async function latestRelease(url = LATEST) {
  const r = await fetch(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Cheapgeist' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}.`);
  const p = parts((await r.json()).tag_name); if (!p) throw new Error('GitHub sent no version number.'); return p.join('.');
}

export function createUpdates({ store, current, url, now = Date.now }) {
  const file = store.path('update.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const look = async () => { const version = await latestRelease(url); try { fs.writeFileSync(file, JSON.stringify({ ts: now(), version })); } catch {} return version; };
  const newer = (version) => isNewer(version, current) ? { version } : null;
  const known = () => store.settings().updateCheck ? newer(read().version) : null;
  return {
    known, latest: () => read().version || null,
    /** Once a day, only after setup, and only while the person leaves it switched on. Failing is not worth a message. */
    async auto() { const s = store.settings(), age = now() - read().ts; if (s.onboarded && s.updateCheck && !(age >= 0 && age < DAY)) await look().catch(() => {}); return known(); },
    /** The button: always looks, and says so if it cannot. */
    async check() { let version; try { version = await look(); } catch { throw new Error('Could not check just now. Try again later.'); } return { latest: version, newer: !!newer(version) }; },
  };
}
