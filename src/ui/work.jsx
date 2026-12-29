// What a job in a folder or in the background has done so far: the plan, the files and where it looked.
import { X, Circle, CircleDot, CircleCheck, FileText, Globe, Users } from 'lucide-react';
import { useS, set, path, api } from './state.js'; import { Icon } from './bits.jsx';

export function progress(chat) {
  const changed = new Map(), looked = new Set(), links = new Map(); let helpers = 0;
  for (const m of path(chat)) for (const p of m.parts || []) {
    if (p.t !== 'tool' || p.status !== 'done') continue; const i = p.input || {};
    if (p.name === 'write_file') changed.set(i.path, 'written'); else if (p.name === 'edit_file') changed.set(i.path, 'changed'); else if (p.name === 'delete_file') changed.set(i.path, 'removed'); else if (p.name === 'move_file') { changed.delete(i.from); changed.set(i.to, 'moved'); }
    else if (p.name === 'read_file') looked.add(i.path); else if (p.meta?.made) changed.set(p.meta.made.name, 'made for you'); else if (p.name === 'delegate') helpers += p.meta?.helpers?.length || 0;
    if (p.name === 'read_page') for (const l of p.meta?.links || []) links.set(l.url, l.title);
  }
  return { plan: chat.plan || [], changed: [...changed], looked: [...looked], links: [...links], helpers };
}

export function Work() {
  const chat = useS((s) => s.chat); const w = progress(chat); const done = w.plan.filter((p) => p.status === 'done').length;
  return <aside className="panel" aria-label="Progress"><header><b>Progress</b><Icon icon={X} label="Close" onClick={() => set({ panel: null })} /></header><div className="stage work">
    {w.plan.length > 0 && <><h3>Steps <small>{done} of {w.plan.length}</small></h3><ol className="steplist">{w.plan.map((p, i) => <li key={i} className={p.status}>{p.status === 'done' ? <CircleCheck size={15} /> : p.status === 'doing' ? <CircleDot size={15} /> : <Circle size={15} />}{p.text}</li>)}</ol></>}
    {w.changed.length > 0 && <><h3>Files</h3><ul className="files">{w.changed.map(([f, how]) => <li key={f}><FileText size={16} /><span>{f}</span><small>{how}</small></li>)}</ul></>}
    {w.looked.length > 0 && <><h3>Read</h3><ul className="files">{w.looked.slice(-30).map((f) => <li key={f}><FileText size={16} /><span>{f}</span></li>)}</ul></>}
    {w.links.length > 0 && <><h3>Web pages</h3><ul className="files">{w.links.slice(-30).map(([u, t]) => <li key={u}><Globe size={16} /><button type="button" onClick={() => api.openLink(u)}>{t || u}</button></li>)}</ul></>}
    {w.helpers > 0 && <p className="note"><Users size={15} /> {w.helpers} helper{w.helpers === 1 ? '' : 's'} sent out</p>}
    {!w.plan.length && !w.changed.length && !w.looked.length && !w.links.length && !w.helpers && <p className="note">Nothing yet. Steps and files show up here as the work goes on.</p>}
  </div></aside>;
}
