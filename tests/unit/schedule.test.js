process.env.TZ = 'America/New_York';
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { nextRun, createScheduler } from '../../src/main/schedule.js';

const at = (s) => +new Date(s); // local time
const is = (got, want) => assert.equal(new Date(got).toString(), new Date(at(want)).toString());

test('hour: next time the minute comes round', () => {
  is(nextRun({ every: 'hour', time: '09:15' }, at('2026-12-23T10:00:00')), '2026-12-23T10:15:00');
  is(nextRun({ every: 'hour', time: '09:15' }, at('2026-12-23T10:15:00')), '2026-12-23T11:15:00');
  is(nextRun({ every: 'hour', time: '09:15' }, at('2026-12-31T23:30:00')), '2027-01-01T00:15:00');
});
test('day: later today, else tomorrow; default 09:00', () => {
  is(nextRun({ every: 'day', time: '18:30' }, at('2026-12-23T10:00:00')), '2026-12-23T18:30:00');
  is(nextRun({ every: 'day', time: '08:00' }, at('2026-12-23T10:00:00')), '2026-12-24T08:00:00');
  is(nextRun({ every: 'day', time: '10:00' }, at('2026-12-23T10:00:00')), '2026-12-24T10:00:00');
  is(nextRun({ every: 'day' }, at('2026-12-23T01:00:00')), '2026-12-23T09:00:00');
});
test('weekday: skips the weekend', () => {
  is(nextRun({ every: 'weekday', time: '09:00' }, at('2026-12-25T10:00:00')), '2026-12-28T09:00:00'); // Fri -> Mon
  is(nextRun({ every: 'weekday', time: '09:00' }, at('2026-12-26T08:00:00')), '2026-12-28T09:00:00'); // Sat
  is(nextRun({ every: 'weekday', time: '09:00' }, at('2026-12-23T08:00:00')), '2026-12-23T09:00:00');
});
test('week: chosen day, Sunday = 0, default Monday', () => {
  is(nextRun({ every: 'week', day: 0, time: '09:00' }, at('2026-12-23T10:00:00')), '2026-12-27T09:00:00');
  is(nextRun({ every: 'week', day: 3, time: '09:00' }, at('2026-12-23T10:00:00')), '2026-12-30T09:00:00');
  is(nextRun({ every: 'week', time: '09:00' }, at('2026-12-23T10:00:00')), '2026-12-28T09:00:00');
});
test('daylight saving changes keep the wall-clock time and always move forward', () => {
  is(nextRun({ every: 'day', time: '09:00' }, at('2027-03-13T12:00:00')), '2027-03-14T09:00:00');
  for (const start of ['2027-03-14T00:00:00-05:00', '2027-11-07T00:00:00-04:00']) { let t = at(start); for (let i = 0; i < 6; i++) { const n = nextRun({ every: 'hour', time: '00:30' }, t); assert.ok(n > t && n - t <= 2 * 3600e3, `${new Date(t)} -> ${new Date(n)}`); t = n; } }
});
test('scheduler: runs once when due, catches up within a day, skips stale or paused ones', () => {
  const now = Date.now(); let saved; const ran = [];
  const list = [{ id: 'due', every: 'day', next: now - 1000 }, { id: 'stale', every: 'day', next: now - 48 * 3600e3 }, { id: 'off', every: 'day', next: now - 1000, off: true }, { id: 'new', every: 'day' }];
  createScheduler({ schedules: () => list, setSchedules: (v) => { saved = v; } }, (s) => { ran.push(s.id); return 'chat1'; }).tick();
  assert.deepEqual(ran, ['due']); assert.equal(saved[0].chat, 'chat1'); assert.ok(saved.every((s) => s.off || s.next > now));
});
