// Repeating tasks. They run while Cheapgeist is open (it can stay in the tray), and catch up once if it was closed.
export function nextRun(s, from = Date.now()) {
  const d = new Date(from); const [h, m] = (s.time || '09:00').split(':').map(Number);
  if (s.every === 'hour') { d.setMinutes(m, 0, 0); if (d <= from) d.setHours(d.getHours() + 1); return +d; }
  d.setHours(h, m, 0, 0);
  for (let i = 0; i < 9; i++) { const day = d.getDay(); if (d > from && (s.every === 'day' || (s.every === 'weekday' && day > 0 && day < 6) || (s.every === 'week' && day === (s.day ?? 1)))) return +d; d.setDate(d.getDate() + 1); d.setHours(h, m, 0, 0); }
  return +d;
}
export function createScheduler(store, start) {
  const tick = () => { const now = Date.now(); let dirty = false; const list = store.schedules().map((s) => { if (s.off) return s; if (!s.next) { dirty = true; return { ...s, next: nextRun(s, now) }; } if (s.next > now) return s; dirty = true; const late = now - s.next; const n = { ...s, next: nextRun(s, now) }; if (late < 24 * 3600e3) { n.last = now; try { n.chat = start(s); } catch (e) { n.problem = e.message; } } return n; }); if (dirty) store.setSchedules(list); };
  return { tick, begin: () => { setTimeout(tick, 4000); return setInterval(tick, 20000); } };
}
