// Counting users, only if the person said yes: once a day, a random number and the kind of computer. Nothing else.
import fs from 'node:fs'; import { randomUUID } from 'node:crypto';
export const COUNT_URL = 'https://vqpaedwnplaidxbchcww.supabase.co/functions/v1/track';

export async function countUser({ store, url = COUNT_URL, now = Date.now, env = process.env, platform = process.platform, send = fetch }) {
  if (store.settings().countMe !== true || env.DO_NOT_TRACK === '1') return false;
  const file = store.path('count.json'); let c = {}; try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const day = new Date(now()).toISOString().slice(0, 10); if (c.day === day) return false;
  const id = c.id || randomUUID(); fs.writeFileSync(file, JSON.stringify({ id, day }));
  const os = platform === 'win32' ? 'windows' : platform === 'darwin' ? 'mac' : 'linux';
  await send(url, { method: 'POST', body: JSON.stringify({ p: 'cheapgeist', k: 'user', id, os }), signal: AbortSignal.timeout(3000) }).catch(() => {});
  return true;
}
