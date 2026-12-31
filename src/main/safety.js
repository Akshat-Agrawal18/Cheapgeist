// Small checks that keep the person safe, kept apart so they can be tested.
import net from 'node:net';

/** Plain http sends a key unencrypted, so it is only for this computer and the home network. */
export function localHost(hostname) {
  const h = String(hostname).replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h === '::1') return true;
  return net.isIPv4(h) && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
}

/** Saved keys, and every copy the store makes of them, never go into a backup. */
export const inBackup = (name) => !/(^|\/)secrets\.json/i.test(name) && !/^(runtime|extensions|plugins)\//.test(name);

/** What a connector will really run, to show before the person agrees: this computer's overrides and the package's own settings included. */
export function runLine(run, platform = process.platform) {
  const o = run.platform_overrides?.[platform] || {}; const r = { ...run, ...o };
  const env = Object.entries({ ...run.env, ...o.env }).map(([k, v]) => `${k}=${v}`);
  const line = [r.command, ...(r.args || [])].join(' ');
  return env.length ? `${line}\n  with ${env.join('\n  with ')}` : line;
}

/** Files under .git can run programs the next time the person uses git. */
export const gitInternal = (p) => String(p).split(/[\\/]/).some((x) => /^(\.git|git~\d+)[. ]*$/i.test(x.split(':')[0])); // Windows opens ".git::$INDEX_ALLOCATION" as ".git"

// Spreadsheet formulas that reach the internet or start programs.
const REACHES = /\b(WEBSERVICE|FILTERXML|HYPERLINK|IMAGE|IMPORT(DATA|XML|HTML|RANGE|FEED)|RTD|DDE|CALL|REGISTER(\.ID)?|EXEC)\s*\(/i;
export function riskyFormula(f) {
  const bare = String(f).replace(/"(?:[^"]|"")*"/g, '""');
  return REACHES.test(bare) || /\||:\/\/|\\\\/.test(bare);
}
/** In CSV and TSV, put an apostrophe before such a formula so a spreadsheet shows it as text. */
export const tameCsv = (text) => String(text).replace(/(^|[,;\t\r\n])("?)([ ]*[=+\-@](?:"(?:""|[^"])*"|[^,;\t\r\n"])*)/g, (m, sep, q, cell) => riskyFormula(q ? cell.replace(/""/g, '"') : cell) ? `${sep}${q}'${cell}` : m);
