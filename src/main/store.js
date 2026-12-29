// Plain JSON files, written atomically, one folder. Nothing here talks to the network.
import fs from 'node:fs'; import path from 'node:path'; import { randomUUID } from 'node:crypto';
export const uid = () => randomUUID().replace(/-/g, '').slice(0, 16);
const SAFE = /^[\w-]{1,64}$/;
export const checkId = (id) => { if (!SAFE.test(id)) throw new Error('Bad id'); return id; };

export const DEFAULTS = {
  onboarded: false, name: '', about: '', theme: 'system', textSize: 'medium', font: 'figtree', enter: 'send',
  provider: null, model: null, effort: 'medium', style: 'normal', styles: [], webSearch: true, memory: true, pastChats: true, artifacts: true,
  showCost: true, priceList: true, updateCheck: true, countMe: null, quickKey: 'CommandOrControl+Alt+Space', tray: true, openAtLogin: false, voice: '', browser: true, screen: false, disabledModels: [],
  sidekickChat: null, sidekick: { brief: false, briefAt: '08:00', checkins: false, every: 3, from: '09:00', to: '21:00' },
  phone: false, phoneWifi: false, phoneAwake: true,
};

export function createStore(root, crypt) {
  const p = (...a) => path.join(root, ...a);
  for (const d of ['chats', 'projects', 'files', 'skills', 'made']) fs.mkdirSync(p(d), { recursive: true });
  const read = (f, dflt) => {
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') { try { fs.copyFileSync(f, `${f}.damaged-${Date.now()}`); } catch {} try { return JSON.parse(fs.readFileSync(`${f}.bak`, 'utf8')); } catch {} } return dflt; }
  };
  const write = (f, v) => { const t = `${f}.tmp`; fs.writeFileSync(t, JSON.stringify(v)); if (/(settings|secrets|index|memory|connectors|providers|schedules|tasks)\.json$/.test(f) && fs.existsSync(f)) try { JSON.parse(fs.readFileSync(f, 'utf8')); fs.copyFileSync(f, `${f}.bak`); } catch {} for (let i = 0; ; i++) { try { fs.renameSync(t, f); return; } catch (e) { if (i > 4) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (i + 1)); } } };

  let settings = { ...DEFAULTS, ...read(p('settings.json'), {}) };
  let index = read(p('index.json'), null) ?? rebuild();
  let secrets = read(p('secrets.json'), {});
  let memory = read(p('memory.json'), []);
  let usage = read(p('usage.json'), {});
  let schedules = read(p('schedules.json'), []);
  let connectors = read(p('connectors.json'), []);
  let providers = read(p('providers.json'), {});
  let tasks = read(p('tasks.json'), []);
  function rebuild() { const out = {}; for (const f of fs.readdirSync(p('chats'))) if (f.endsWith('.json')) { const c = read(p('chats', f)); if (c?.id) out[c.id] = meta(c); } return out; }
  function meta(c) { return { id: c.id, title: c.title, created: c.created, updated: c.updated, starred: !!c.starred, project: c.project || null, mode: c.mode || 'chat', ...(c.sidekick ? { sidekick: true } : {}), ...(c.task ? { task: c.task } : {}), artifacts: Object.values(c.artifacts || {}).map((a) => ({ id: a.id, title: a.title, type: a.type, updated: a.versions.at(-1).ts })) }; }
  const live = new Map(); // open chats, including private ones that never reach the disk

  const s = {
    root, path: p,
    settings: () => settings, setSettings: (v) => { settings = { ...settings, ...v }; write(p('settings.json'), settings); return settings; },
    // keys
    getSecret: (k) => { const v = secrets[k]; if (!v) return ''; try { return crypt.dec(v); } catch { return ''; } },
    setSecret: (k, v) => { if (v) secrets[k] = crypt.enc(v); else delete secrets[k]; write(p('secrets.json'), secrets); },
    // providers: connection details and model lists (never keys)
    providers: () => providers, setProvider: (id, v) => { if (v) providers[id] = { ...providers[id], ...v }; else delete providers[id]; write(p('providers.json'), providers); },
    // chats
    index: () => Object.values(index).sort((a, b) => b.updated - a.updated),
    chat: (id) => { checkId(id); if (live.has(id)) return live.get(id); const c = read(p('chats', `${id}.json`)); if (!c) return null; if (live.size > 30) for (const [k, v] of live) { if (!v.private && !v.busy) { live.delete(k); break; } } live.set(id, c); return c; },
    newChat: (v = {}) => { const c = { id: uid(), title: '', created: Date.now(), updated: Date.now(), messages: {}, leaf: null, artifacts: {}, ...v }; live.set(c.id, c); return c; },
    saveChat: (c, touch = true) => { checkId(c.id); if (touch) c.updated = Date.now(); live.set(c.id, c); if (c.private || c.quiet) return; const { busy, ...rest } = c; write(p('chats', `${c.id}.json`), rest); index[c.id] = meta(c); write(p('index.json'), index); },
    deleteChat: (id) => { const old = s.chat(id); for (const m of Object.values(old?.messages || {})) for (const f of m.files || []) if (f.owner === 'home') s.dropFile(f); live.delete(id); delete index[id]; fs.rmSync(p('chats', `${id}.json`), { force: true }); fs.rmSync(p('files', id), { recursive: true, force: true }); fs.rmSync(p('made', id), { recursive: true, force: true }); write(p('index.json'), index); },
    search: (q) => { const words = q.toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) return []; const out = []; for (const m of s.index()) { const c = s.chat(m.id); if (!c) continue; const texts = [c.title, ...Object.values(c.messages).map(plain)]; const all = texts.join('\n').toLowerCase(); if (!words.every((w) => all.includes(w))) continue; const hit = texts.slice(1).find((t) => t.toLowerCase().includes(words[0])) || ''; const at = Math.max(0, hit.toLowerCase().indexOf(words[0]) - 50); out.push({ ...m, snippet: hit.slice(at, at + 180).replace(/\s+/g, ' ') }); if (out.length >= 40) break; } return out; },
    // projects
    projects: () => fs.readdirSync(p('projects')).filter((f) => f.endsWith('.json')).map((f) => read(p('projects', f))).filter(Boolean).sort((a, b) => b.updated - a.updated),
    project: (id) => read(p('projects', `${checkId(id)}.json`)),
    saveProject: (v) => { const x = { id: uid(), name: 'New project', about: '', instructions: '', files: [], created: Date.now(), ...v, updated: Date.now() }; write(p('projects', `${checkId(x.id)}.json`), x); return x; },
    deleteProject: (id) => { fs.rmSync(p('projects', `${checkId(id)}.json`), { force: true }); fs.rmSync(p('files', id), { recursive: true, force: true }); for (const m of Object.values(index)) if (m.project === id) { const c = s.chat(m.id); if (c) { c.project = null; s.saveChat(c, false); } } },
    // files: {id,name,mime,size,kind,owner}. Bytes in <id>.bin, readable text in <id>.txt
    putFile: (owner, name, mime, buf, text) => { const f = { id: uid(), owner: checkId(owner), name: path.basename(name).slice(0, 180), mime, size: buf.length, kind: mime.startsWith('image/') ? 'image' : mime === 'application/pdf' ? 'pdf' : 'text', chars: text?.length || 0 }; fs.mkdirSync(p('files', owner), { recursive: true }); fs.writeFileSync(p('files', owner, `${f.id}.bin`), buf); if (text) fs.writeFileSync(p('files', owner, `${f.id}.txt`), text); return f; },
    fileBytes: (f) => fs.readFileSync(p('files', checkId(f.owner), `${checkId(f.id)}.bin`)),
    fileText: (f) => { try { return fs.readFileSync(p('files', checkId(f.owner), `${checkId(f.id)}.txt`), 'utf8'); } catch { return ''; } },
    dropFile: (f) => { for (const x of ['bin', 'txt']) fs.rmSync(p('files', checkId(f.owner), `${checkId(f.id)}.${x}`), { force: true }); },
    // memory
    memory: () => memory, setMemory: (v) => { memory = v; write(p('memory.json'), memory); },
    // usage, per day and model
    addUsage: (provider, model, u, cost) => { const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; const k = `${provider}/${model}`; const r = ((usage[day] ??= {})[k] ??= { in: 0, out: 0, n: 0, cost: 0, unpriced: 0 }); r.in += u.in; r.out += u.out; r.n++; if (cost == null) r.unpriced++; else r.cost += cost; write(p('usage.json'), usage); },
    usage: () => usage,
    schedules: () => schedules, setSchedules: (v) => { schedules = v; write(p('schedules.json'), v); },
    connectors: () => connectors, setConnectors: (v) => { connectors = v; write(p('connectors.json'), v); },
    tasks: () => tasks, setTasks: (v) => { tasks = v; write(p('tasks.json'), v); },
    // skills: one folder each with SKILL.md
    skills: () => fs.readdirSync(p('skills'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => { try { const raw = fs.readFileSync(p('skills', d.name, 'SKILL.md'), 'utf8'); return { id: d.name, ...parseSkill(raw), off: fs.existsSync(p('skills', d.name, '.off')) }; } catch { return null; } }).filter(Boolean),
    saveSkill: (id, raw, extra = {}) => { const { name } = parseSkill(raw); id ||= (name || 'skill').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || uid(); checkId(id); const dir = p('skills', id); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'SKILL.md'), raw); for (const [rel, buf] of Object.entries(extra)) { const f = path.resolve(dir, rel); if (!f.startsWith(dir + path.sep)) continue; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); } return id; },
    toggleSkill: (id, off) => { const f = p('skills', checkId(id), '.off'); off ? fs.writeFileSync(f, '') : fs.rmSync(f, { force: true }); },
    deleteSkill: (id) => fs.rmSync(p('skills', checkId(id)), { recursive: true, force: true }),
    wipe: () => { live.clear(); for (const m of Object.keys(index)) s.deleteChat(m); s.setTasks([]); },
  };
  return s;
}
export const plain = (m) => m.role === 'user' ? m.text || '' : (m.parts || []).filter((x) => x.t === 'text').map((x) => x.text).join('\n');
export function parseSkill(raw) { const m = raw.match(/^\ufeff?---\r?\n([\s\S]*?)\r?\n---\r?\n?/); const h = {}; if (m) { let key; for (const l of m[1].split(/\r?\n/)) { const kv = l.match(/^([\w-]+):\s*(.*)$/); if (kv) { key = kv[1]; h[key] = /^[>|][-+]?$/.test(kv[2]) ? '' : kv[2].replace(/^["']|["']$/g, ''); } else if (key && l.trim()) h[key] = `${h[key]} ${l.trim()}`.trim(); } } return { name: h.name || 'Untitled skill', description: h.description || '', body: m ? raw.slice(m[0].length) : raw, raw }; }
/** The visible conversation: from the first message to the current leaf. */
export function thread(c, leaf = c.leaf) { const out = []; let m = c.messages[leaf]; while (m) { out.push(m); m = c.messages[m.parent]; } return out.reverse(); }
