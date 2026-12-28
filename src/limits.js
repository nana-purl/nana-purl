// What stops one visitor, or a crowd, from emptying the wool basket.
// Counts real provider calls, not chats. Kept on disk, so a restart or a nap does not reset the day.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';

export class LimitError extends Error {
  constructor(kind, scope) { super(`${kind} limit: ${scope}`); this.kind = kind; this.scope = scope; }
}

const today = (now) => new Date(now).toISOString().slice(0, 10);

export class Meter {
  #file; #limits; #minute = { at: 0, counts: new Map() }; #busy = new Map();
  // limits: { kind: { day, each?, minute?, eachMinute? } }. `each` is per visitor.
  constructor(file, limits) {
    this.#file = file; this.#limits = limits;
    try { this.state = JSON.parse(readFileSync(file, 'utf8')); } catch { this.state = null; }
    if (typeof this.state?.day !== 'string' || !this.state.used || !this.state.salt) this.state = { day: '', used: {}, salt: '' };
  }

  #today(now) {
    const day = today(now);
    if (this.state.day !== day) this.state = { day, used: {}, salt: randomBytes(16).toString('hex') };
    return this.state;
  }

  // Addresses are never stored: only a hash whose salt is thrown away at midnight UTC.
  #name(who, now) { return createHash('sha256').update(this.#today(now).salt + who).digest('hex').slice(0, 16); }

  // Take before calling a provider, so failed calls count too.
  take(kind, who, { n = 1, each = this.#limits[kind].each, now = Date.now() } = {}) {
    const limit = this.#limits[kind], { used } = this.#today(now), me = `${kind}/${this.#name(who, now)}`;
    if ((used[me] ?? 0) + n > (each ?? Infinity)) throw new LimitError(kind, 'you');
    if ((used[kind] ?? 0) + n > limit.day) throw new LimitError(kind, 'everyone');
    this.#perMinute(kind, limit.minute, me, limit.eachMinute, now);
    this.add(kind, who, n, now);
  }

  // Record a cost only known afterwards, such as the length of a recording.
  add(kind, who, n, now = Date.now()) {
    const { used } = this.#today(now), me = `${kind}/${this.#name(who, now)}`;
    used[kind] = (used[kind] ?? 0) + n; used[me] = (used[me] ?? 0) + n;
    writeFileSync(`${this.#file}.tmp`, JSON.stringify(this.state), { mode: 0o600 });
    renameSync(`${this.#file}.tmp`, this.#file);
  }

  #perMinute(kind, all = Infinity, me, mine = Infinity, now) {
    if (now - this.#minute.at >= 60e3 || now < this.#minute.at) this.#minute = { at: now, counts: new Map() };
    const c = this.#minute.counts, a = c.get(kind) ?? 0, b = c.get(me) ?? 0;
    if (a >= all || b >= mine) throw new LimitError(kind, 'minute');
    c.set(kind, a + 1); c.set(me, b + 1);
  }

  // Cheap flood guard for every request. In memory only.
  knock(who, max, now = Date.now()) { this.#perMinute('knock', Infinity, `knock/${who}`, max, now); }

  // Slow work in progress: a few per visitor, a few more overall.
  async busy(who, { each, all }, fn) {
    const total = [...this.#busy.values()].reduce((x, y) => x + y, 0), mine = this.#busy.get(who) ?? 0;
    if (mine >= each || total >= all) throw new LimitError('busy', 'minute');
    this.#busy.set(who, mine + 1);
    try { return await fn(); }
    finally { const n = this.#busy.get(who) - 1; if (n) this.#busy.set(who, n); else this.#busy.delete(who); }
  }
}

// Fly's edge sets fly-client-ip itself and discards any value the caller sends.
// x-forwarded-for keeps the caller's value, so it is never used.
export function visitor(req) {
  const ip = String(req.headers['fly-client-ip'] ?? req.socket.remoteAddress ?? '');
  if (isIP(ip) !== 6 || ip.toLowerCase().startsWith('::ffff:')) return ip || 'unknown';
  // One home or phone holds a whole IPv6 /64, so count that as one visitor.
  const [head, tail] = ip.split('%')[0].split('::'), left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((h) => parseInt(h, 16).toString(16)).join(':');
}
