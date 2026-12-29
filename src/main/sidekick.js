// Sidekick: one running conversation that keeps your task list, hands longer jobs to the background and looks in on you.
import { uid, plain } from './store.js';

export const STATES = ['todo', 'working', 'ready', 'stopped', 'done'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const cut = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function createTasks(store, changed = () => {}) {
  const list = () => store.tasks();
  const save = (v) => { store.setTasks(v); changed(); };
  const get = (id) => list().find((t) => t.id === id);
  return {
    list, get,
    add({ title, about, due, tainted }) {
      const name = cut(title, 120); if (!name) throw new Error('Give the task a name.');
      const t = { id: uid(), title: name, about: String(about || '').slice(0, 4000), state: 'todo', note: '', chat: null, created: Date.now(), updated: Date.now(), ...(DATE.test(due || '') ? { due } : {}), ...(tainted ? { tainted: true } : {}) };
      save([...list(), t].slice(-500)); return t;
    },
    set(id, v) {
      const old = get(id); if (!old) throw new Error('No task with that id.'); const t = { ...old };
      if (v.state !== undefined) { if (!STATES.includes(v.state)) throw new Error(`State must be one of: ${STATES.join(', ')}.`); t.state = v.state; }
      if (cut(v.title, 120)) t.title = cut(v.title, 120);
      if (v.about !== undefined) t.about = String(v.about).slice(0, 4000);
      if (v.note !== undefined) t.note = cut(v.note, 300);
      if (v.due !== undefined) { if (DATE.test(v.due)) t.due = v.due; else delete t.due; }
      if (v.chat !== undefined) t.chat = v.chat;
      if (v.tainted) t.tainted = true;
      t.updated = Date.now(); save(list().map((x) => (x.id === id ? t : x))); return t;
    },
    remove(id) { save(list().filter((t) => t.id !== id)); },
  };
}

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const minutes = (hm) => { const [h, m] = String(hm || '0:0').split(':').map(Number); return h * 60 + m; };

/** What the clock should do now: 'brief', 'check' or nothing. Kept pure so it can be tested. */
export function dueNow(k = {}, ran = {}, d = new Date()) {
  const now = d.getHours() * 60 + d.getMinutes();
  if (k.brief && ran.brief !== ymd(d) && now >= minutes(k.briefAt) && now - minutes(k.briefAt) < 12 * 60) return 'brief';
  if (k.checkins && ran.check && now >= minutes(k.from) && now <= minutes(k.to) && +d - ran.check >= Math.max(1, k.every || 3) * 3600e3) return 'check';
  return null;
}

export const BRIEF = (date) => `Morning brief, please. It is ${date}. Look at my task list with list_tasks, and at any calendar, mail or other connected app you are able to read. Then tell me in a few short lines what needs me today, what is waiting, and one or two things you could do for me. If there is nothing, say so in one line.`;
export const CHECK = (told) => `This is a check-in from the clock, not a message from me. Look at my task list and any connected apps you can read. If something needs me now that you have not already told me today, say it in at most three short lines. If not, reply with exactly NOTHING.${told ? `\n\nAlready told me today:\n${told}` : ''}`;
export const isNothing = (text) => /^\W*nothing\W*$/i.test(text.trim());

export function createSidekick({ store, tasks, engine, launch, emit, notify, now = () => new Date() }) {
  const reporting = new Set(), waiting = new Set(), queue = [];
  let checking = false;

  function chat() {
    const id = store.settings().sidekickChat; let c = id ? store.chat(id) : null;
    if (!c) { const s = store.settings(); c = store.newChat({ title: 'Sidekick', renamed: true, sidekick: true, provider: s.provider, model: s.model, web: true }); store.saveChat(c); store.setSettings({ sidekickChat: c.id }); }
    return c;
  }
  const busy = () => { const id = store.settings().sidekickChat; return !!id && engine.running().includes(id); };

  /** Put a short message from Sidekick into its chat without asking a model, or keep it until the current answer ends. */
  function post(text, extra = {}) {
    if (busy()) { queue.push([text, extra]); return null; }
    const c = chat(); const m = { id: uid(), parent: c.leaf, role: 'assistant', ts: Date.now(), kind: 'report', parts: [{ t: 'text', s: 0, text }], ...extra };
    c.messages[m.id] = m; c.leaf = m.id; if (extra.tainted) c.tainted = true; store.saveChat(c); emit(c.id, { type: 'add', message: m }); return m;
  }
  const flush = () => { for (const [text, extra] of queue.splice(0)) post(text, extra); };

  /** Run a task in its own chat, in the background. `parent` is the chat that asked, if a model did. */
  function start(parent, { title, instructions, id } = {}) {
    const running = engine.running().filter((x) => store.chat(x)?.task).length; if (running >= 3) throw new Error('Three tasks are already running. Wait for one to finish.');
    let t = id ? tasks.get(id) : null; if (id && !t) throw new Error('No task with that id.');
    const text = String(instructions || (t ? `${t.title}\n\n${t.about}` : '')).trim(); if (!text) throw new Error('Say what the task should do.');
    if (t?.chat && engine.running().includes(t.chat)) throw new Error('This task is already running.');
    t ||= tasks.add({ title: title || text, about: text });
    const s = store.settings(); const outside = !!(t.tainted || (parent && engine.outside(parent)));
    const c = store.newChat({ title: t.title, renamed: true, task: t.id, web: true, provider: parent?.provider || s.provider, model: parent?.model || s.model, effort: parent?.effort || s.effort, ...(outside ? { tainted: true } : {}), ...(parent ? { seen: engine.links(parent) } : {}) });
    engine.addUser(c, { text, from: 'sidekick' }); tasks.set(t.id, { state: 'working', chat: c.id, note: '', tainted: outside });
    reporting.add(c.id); launch(c); return tasks.get(t.id);
  }

  /** Every event of every chat passes through here, so tasks stay true. */
  function watch(chatId, e) {
    if (e.type !== 'part' && e.type !== 'end') return;
    const c = store.chat(chatId); if (!c) return;
    if (c.sidekick) { if (e.type === 'end') setImmediate(flush); return; }
    const t = c.task ? tasks.get(c.task) : null; if (!t || t.chat !== c.id) return;
    if (e.type === 'part') {
      if (e.part.status === 'ask' && e.part.ask) { waiting.add(e.part.id); tasks.set(t.id, { state: 'ready', note: `Waiting for you: ${e.part.ask.title}` }); }
      else if (waiting.delete(e.part.id) && tasks.get(t.id).state === 'ready') tasks.set(t.id, { state: 'working', note: '' });
      return;
    }
    const m = e.message; const first = plain(m).trim().split('\n').find((l) => l.trim()) || '';
    if (m.error) tasks.set(t.id, { state: 'stopped', note: m.error.title });
    else if (m.stop === 'stopped') tasks.set(t.id, { state: 'stopped', note: 'Stopped before it finished.' });
    else if (tasks.get(t.id).state === 'working') tasks.set(t.id, { state: 'ready', note: first.replace(/[#*_`>]/g, '') });
    if (reporting.delete(c.id)) {
      const body = m.error ? `It could not finish: ${m.error.title}.` : plain(m).trim().slice(0, 1500) || 'It finished without a written answer.';
      post(`**${t.title}**\n\n${body}`, { task: t.id, tainted: engine.outside(c) });
      notify?.('done', t.title, m.error ? m.error.title : first, c.id);
    }
  }

  /** Tasks that were running when the app closed are not running now. */
  function recover() { for (const t of tasks.list()) if (t.state === 'working' && t.chat && !engine.running().includes(t.chat)) tasks.set(t.id, { state: 'stopped', note: 'Cheapgeist closed before it finished.' }); }

  async function brief() {
    const c = chat(); if (busy()) return false;
    const m = engine.addUser(c, { text: BRIEF(now().toDateString()), from: 'clock' }); store.saveChat(c); emit(c.id, { type: 'add', message: m });
    const msg = await engine.run(c, { unattended: true }); if (!msg.error) notify?.('done', 'Your morning brief', plain(msg).slice(0, 140), c.id); return true;
  }

  async function check() {
    if (checking) return false; checking = true;
    const today = ymd(now()); const side = chat();
    const told = Object.values(side.messages).filter((m) => m.kind === 'report' && m.check && ymd(new Date(m.ts)) === today).map(plain).join('\n').slice(-1500);
    const s = store.settings(); const c = store.newChat({ title: 'Check-in', renamed: true, quiet: true, web: false, provider: side.provider || s.provider, model: side.model || s.model, effort: 'low' });
    engine.addUser(c, { text: CHECK(told), from: 'clock' });
    try {
      const msg = await engine.run(c, { unattended: true }); const text = plain(msg).trim();
      if (msg.error || !text || isNothing(text)) return false;
      post(`**Check-in**\n\n${text}`, { check: true, tainted: engine.outside(c) }); notify?.('done', 'Sidekick checked in', text.slice(0, 140), side.id); return true;
    } finally { checking = false; store.deleteChat(c.id); }
  }

  function tick() {
    const s = store.settings(); if (!s.onboarded || !s.provider) return null;
    const k = s.sidekick || {}; const ran = { ...s.sidekickRan }; const d = now();
    if (k.checkins && !ran.check) { store.setSettings({ sidekickRan: { ...ran, check: +d } }); return null; }
    const what = dueNow(k, ran, d); if (!what || (what === 'brief' && busy())) return null;
    store.setSettings({ sidekickRan: { ...ran, check: +d, ...(what === 'brief' ? { brief: ymd(d) } : {}) } });
    (what === 'brief' ? brief() : check()).catch(() => {});
    return what;
  }

  /** A brief or check-in switched on now waits for its next time, so turning it on costs nothing by surprise. */
  function changed(before = {}, k = {}) {
    const ran = { ...store.settings().sidekickRan }; const d = now();
    if (k.checkins && !before?.checkins) ran.check = +d;
    if (k.brief && (!before?.brief || before.briefAt !== k.briefAt) && d.getHours() * 60 + d.getMinutes() >= minutes(k.briefAt)) ran.brief = ymd(d);
    store.setSettings({ sidekickRan: ran });
  }

  return { changed, chat, start, post, watch, recover, brief, check, tick, begin: () => { recover(); setTimeout(tick, 8000); return setInterval(tick, 60000); } };
}
