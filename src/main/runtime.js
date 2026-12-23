// Runs small Node programs even when Node.js is not installed, by borrowing the copy inside Cheapgeist.
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createHash } from 'node:crypto'; import JSZip from 'jszip';
const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
export const which = (name) => { if (path.isAbsolute(name)) return fs.existsSync(name) ? name : null; for (const d of (process.env.PATH || process.env.Path || '').split(path.delimiter)) if (d) for (const e of exts) { const f = path.join(d, name + e); try { if (fs.statSync(f).isFile()) return f; } catch {} } return null; };
export async function unzip(buf, dir, max = 400e6) { const z = await JSZip.loadAsync(buf); let size = 0; for (const [n, f] of Object.entries(z.files)) { const t = path.resolve(dir, n); if (!t.startsWith(dir + path.sep)) { if (f.dir) continue; throw new Error('This file is not safe to open.'); } if (f.dir) { fs.mkdirSync(t, { recursive: true }); continue; } const b = await f.async('nodebuffer'); size += b.length; if (size > max) throw new Error('This file is too big.'); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, b, { mode: ((f.unixPermissions || 0) & 0o111) ? 0o755 : 0o644 }); } }
export function createRuntime({ root, npmZip, forceOwn }) {
  const own = { command: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
  async function npmCli() { const dir = path.join(root, 'npm'); const cli = path.join(dir, 'bin', 'npm-cli.js'); if (!fs.existsSync(path.join(dir, 'ready'))) { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); await unzip(fs.readFileSync(npmZip), dir); fs.writeFileSync(path.join(dir, 'ready'), ''); } return cli; }
  async function install(spec) {
    const dir = path.join(root, 'packages', createHash('sha256').update(spec).digest('hex').slice(0, 16)); const name = spec.replace(/(?<=.)@[^@/]*$/, ''); const pkg = path.join(dir, 'node_modules', name, 'package.json');
    if (!fs.existsSync(path.join(dir, 'ready'))) { const cli = await npmCli(); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
      await new Promise((ok, no) => { let out = ''; const p = spawn(own.command, [cli, 'install', '--no-audit', '--no-fund', '--ignore-scripts', '--loglevel=error', spec], { cwd: dir, env: { ...process.env, ...own.env, npm_config_cache: path.join(root, 'cache') }, windowsHide: true }); p.stderr.on('data', (d) => { out = (out + d).slice(-2000); }); p.on('error', no); p.on('close', (c) => c === 0 ? ok() : no(new Error(/E404/.test(out) ? `There is no program called “${name}”.` : `Could not get “${name}”. Check your internet and try again.\n${out.trim().slice(0, 300)}`))); }); fs.writeFileSync(path.join(dir, 'ready'), ''); }
    const j = JSON.parse(fs.readFileSync(pkg, 'utf8')); const bin = typeof j.bin === 'string' ? j.bin : j.bin?.[name.split('/').pop()] || Object.values(j.bin || {})[0]; if (!bin) throw new Error(`“${name}” is not something Cheapgeist can start.`); return path.join(path.dirname(pkg), bin);
  }
  /** Turn what a connector asks for into something this computer can really start. */
  async function resolve(command, args) {
    const base = path.basename(command).replace(/\.(exe|cmd)$/i, '');
    if (!['node', 'npx'].includes(base) || (!forceOwn && which(command))) { if (!which(command)) throw Object.assign(new Error('ENOENT'), { missing: base }); return { command, args, env: {} }; }
    if (base === 'node') return { ...own, args }; const rest = [...args]; let spec; while (rest.length) { const a = rest.shift(); if (a === '-y' || a === '--yes' || a === '-q' || a === '--quiet') continue; if (a === '-p' || a === '--package') { spec = rest.shift(); continue; } if (a.startsWith('--package=')) { spec = a.slice(10); continue; } if (a.startsWith('-')) throw new Error(`Cheapgeist does not know the option ${a}.`); spec ??= a; break; }
    if (!spec || !/^(@[\w.-]+\/)?[\w.-]+(@[\w.^~<>=*-]+)?$/.test(spec)) throw new Error('The command does not name a program to run.'); return { ...own, args: [await install(spec), ...rest] };
  }
  return { resolve };
}
