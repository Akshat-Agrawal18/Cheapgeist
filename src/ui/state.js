import { useRef, useSyncExternalStore } from 'react';
export const api = new Proxy({}, { get: (_, m) => (...a) => window.cheapgeist.call(m, ...a) });
let S = { ready: false, route: { name: 'home' }, chat: null, chats: [], projects: [], tasks: [], providers: [], settings: {}, running: [], toast: null, panel: null, notice: '', rail: innerWidth > 820, draft: {} };
const subs = new Set();
export const get = () => S;
matchMedia('(max-width: 820px)').addEventListener('change', (e) => set({ rail: !e.matches }));
export const set = (v) => { S = { ...S, ...(typeof v === 'function' ? v(S) : v) }; subs.forEach((f) => f()); };
export const useS = (sel) => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => sel(S));
/** Like useS for several values at once: renders again only when one of them changes. */
export const useShallow = (sel) => { const last = useRef(); return useS((s) => { const v = sel(s), p = last.current; return p && Object.keys(v).every((k) => Object.is(v[k], p[k])) ? p : (last.current = v); }); };
let tt; export const toast = (text) => { clearTimeout(tt); set({ toast: text }); tt = setTimeout(() => set({ toast: null }), 3500); };
export const guard = (p) => Promise.resolve(p).catch((e) => { toast(e.message); return undefined; });

export const phone = window.cheapgeist.platform === 'phone';
export async function boot() { const b = await api.boot(); set({ ...b, ready: true }); theme(b.dark); looks(b.settings); }
/** A phone that was asleep may have missed things, so read them again. */
async function resync() { const b = await guard(api.boot()); if (!b) return; set(b); const id = S.chat?.id; if (id) { const c = await guard(api.chat(id)); if (c && S.chat?.id === id) set({ chat: c }); } }
export const theme = (dark) => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; set({ dark }); };
export const looks = (s) => { const d = document.documentElement.dataset; d.size = s.textSize; d.font = s.font; };
export async function saveSettings(v) { const s = await api.setSettings(v); set({ settings: s }); looks(s); return s; }
export const refresh = async () => set({ chats: await api.chats() });

export async function go(name, id, extra = {}) {
  if (innerWidth <= 820) set({ rail: false });
  if (name === 'chat') { const chat = await guard(api.chat(id)); if (!chat) return go('home'); set({ route: { name, id }, chat, panel: null, notice: '', ...extra }); }
  else set({ route: { name, id, ...extra }, chat: null, panel: null });
}
export const connected = (s = S) => s.providers.filter((p) => p.connected);
export const modelOf = (s, provider, model) => s.providers.find((p) => p.id === provider)?.models.find((m) => m.id === model);

/** The visible path from the first message to the current leaf. */
export function path(chat) { const out = []; let m = chat.messages[chat.leaf]; while (m) { out.push(m); m = chat.messages[m.parent]; } return out.reverse(); }
export const siblings = (chat, m) => Object.values(chat.messages).filter((x) => x.parent === m.parent && x.role === m.role).sort((a, b) => a.ts - b.ts);

const patchMsg = (id, f) => set((s) => { const m = s.chat?.messages[id]; if (!m) return {}; return { chat: { ...s.chat, messages: { ...s.chat.messages, [id]: f(m) } } }; });
window.cheapgeist.on((chatId, e) => {
  if (!chatId) {
    if (e.type === 'open') { refresh(); go('chat', e.chat); } else if (e.type === 'theme') theme(e.dark); else if (e.type === 'chats') refresh(); else if (e.type === 'tasks') set({ tasks: e.tasks }); else if (e.type === 'resync') resync(); else if (e.type === 'update') set({ update: e.update }); dispatchEvent(new CustomEvent('cheapgeist', { detail: e })); return;
  }
  if (e.type === 'start') set((s) => ({ running: [...new Set([...s.running, chatId])] }));
  if (e.type === 'end' || e.type === 'failed') { set((s) => ({ running: s.running.filter((x) => x !== chatId) })); refresh(); }
  if (e.type === 'failed') toast(e.text);
  if (e.type === 'title') set((s) => ({ chats: s.chats.map((c) => c.id === chatId ? { ...c, title: e.title } : c) }));
  if (S.chat?.id !== chatId) return;
  if (e.type === 'add') { set((s) => ({ chat: { ...s.chat, leaf: e.message.id, messages: { ...s.chat.messages, [e.message.id]: e.message } } })); return; }
  if (e.type === 'start') set((s) => ({ chat: { ...s.chat, leaf: e.message.id, messages: { ...s.chat.messages, [e.message.id]: e.message } } }));
  else if (e.type === 'delta') patchMsg(e.id, (m) => { const parts = [...m.parts]; for (const d of e.d) { const l = parts.at(-1); if (l?.t === d.t && l.s === d.s) parts[parts.length - 1] = { ...l, text: l.text + d.text }; else parts.push({ ...d }); } return { ...m, parts }; });
  else if (e.type === 'part') patchMsg(S.chat.leaf, (m) => { const i = m.parts.findIndex((p) => p.id === e.part.id); const parts = [...m.parts]; if (i < 0) parts.push(e.part); else parts[i] = e.part; return { ...m, parts }; });
  else if (e.type === 'artifact') set((s) => ({ chat: { ...s.chat, artifacts: { ...s.chat.artifacts, [e.id]: e.artifact } }, panel: { id: e.id } }));
  else if (e.type === 'plan') set((s) => ({ chat: { ...s.chat, plan: e.plan } }));
  else if (e.type === 'title') set((s) => ({ chat: { ...s.chat, title: e.title } }));
  else if (e.type === 'notice') set({ notice: e.text });
  else if (e.type === 'end') { patchMsg(e.message.id, () => e.message); set({ notice: '' }); api.chat(chatId).then((c) => { if (S.chat?.id === chatId && !c.running) set({ chat: c }); }).catch(() => {}); }
});
export const money = (n) => n == null ? null : n === 0 ? 'Free' : n < 0.01 ? 'under 1¢' : n < 1 ? `${Math.round(n * 100)}¢` : `$${n.toFixed(2)}`;
export const ago = (t) => { const d = (Date.now() - t) / 864e5; return d < 1 && new Date(t).getDate() === new Date().getDate() ? 'Today' : d < 2 ? 'Yesterday' : d < 7 ? 'This week' : d < 31 ? 'This month' : 'Earlier'; };
