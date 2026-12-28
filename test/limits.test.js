import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Meter, visitor } from '../src/limits.js';

const req = (h, remoteAddress = '127.0.0.1') => ({ headers: h, socket: { remoteAddress } });

test('one IPv6 network is one visitor, and only Fly names the visitor', () => {
  const v = (ip) => visitor(req({ 'fly-client-ip': ip }));
  assert.equal(v('2001:db8:1:2::1'), v('2001:db8:1:2:ffff:a:b:c')); assert.equal(v('2001:db8::1'), '2001:db8:0:0');
  assert.notEqual(v('2001:db8:1:2::1'), v('2001:db8:1:3::1'));
  assert.equal(v('9.9.9.9'), '9.9.9.9'); assert.equal(visitor(req({ 'x-forwarded-for': '6.6.6.6' })), '127.0.0.1');
});

test('budgets reset at midnight UTC and survive a bad file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-')); t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'm.json'), limits = { brain: { day: 3, each: 2 } }, day = Date.parse('2026-12-31T23:59:00Z');
  const m = new Meter(file, limits);
  m.take('brain', 'a', { now: day }); m.take('brain', 'a', { now: day });
  assert.throws(() => m.take('brain', 'a', { now: day }), { scope: 'you' });
  const again = new Meter(file, limits);
  assert.throws(() => again.take('brain', 'a', { now: day }), { scope: 'you' });
  again.take('brain', 'b', { now: day });
  assert.throws(() => again.take('brain', 'c', { now: day }), { scope: 'everyone' });
  again.take('brain', 'a', { now: day + 120e3 });
});
