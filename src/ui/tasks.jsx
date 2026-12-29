import { useState, memo } from 'react'; import { Plus, Play, Check, Trash2, MessageCircle, Ghost, RotateCcw, ChevronDown } from 'lucide-react';
import { api, useS, set, get, go, guard, saveSettings, connected } from './state.js'; import { Btn, Icon, Empty, Toggle, Select, Sure } from './bits.jsx';

const GROUPS = [['ready', 'Ready for you'], ['working', 'Working'], ['stopped', 'Stopped'], ['todo', 'To do'], ['done', 'Done']];
const reload = async () => set({ tasks: await api.tasks() });
const act = async (p) => { await guard(p); reload(); };
export const openSidekick = async () => { const id = await guard(api.sidekick()); if (id) go('chat', id); };

/** One line above Sidekick's box, so the list is never out of sight. */
export const TaskStrip = memo(function TaskStrip() {
  const tasks = useS((s) => s.tasks); const n = (k) => tasks.filter((t) => t.state === k).length;
  const bits = [n('ready') && `${n('ready')} ready for you`, n('working') && `${n('working')} working`, n('todo') && `${n('todo')} to do`].filter(Boolean);
  return <button type="button" className="strip" onClick={() => go('tasks')}>{bits.length ? bits.join(' · ') : 'Your task list is empty'}</button>;
});

function Row({ t }) {
  const open = t.chat && <Icon icon={MessageCircle} label="Open its chat" onClick={() => go('chat', t.chat)} />;
  const run = () => act(api.startTask(t.id));
  return <li className="task">
    <button type="button" className={`tick ${t.state === 'done' ? 'on' : ''}`} aria-label={t.state === 'done' ? `Not done: ${t.title}` : `Done: ${t.title}`} onClick={() => act(api.setTask(t.id, { state: t.state === 'done' ? 'todo' : 'done' }))}>{t.state === 'done' && <Check size={13} />}</button>
    <button type="button" className="what" disabled={!t.chat} onClick={() => go('chat', t.chat)}><b>{t.title}</b><small>{[t.due && `Due ${new Date(`${t.due}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`, t.note].filter(Boolean).join(' · ')}</small></button>
    {t.state === 'todo' && <Btn kind="small" icon={Play} onClick={run}>Start</Btn>}{t.state === 'stopped' && <Btn kind="small" icon={RotateCcw} onClick={run}>Try again</Btn>}
    {open}<Sure kind="small" icon={Trash2} sure="Sure?" onYes={() => act(api.removeTask(t.id))} aria-label={`Remove ${t.title}`} />
  </li>;
}

function Clock() {
  const s = useS((x) => x.settings); const k = s.sidekick || {}; const up = (v) => saveSettings({ sidekick: { ...k, ...v } });
  return <div className="clockbox">
    <Toggle label="Morning brief" hint="What needs you today, waiting in Sidekick when you start" on={k.brief} set={(v) => up({ brief: v })} />
    {k.brief && <label className="inline">At <input type="time" value={k.briefAt} onChange={(e) => up({ briefAt: e.target.value })} /></label>}
    <Toggle label="Check-ins" hint="Looks in during the day and only speaks when something needs you" on={k.checkins} set={(v) => up({ checkins: v })} />
    {k.checkins && <div className="inline">Every <Select value={k.every} onChange={(e) => up({ every: +e.target.value })} aria-label="How often">{[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n === 1 ? 'hour' : `${n} hours`}</option>)}</Select> from <input type="time" value={k.from} aria-label="From" onChange={(e) => up({ from: e.target.value })} /> to <input type="time" value={k.to} aria-label="To" onChange={(e) => up({ to: e.target.value })} /></div>}
    <p className="note">Each brief and check-in is a question to your model, so it costs like one. They only read: nothing is sent or changed. To let them read a connected app, press “Always yes” for it once in a chat.</p>
  </div>;
}

export function Tasks() {
  const tasks = useS((s) => s.tasks); const ready = useS((s) => connected(s).length > 0); const [text, setText] = useState(''); const [done, setDone] = useState(false);
  const add = async (e) => { e.preventDefault(); if (!text.trim()) return; if (await guard(api.addTask({ title: text.trim() }))) setText(''); reload(); };
  return <section className="page"><div className="col wide"><header className="page-top"><div><h1>Tasks</h1><p>What is on your plate. Ask Sidekick to start one, or press Start and it works in the background.</p></div><Btn icon={Ghost} onClick={openSidekick}>Open Sidekick</Btn></header>
    <form className="addline" onSubmit={add}><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add something to do" aria-label="New task" maxLength={200} /><Btn kind="primary" icon={Plus} type="submit" disabled={!text.trim()}>Add</Btn></form>
    {!ready && <p className="note">Connect a model to have tasks worked on.</p>}
    {!tasks.length && <Empty title="Nothing on your plate">Add something above, or just tell Sidekick.</Empty>}
    {GROUPS.map(([k, name]) => { const list = tasks.filter((t) => t.state === k).sort((a, b) => b.updated - a.updated); if (!list.length) return null; const hide = k === 'done' && !done;
      return <div key={k}><h3>{k === 'done' ? <button type="button" className="fold" aria-expanded={done} onClick={() => setDone(!done)}>{name} ({list.length}) <ChevronDown size={14} className={done ? 'flip' : ''} /></button> : name}</h3>{!hide && <ul className="tasks">{list.map((t) => <Row key={t.id} t={t} />)}</ul>}</div>; })}
    <h3>Sidekick keeps in touch</h3><Clock /></div></section>;
}
