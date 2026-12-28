import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseMotif, guessMotif, holeCount, eatenStitches, MOTIF_W, MOTIF_H, MAX_HOLES } from '../public/yarn.js';
import { parseDue, keywordSearch, wantsLetter } from '../src/agent.js';

const H = 3600e3;
const sized = (m) => m.rows.length === MOTIF_H && m.rows.every((r) => r.length === MOTIF_W);

test('wobbly motifs are squared up, invisible ones replaced', () => {
  assert.ok(sized(normaliseMotif({ background: 'p', rows: ['rrrrrrrrrrrrrrrrrrr', 'zz<b>'] }, 'x')));
  assert.deepEqual(normaliseMotif({ background: 'R', rows: Array(11).fill('R'.repeat(13)) }, 'call mum'), guessMotif('call mum'));
  for (const bad of [null, {}, { background: 'R', rows: 'no' }, { background: '?', rows: [] }]) assert.ok(sized(normaliseMotif(bad, 'tea')));
});

test('moths arrive when a promise is late, multiply, and stop when it is done', () => {
  const now = Date.now(), late = (h) => ({ id: 'a', due: new Date(now - h * H).toISOString() });
  assert.equal(holeCount(late(-1), now), 0);
  assert.equal(holeCount(late(0.1), now), 1);
  assert.equal(holeCount(late(13), now), 3);
  assert.equal(holeCount(late(9999), now), MAX_HOLES);
  assert.equal(holeCount({ ...late(9999), doneAt: 'x', darned: 2 }, now), 2);
  const few = eatenStitches({ id: 'abc' }, 2), many = eatenStitches({ id: 'abc' }, 6);
  assert.ok(few.size && [...few].every((s) => many.has(s)));
});

test('due times need an offset', () => {
  assert.equal(parseDue('2026-12-31T18:00:00-08:00'), '2027-01-01T02:00:00.000Z');
  assert.equal(parseDue(undefined), null);
  assert.throws(() => parseDue('tomorrow')); assert.throws(() => parseDue('2026-12-31T18:00:00'));
});

test('keyword search ignores filler words', () => {
  const p = (title, text) => ({ title, text, kind: 'memory', createdAt: '2026-12-28T00:00:00Z' });
  const all = [p('Priya', 'Drinks oat milk'), p('Tap', 'Fix the kitchen tap')];
  assert.deepEqual(keywordSearch(all, 'what milk does Priya drink?'), [all[0]]);
  assert.deepEqual(keywordSearch(all, 'what is the'), []);
});

test('one morning letter a day, in the wearer\'s own morning', () => {
  const at = Date.parse('2026-12-28T03:00:00Z'); // 08:30 in Kolkata, 03:00 in London
  const s = { tz: 'Asia/Kolkata', patches: [1], sample: false, lastSeen: '2026-12-27T10:00:00Z', lastLetter: null };
  assert.ok(wantsLetter(s, at));
  assert.ok(!wantsLetter({ ...s, tz: 'Europe/London' }, at));
  assert.ok(!wantsLetter({ ...s, lastLetter: '2026-12-28' }, at));
  assert.ok(!wantsLetter({ ...s, lastSeen: '2026-12-01T10:00:00Z' }, at));
});

test('a drawing without a background colour is kept, on a yarn it does not use', () => {
  const rows = Array(11).fill('..PPPPBBBYY..');
  const m = normaliseMotif({ background: '.', rows }, 'loaf');
  assert.deepEqual(m.rows, rows); assert.ok('CGO'.includes(m.background));
});
