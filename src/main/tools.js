// Tools a model can use. Each returns text (or {text, images, meta}). `ask` decides whether the person is asked first.
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { gitInternal } from './safety.js'; import { uid, thread, plain } from './store.js'; import { makeFile } from './documents.js'; import { MIME, ext } from './extract.js';
const rel_ = (from, f) => path.relative(from, f).replaceAll('\\', '/'); // one way of writing paths, on Windows too
const S = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });
const clip = (s, n = 40000) => s.length > n ? `${s.slice(0, n)}\n…(cut: ${s.length - n} more characters)` : s;

// What Cheapgeist's own tools do never brings words in from outside, so it never makes memory changes ask.
const OWN = new Set(['create_artifact', 'update_artifact', 'create_file', 'run_javascript', 'remember', 'forget', 'update_plan', 'write_file', 'edit_file', 'move_file', 'delete_file', 'list_tasks', 'add_task', 'update_task', 'start_task', 'ask_user']);
/** Whether a chat has taken in words the person did not write: pages, files, app data. */
export const outside = (chat, project) => !!chat.tainted || !!project?.files.length || thread(chat).some((m) => m.role === 'user' ? m.files?.length : m.parts?.some((p) => p.t === 'tool' && p.status !== 'denied' && !OWN.has(p.name)));

/** Resolve a path and make sure it stays inside the chosen folder, even through links. */
export function inside(root, rel = '.') {
  const real = fs.realpathSync(root); const full = path.resolve(real, rel);
  let probe = full; const tail = [];
  while (!fs.existsSync(probe)) { try { fs.lstatSync(probe); throw new Error('That path is a broken link.'); } catch (e) { if (e.code !== 'ENOENT') throw e; } tail.unshift(path.basename(probe)); const up = path.dirname(probe); if (up === probe) break; probe = up; }
  const out = path.join(fs.realpathSync(probe), ...tail); const r = path.relative(real, out);
  if (r === '..' || r.startsWith(`..${path.sep}`) || path.isAbsolute(r)) throw new Error('That is outside the folder you chose.');
  return out;
}
const SKIP = new Set(['node_modules', '.git', 'dist', '__pycache__', '.venv', 'venv', '.next', 'target']);
function* walk(dir, depth = 12) { let es; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of es) { if (SKIP.has(e.name) || e.isSymbolicLink()) continue; const f = path.join(dir, e.name); if (e.isDirectory()) { if (depth) yield* walk(f, depth - 1); } else yield f; } }

/** A small line diff for showing changes. */
export function lineDiff(a, b) {
  const x = a.split('\n'), y = b.split('\n'); let s = 0; while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let e = 0; while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const m = x.slice(s, x.length - e), n = y.slice(s, y.length - e); const out = x.slice(Math.max(0, s - 2), s).map((l) => ['=', l]);
  if (m.length * n.length > 1e6) out.push(...m.map((l) => ['-', l]), ...n.map((l) => ['+', l]));
  else { const L = Array.from({ length: m.length + 1 }, () => new Uint32Array(n.length + 1)); for (let i = m.length - 1; i >= 0; i--) for (let j = n.length - 1; j >= 0; j--) L[i][j] = m[i] === n[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]); let i = 0, j = 0; while (i < m.length || j < n.length) { if (i < m.length && j < n.length && m[i] === n[j]) { out.push(['=', m[i]]); i++; j++; } else if (j >= n.length || (i < m.length && L[i + 1][j] >= L[i][j + 1])) out.push(['-', m[i++]]); else out.push(['+', n[j++]]); } }
  out.push(...x.slice(x.length - e, x.length - e + 2).map((l) => ['=', l])); return out.slice(0, 400);
}

