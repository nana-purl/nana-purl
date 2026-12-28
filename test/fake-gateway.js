// Stand-in for the Sprites connector gateway and the three providers behind it.
import { createServer } from 'node:http';

export async function fakeGateway({ custom = false, seconds = 4, providers = ['openrouter', 'deepgram', 'pinecone'], brain, openrouterPrefix = '', port = 0 } = {}) {
  const calls = []; const index = { exists: false, docs: new Map() };
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const send = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    const base = `http://127.0.0.1:${server.address().port}`;
    if (url.pathname === '/list') return send(200, { connections: providers.map((p) => ({ provider: custom && p === 'openrouter' ? 'custom_api' : p, provider_account_name: p, id: `conn_${p}`, gateway_base_url: `${base}/${p}/conn_${p}` })) });
    const m = /^\/(\w+)\/conn_\w+(\/.*)$/.exec(url.pathname);
    if (!m) return send(404, { error: 'no route' });
    const [, provider, path] = m;
    const json = /json/.test(req.headers['content-type'] ?? '') && raw.length ? JSON.parse(raw) : null;
    calls.push({ provider, method: req.method, path, query: url.searchParams, json, headers: req.headers, bytes: raw.length });
    if (provider === 'openrouter') {
      if (path !== `${openrouterPrefix}/chat/completions`) return send(404, { error: 'no route' });
      const out = brain(json, calls);
      return out.status ? send(out.status, { error: { message: out.message ?? 'nope' } }) : send(200, { choices: [{ message: { role: 'assistant', ...out } }] });
    }
    if (provider === 'claude' || provider === 'anthropic') return path === '/v1/messages' ? send(200, brain(json, calls)) : send(404, { error: 'no route' });
    if (provider === 'deepgram') {
      if (path === '/v1/listen') return send(200, { metadata: { duration: seconds }, results: { channels: [{ alternatives: [{ transcript: 'I promised to call Priya tomorrow.' }] }] } });
      if (path === '/v1/speak') { res.writeHead(200, { 'content-type': 'audio/mpeg' }); return res.end(Buffer.from('ID3fake')); }
    }
    if (provider === 'pinecone') {
      if (path === '/indexes' && req.method === 'POST') { index.exists = true; return send(201, json); }
      if (path === '/indexes/nana-purl') return index.exists ? send(200, { status: { ready: true } }) : send(404, {});
      const op = /\/namespaces\/(\w+)\/documents\/(\w+)$/.exec(path);
      const ns = op && (index.docs.get(op[1]) ?? index.docs.set(op[1], new Map()).get(op[1]));
      if (op?.[2] === 'upsert') { for (const d of json.documents) ns.set(d._id, d); return send(200, {}); }
      if (op?.[2] === 'delete') { for (const i of json.ids) ns.delete(i); return send(200, {}); }
      if (op?.[2] === 'search') return send(200, { matches: [...ns.keys()].slice(0, json.top_k).map((_id) => ({ _id })) });
    }
    send(404, { error: 'no route' });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, index, close: () => { server.closeAllConnections(); server.close(); } };
}

export const toolCall = (name, args) => ({ content: null, tool_calls: [{ id: `c_${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
