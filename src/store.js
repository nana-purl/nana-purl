// One JSON file per sweater on the Sprite's durable disk. Writes are atomic and serialised.
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const SWEATER_ID = /^[a-z0-9]{4,40}$/;
export const newId = () => randomUUID().replaceAll('-', '');

const blank = (id) => ({ id, createdAt: new Date().toISOString(), tz: 'UTC', lastSeen: null, lastLetter: null, sample: false, patches: [], messages: [] });

export class Store {
  #dir; #locks = new Map();
  constructor(dir) { this.#dir = dir; }

  #path(id) {
    if (!SWEATER_ID.test(id)) throw new Error('bad sweater id');
    return join(this.#dir, `${id}.json`);
  }

  async read(id) {
    try { return JSON.parse(await readFile(this.#path(id), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return blank(id); throw e; }
  }

  async has(id) {
    try { await access(this.#path(id)); return true; } catch { return false; }
  }

  // Run fn with exclusive access. State is saved even if fn throws, so stitches
  // knitted before a dropped connection are kept.
  update(id, fn) {
    const run = async () => {
      const s = await this.read(id);
      try { return await fn(s); }
      finally { await this.#write(s); }
    };
    const next = (this.#locks.get(id) ?? Promise.resolve()).then(run, run);
    const settled = next.catch(() => {}).then(() => {
      if (this.#locks.get(id) === settled) this.#locks.delete(id);
    });
    this.#locks.set(id, settled);
    return next;
  }

  async #write(s) {
    await mkdir(this.#dir, { recursive: true });
    s.messages = s.messages.slice(-200);
    const path = this.#path(s.id);
    const tmp = `${path}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(s));
    await rename(tmp, path);
  }

  async ids() {
    try { return (await readdir(this.#dir)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((i) => SWEATER_ID.test(i)); }
    catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  }

  async remove(id) { await rm(this.#path(id), { force: true }); }
}