export function builtinTools({ store, web, extract, toPdf, runJs, mcp, hands = [], tasks, startTask }) {
  const T = [...hands];
  const add = (name, group, description, schema, run, o = {}) => T.push({ name, group, description, schema, run, ...o });

  add('create_artifact', 'artifacts', 'Show a finished, reusable piece of work in the side panel: a page or app (html, react), picture (svg), diagram (mermaid), document (markdown) or program (code). Use it for substantial content the person may keep, edit or run, not for short snippets. React: one default-exported component, no props; you may import react, recharts and lucide-react, and use Tailwind classes. HTML: one self-contained file. Artifacts cannot reach the network or browser storage.',
    S({ title: str('Short title'), type: { type: 'string', enum: ['html', 'react', 'svg', 'mermaid', 'markdown', 'code'] }, content: str('The full content'), language: str('For code: the language') }, ['title', 'type', 'content']),
    (a, c) => { const id = uid(); c.chat.artifacts[id] = { id, title: a.title, type: a.type, language: a.language, versions: [{ content: a.content, ts: Date.now() }] }; c.emit({ type: 'artifact', id }); return { text: `Shown in the side panel. Artifact id: ${id}`, meta: { artifact: id, version: 0 } }; });
  add('update_artifact', 'artifacts', 'Change an artifact. Give `edits` for small changes (each old_text must appear exactly once) or `content` to replace everything.',
    S({ id: str('Artifact id'), title: str('New title'), content: str('Full new content'), edits: { type: 'array', items: S({ old_text: str('Exact text to replace'), new_text: str('Replacement') }) } }, ['id']),
    (a, c) => { const x = c.chat.artifacts[a.id]; if (!x) throw new Error('No artifact with that id.'); let t = a.content ?? x.versions.at(-1).content; if (a.content == null) { if (!a.edits?.length) throw new Error('Give content or edits.'); for (const e of a.edits) { const n = t.split(e.old_text).length - 1; if (n !== 1) throw new Error(`old_text was found ${n} times; it must appear exactly once: ${e.old_text.slice(0, 80)}`); t = t.replace(e.old_text, () => e.new_text); } } x.versions.push({ content: t, ts: Date.now() }); if (a.title) x.title = a.title; c.emit({ type: 'artifact', id: a.id }); return { text: 'Updated.', meta: { artifact: a.id, version: x.versions.length - 1 } }; });
  add('create_file', 'always', 'Make a file the person can save: .docx or .pdf (write `content` as Markdown), .xlsx (use `sheets`; first row is the header; numbers as numbers; strings starting with = are formulas), .pptx (use `slides`; first slide with only a title and body is the cover), or any text format such as .csv, .md, .py (use `content`).',
    S({ filename: str('Name with extension'), content: str('Markdown or plain text'), sheets: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, rows: { type: 'array', items: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] } } } }, required: ['name', 'rows'] } }, slides: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } }, body: { type: 'string' }, notes: { type: 'string' } }, required: ['title'] } } }, ['filename']),
    async (a, c) => { const name = path.basename(a.filename).replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '') || 'file.txt'; const buf = await makeFile({ ...a, filename: name }, toPdf); const id = uid(), dir = store.path('made', c.chat.id); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${id}-${name}`), buf); return { text: `Created ${name} (${buf.length} bytes). The person sees a card to open or save it.`, meta: { made: { id, name, size: buf.length } } }; });
  add('run_javascript', 'always', 'Run JavaScript privately on this computer to calculate or analyse. No network, no disk. Attached files are in `files` as {name: text}. Use console.log or return a value. Top-level await works. Stops after 20 seconds.',
    S({ code: str('JavaScript') }), async (a, c) => { const files = {}; for (const m of thread(c.chat)) for (const f of m.files || []) files[f.name] = store.fileText(f); if (c.project) for (const f of c.project.files) files[f.name] ??= store.fileText(f); return clip(await runJs(a.code, files), 20000); });

  add('web_search', 'web', 'Search the web for current facts. Returns titles, addresses and short summaries. Open the best ones with read_page before relying on them, and cite sources as Markdown links.', S({ query: str('A short search') }),
    async (a, c) => { const r = await web.search(a.query, c.signal); return { text: r.length ? r.map((x, i) => `${i + 1}. ${x.title}\n${x.url}\n${x.text}`).join('\n\n') : 'No results.', meta: { links: r.slice(0, 8).map(({ title, url }) => ({ title, url })), urls: r.map((x) => x.url) } }; });
  add('read_page', 'web', 'Read a web page or online PDF as text.', S({ url: str('Full https address') }),
    async (a, c) => { const r = await web.read(a.url, c.signal); return { text: clip(`${r.title}\n${r.url}\n\n${r.text}`), meta: { links: [{ title: r.title || r.url, url: r.url }] } }; },
    // An address the model made up could carry private words out, so unknown addresses are shown to the person first.
    { ask: (a, c) => { // The whole address has to match, including what follows #. A known address may also open without its # part.
      const same = (u) => { try { return new URL(u).href.replace(/\/(?=#|$)/, ''); } catch { return u; } }; const known = new Set((c.seenText().match(/https?:\/\/[^\s<>"'`]+/g) || []).flatMap((u) => [u, u.replace(/[)\].,;:!?*_|]+$/, '')]).flatMap((u) => [u, u.replace(/#.*/, '')]).map(same)); return known.has(same(a.url)) ? null : { title: 'Open this web page?', detail: a.url, key: `page:${host(a.url)}` }; } });

  // A page, file or app can carry words meant to plant a lasting instruction. Once a chat has taken any in, the person confirms memory changes.
  const NOTE = 'This chat has read pages, files or app data, so check that this is what you want.';

  add('remember', 'memory', 'Save one lasting fact about the person (a preference, their work, a goal) for future chats. Do not save secrets, passing details, or things they did not say.', S({ fact: str('One short sentence') }),
    (a) => { store.setMemory([...store.memory(), { id: uid(), text: a.fact.slice(0, 400), ts: Date.now() }]); return { text: 'Saved.', meta: { memory: a.fact } }; },
    { ask: (a, c) => outside(c.chat, c.project) ? { title: 'Remember this about you?', detail: String(a.fact).slice(0, 400), note: NOTE } : null });
  add('forget', 'memory', 'Remove a saved memory by id.', S({ id: str('Memory id') }), (a) => { store.setMemory(store.memory().filter((m) => m.id !== a.id)); return 'Removed.'; },
    { ask: (a, c) => outside(c.chat, c.project) ? { title: 'Forget this memory?', detail: store.memory().find((m) => m.id === a.id)?.text || a.id, note: NOTE } : null });
  add('search_past_chats', 'past', 'Search the person’s earlier chats on this computer by keywords.', S({ query: str('A few keywords') }),
    (a, c) => store.search(a.query).filter((r) => r.id !== c.chat.id).slice(0, 6).map((r) => { const ch = store.chat(r.id); const w = a.query.toLowerCase().split(/\s+/)[0]; return `## ${r.title} (${new Date(r.updated).toDateString()})\n${thread(ch).filter((m) => plain(m).toLowerCase().includes(w)).slice(0, 4).map((m) => `${m.role}: ${clip(plain(m), 700)}`).join('\n')}`; }).join('\n\n') || 'Nothing found.');
  add('read_skill', 'skills', 'Open the full instructions of a skill before doing the kind of work it covers.', S({ id: str('Skill id'), file: str('Optional extra file inside the skill') }, ['id']),
    (a) => { const k = store.skills().find((x) => x.id === a.id && !x.off); if (!k) throw new Error('No such skill.'); const root = store.path('skills', k.id); if (a.file) return clip(fs.readFileSync(inside(root, a.file), 'utf8')); const extra = [...walk(root)].map((f) => rel_(root, f)).filter((f) => f !== 'SKILL.md' && f !== '.off'); return k.body + (extra.length ? `\n\nExtra files: ${extra.join(', ')}` : ''); });
  add('read_project_file', 'project', 'Read part of a project file that was too long to include in full. Optionally search it.', S({ name: str('File name'), search: str('Only return passages around these words'), from: { type: 'integer', description: 'Start character' } }, ['name']),
    (a, c) => { const f = c.project.files.find((x) => x.name === a.name); if (!f) throw new Error('No project file with that name.'); const t = store.fileText(f); if (!a.search) return clip(t.slice(a.from || 0)); const out = [], low = t.toLowerCase(), q = a.search.toLowerCase(); let i = -1; while ((i = low.indexOf(q, i + 1)) >= 0 && out.length < 12) { out.push(`[at ${i}] ${t.slice(Math.max(0, i - 400), i + 600)}`); i += 600; } return out.join('\n---\n') || 'Not found.'; });

  /* Folder work */
  const F = (c, p) => inside(c.chat.folder, p), change = (c) => c.chat.permission === 'edits' || c.chat.permission === 'all' ? null : {};
  add('update_plan', 'work', 'Show and keep up to date a short checklist of your steps. Use it for any job with three or more steps.', S({ steps: { type: 'array', items: S({ text: { type: 'string' }, status: { type: 'string', enum: ['todo', 'doing', 'done'] } }) } }), (a, c) => { c.chat.plan = a.steps; c.emit({ type: 'plan', plan: a.steps }); return 'Shown.'; });
  add('list_folder', 'work', 'List files in the chosen folder.', S({ path: str('Relative path, "." for the top'), deep: { type: 'boolean', description: 'Include subfolders' } }, ['path']), (a, c) => { const d = F(c, a.path); if (a.deep) { const o = []; for (const f of walk(d)) { o.push(rel_(fs.realpathSync(c.chat.folder), f)); if (o.length > 1000) { o.push('…'); break; } } return o.join('\n') || '(empty)'; } return fs.readdirSync(d, { withFileTypes: true }).map((e) => e.isDirectory() ? `${e.name}/` : `${e.name}  ${(() => { try { return fs.statSync(path.join(d, e.name)).size; } catch { return '?'; } })()} bytes`).join('\n') || '(empty)'; });
  add('read_file', 'work', 'Read a file in the folder: text, PDF, Word, Excel, PowerPoint or picture.', S({ path: str('Relative path'), from_line: { type: 'integer' }, lines: { type: 'integer' } }, ['path']),
    async (a, c) => { const f = F(c, a.path), st = fs.statSync(f); if (st.size > 50e6) throw new Error('This file is over 50 MB.'); const buf = fs.readFileSync(f); const m = MIME[ext(f)]; if (m?.startsWith('image/') && ext(f) !== 'svg') { if (buf.length > 5e6) throw new Error('This picture is over 5 MB.'); return { text: `Picture ${a.path}`, images: [{ mime: m, data: buf.toString('base64') }] }; } const { text } = await extract(f, buf); c.read.add(f); const ls = text.split('\n'), s = Math.max(1, a.from_line || 1); return clip(ls.slice(s - 1, s - 1 + (a.lines || 2000)).join('\n'), 60000) || '(empty file)'; });
  add('search_files', 'work', 'Find text inside files, or files by name, in the folder.', S({ text: str('Text to look for'), in_names: { type: 'boolean', description: 'Match file names instead of contents' } }, ['text']),
    (a, c) => { const out = [], q = a.text.toLowerCase(); for (const f of walk(F(c, '.'))) { const rel = rel_(fs.realpathSync(c.chat.folder), f); if (a.in_names) { if (rel.toLowerCase().includes(q)) out.push(rel); } else { let b; try { if (fs.statSync(f).size > 2e6) continue; b = fs.readFileSync(f); } catch { continue; } if (b.subarray(0, 1000).includes(0)) continue; b.toString('utf8').split('\n').forEach((l, i) => { if (out.length < 200 && l.toLowerCase().includes(q)) out.push(`${rel}:${i + 1}: ${l.trim().slice(0, 200)}`); }); } if (out.length >= 200) break; } return out.join('\n') || 'Nothing found.'; });
  const writeAsk = (after) => (a, c) => { const f = F(c, a.path), git = gitInternal(f); if (!git && !change(c)) return null; const old = fs.existsSync(f) && !/\.(docx|xlsx|pptx|pdf)$/i.test(f) ? fs.readFileSync(f, 'utf8') : ''; const now = after(a, old); return { title: fs.existsSync(f) ? 'Change this file?' : 'Create this file?', detail: a.path, diff: now == null ? null : lineDiff(old, now), ...(git ? { note: 'This is part of git’s own settings, which can run programs on this computer.' } : { key: 'edits' }) }; };
  const save = (c, f, buf) => { c.backup(f); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); };
  add('write_file', 'work', 'Create or replace a file in the folder. Text formats use `content`; .docx and .pdf take Markdown in `content`; .xlsx takes `sheets`; .pptx takes `slides` (same shapes as create_file).',
    S({ path: str('Relative path'), content: str('Full content'), sheets: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } } } } }, slides: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } }, body: { type: 'string' } } } } }, ['path']),
    async (a, c) => { const f = F(c, a.path); const old = fs.existsSync(f) ? fs.readFileSync(f) : null; const buf = await makeFile({ ...a, filename: path.basename(f) }, toPdf); save(c, f, buf); const text = !/\.(docx|xlsx|pptx|pdf)$/i.test(f); return { text: 'Saved.', meta: { path: a.path, diff: text ? lineDiff(old?.toString('utf8') || '', buf.toString('utf8')) : null } }; }, { ask: writeAsk((a) => a.content ?? null) });
  const edit = (a, old) => { const n = old.split(a.old_text).length - 1; if (!a.old_text || (n !== 1 && !a.all)) throw new Error(`old_text was found ${n} times; it must appear exactly once (or set all).`); if (!n) throw new Error('old_text was not found.'); return old.split(a.old_text).join(a.new_text); };
  add('edit_file', 'work', 'Replace exact text in a file. old_text must appear exactly once unless `all` is true.', S({ path: str('Relative path'), old_text: str('Exact current text'), new_text: str('New text'), all: { type: 'boolean' } }, ['path', 'old_text', 'new_text']),
    (a, c) => { const f = F(c, a.path), old = fs.readFileSync(f, 'utf8'), now = edit(a, old); save(c, f, now); return { text: 'Changed.', meta: { path: a.path, diff: lineDiff(old, now) } }; }, { ask: writeAsk(edit) });
  add('move_file', 'work', 'Rename or move a file or folder inside the chosen folder.', S({ from: str('Current path'), to: str('New path') }), (a, c) => { const f = F(c, a.from), t = F(c, a.to); if (fs.existsSync(t)) throw new Error('Something is already there.'); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.renameSync(f, t); return 'Moved.'; }, { ask: (a, c) => { const git = gitInternal(F(c, a.from)) || gitInternal(F(c, a.to)); return git || change(c) ? { title: 'Move this?', detail: `${a.from}  →  ${a.to}`, ...(git ? {} : { key: 'edits' }) } : null; } });
  add('delete_file', 'work', 'Move a file or folder to the recycle bin.', S({ path: str('Relative path') }), async (a, c) => { const f = F(c, a.path); if (f === fs.realpathSync(c.chat.folder)) throw new Error('The whole folder cannot be deleted.'); await c.trash(f); return 'Moved to the recycle bin.'; }, { ask: (a) => ({ title: 'Move this to the recycle bin?', detail: a.path }) });
  add('run_command', 'work', `Run a command in the folder with ${process.platform === 'win32' ? 'PowerShell' : 'bash'}. Commands must finish by themselves. Stops after 5 minutes.`, S({ command: str('The command'), why: str('In plain words, what it does') }),
    (a, c) => new Promise((res, rej) => {
      const win = process.platform === 'win32'; const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/(_KEY|_TOKEN|SECRET|PASSWORD)$/i.test(k)));
      const ps = win ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${a.command}`], { cwd: c.chat.folder, env, windowsHide: true }) : spawn('bash', ['-c', a.command], { cwd: c.chat.folder, env, detached: true });
      let out = ''; const on = (d) => { if (out.length < 200000) out += d; c.progress(out.slice(-2000)); }; ps.stdout.on('data', on); ps.stderr.on('data', on); ps.stdin.end();
      const kill = () => { try { win ? spawn('taskkill', ['/pid', String(ps.pid), '/T', '/F'], { windowsHide: true }) : process.kill(-ps.pid, 'SIGKILL'); } catch {} };
      let late = false; const t = setTimeout(() => { late = true; kill(); }, 300000); c.signal.addEventListener('abort', kill, { once: true });
      ps.on('error', (e) => { clearTimeout(t); rej(e); }); ps.on('close', (code) => { clearTimeout(t); c.signal.removeEventListener('abort', kill); const o = out.length > 30000 ? `${out.slice(0, 8000)}\n…\n${out.slice(-22000)}` : out; res({ text: `${o.trim() || '(no output)'}\n[${late ? 'stopped after 5 minutes' : `finished with code ${code}`}]`, meta: { code } }); });
    }), { ask: (a, c) => c.chat.permission === 'all' ? null : { title: 'Run this command?', detail: a.command, note: a.why, code: true, key: `cmd:${a.command}` } });

  /* Questions and helpers */
  add('ask_user', 'ask', 'Ask the person one question and wait for the answer, when guessing would waste work or do the wrong thing. Give two to four short choices if you can.', S({ question: str('The question, in plain words'), options: { type: 'array', items: { type: 'string' }, description: 'Short choices' } }, ['question']),
    async (a, c) => c.question({ title: String(a.question).slice(0, 300), options: (Array.isArray(a.options) ? a.options : []).slice(0, 4).map((o) => String(o).slice(0, 80)) }));
  add('delegate', 'helpers', 'Send out up to four helpers that work at the same time, to read, search and look things up. They cannot change anything, and they see only the instructions you give them, so say everything each one needs. Use it when a job splits into parts that do not depend on each other. Each helper costs like a short chat.', S({ jobs: { type: 'array', items: S({ title: str('Two to five words'), instructions: str('Everything this helper needs to know and what to report') }) } }),
    async (a, c) => { const jobs = (Array.isArray(a.jobs) ? a.jobs : []).slice(0, 4).filter((j) => j?.instructions); if (!jobs.length) throw new Error('Give at least one job.'); const state = jobs.map((j) => `${j.title || 'Helper'}: working`); const show = () => c.progress(state.join('\n'));
      show(); const found = await Promise.all(jobs.map(async (j, i) => { try { const text = await c.helper(String(j.instructions)); state[i] = `${j.title || 'Helper'}: done`; show(); return `## ${j.title || `Helper ${i + 1}`}\n${clip(text, 8000)}`; } catch (e) { if (c.signal.aborted) throw e; state[i] = `${j.title || 'Helper'}: did not work`; show(); return `## ${j.title || `Helper ${i + 1}`}\nThis helper failed: ${e.message}`; } }));
      return { text: found.join('\n\n'), meta: { helpers: jobs.map((j) => j.title || 'Helper') } }; });

  /* The task list */
  if (tasks) {
    const line = (t) => `- [${t.id}] ${t.title} (${t.state}${t.due ? `, due ${t.due}` : ''})${t.note ? `: ${t.note}` : ''}`;
    add('list_tasks', 'tasks', 'List the person’s tasks and where each one stands.', S({}), () => tasks.list().map(line).join('\n') || 'No tasks yet.');
    add('add_task', 'tasks', 'Add something to the person’s task list. It does not start any work.', S({ title: str('Short title'), about: str('What it involves'), due: str('Date as YYYY-MM-DD, only if there is one') }, ['title']),
      (a, c) => line(tasks.add({ ...a, tainted: outside(c.chat, c.project) })));
    add('update_task', 'tasks', 'Change a task: its state (todo, working, ready = ready for the person, stopped, done), a one-line note, its title or due date. Mark it done only when the person says it is.', S({ id: str('Task id'), state: { type: 'string', enum: ['todo', 'working', 'ready', 'stopped', 'done'] }, note: str('One line'), title: str('New title'), due: str('YYYY-MM-DD') }, ['id']),
      (a, c) => line(tasks.set(a.id, { state: a.state, note: a.note, title: a.title, due: a.due, tainted: outside(c.chat, c.project) })));
    if (startTask) add('start_task', 'sidekick', 'Start a task in the background, in its own chat, while you keep talking. Give complete instructions: that chat sees nothing else of this one. Its result is posted back here. Use it for work that takes more than a quick answer. Give `id` to start a task already on the list.', S({ title: str('Short title'), instructions: str('Everything needed to do it'), id: str('Existing task id') }, ['title', 'instructions']),
      (a, c) => { const t = startTask(c.chat, a); return { text: `Started in the background. Task id: ${t.id}`, meta: { task: t.id } }; });
  }

  return (ctx) => {
    const st = store.settings(), g = new Set(['always']); if (st.artifacts) g.add('artifacts'); if (ctx.webOn) g.add('web');
    if (st.memory && !ctx.chat.private) g.add('memory'); if (st.pastChats && !ctx.chat.private) g.add('past'); if (store.skills().some((k) => !k.off)) g.add('skills');
    if (ctx.project?.files.length) g.add('project'); if (ctx.chat.folder) g.add('work'); if (st.browser && !ctx.chat.private) g.add('browser'); if (st.screen) g.add('screen');
    if (ctx.chat.folder || ctx.chat.task) g.add('ask'); if (ctx.chat.folder || ctx.chat.research || ctx.chat.task) g.add('helpers'); if (ctx.chat.sidekick || ctx.chat.task || ctx.chat.quiet) g.add('tasks'); if (ctx.chat.sidekick) g.add('sidekick');
    const own = T.filter((t) => g.has(t.group));
    const ext = mcp.tools().map((t) => ({ ...t, external: true, run: async (a, c) => { const r = await mcp.call(t, a, c.signal); if (r.isError) throw new Error(r.text || 'The connector reported a problem.'); return { text: clip(r.text), images: r.images }; }, ask: () => { const rule = t.connector.rules?.[t.tool]; return rule === 'always' ? null : { title: `Let ${t.connector.name} do this?`, detail: t.tool.replace(/[_-]/g, ' '), args: true, key: `mcp:${t.connector.id}:${t.tool}`, forever: true }; } }));
    if (ext.length <= 40) return [...own, ...ext];
    // Too many to show a model at once (some providers stop at 128), so it looks up the ones it needs.
    const found = new Set(ctx.chat.found || []); const names = [...new Set(ext.map((t) => t.connector.name))].join(', ');
    const find = { name: 'find_app_tools', description: `Find tools from the person's connected apps: ${names}. Call this first whenever a request involves one of them. The matching tools become available right after.`, schema: { type: 'object', properties: { query: { type: 'string', description: 'App name and what you want to do, such as "calendar list events"' } }, required: ['query'] },
      run: (a) => { const w = a.query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 1); const hit = ext.map((t) => { const n = `${t.connector.name} ${t.tool}`.toLowerCase(), d = t.description.toLowerCase(); return [w.reduce((s, x) => s + (n.includes(x) ? 3 : 0) + (d.includes(x) ? 1 : 0), 0), t]; }).filter((x) => x[0]).sort((x, y) => y[0] - x[0]).slice(0, 15).map((x) => x[1]); if (!hit.length) return { text: `Nothing matches. The connected apps are: ${names}.` }; ctx.chat.found = [...new Set([...hit.map((t) => t.name), ...(ctx.chat.found || [])])].slice(0, 45); return { text: `You can now use:\n${hit.map((t) => `${t.name}: ${t.description.slice(0, 160)}`).join('\n')}` }; } };
    return [...own, find, ...ext.filter((t) => found.has(t.name))];
  };
}
const host = (u) => { try { return new URL(u).host; } catch { return u; } };
