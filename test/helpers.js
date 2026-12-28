import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function startNana(env = {}) {
  const data = await mkdtemp(join(tmpdir(), 'nana-'));
  const clean = { ...process.env }; for (const k of ['OPENROUTER_API_KEY', 'DEEPGRAM_API_KEY']) delete clean[k];
  const full = { ...clean, PORT: '0', NANA_DATA: data, NANA_GATEWAY_URL: 'http://127.0.0.1:9', ...env };
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/server.js', import.meta.url))], { env: full, stdio: ['ignore', 'pipe', 'pipe'] });
  const port = await new Promise((ok, no) => {
    let log = '';
    const on = (d) => { log += d; const m = /localhost:(\d+)/.exec(log); if (m) ok(m[1]); };
    child.stdout.on('data', on); child.stderr.on('data', on); child.on('exit', () => no(new Error(log)));
  });
  let cookie = '';
  const api = async (method, path, body, headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}/api${path}`, {
      method, headers: { 'x-nana': '1', cookie, ...(body && !Buffer.isBuffer(body) ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body,
    });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const buf = Buffer.from(await res.arrayBuffer());
    let json = null; try { json = JSON.parse(buf); } catch { /* audio */ }
    return { status: res.status, json, buf, res };
  };
  return { api, port, data, env: { ...full, PORT: port }, forgetCookie: () => { cookie = ''; }, stop: async () => { child.kill(); await rm(data, { recursive: true, force: true }); } };
}
