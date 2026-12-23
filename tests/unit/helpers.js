import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';

export const tmpDir = (t, name = 'cheapgeist') => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`)); t?.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

/** Local server. handler(req, res, {body, json, n}); every request is recorded. */
export async function serve(t, handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(body); } catch {}
    const r = { method: req.method, url: req.url, headers: req.headers, body, json }; requests.push(r);
    res.socket.setNoDelay(true); await handler(req, res, { ...r, n: requests.length });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { url: `http://127.0.0.1:${server.address().port}`, requests };
}
const pause = () => new Promise((r) => setTimeout(r, 2));
/** Write `text` as many small TCP chunks (cuts fall inside multi-byte characters and between \r and \n). */
export async function dribble(res, text, size = 23) {
  const b = Buffer.from(text, 'utf8');
  for (let i = 0; i < b.length; i += size) { res.write(b.subarray(i, i + size)); await pause(); }
}
export const sseText = (events, eol = '\n') => events.map((e) => (typeof e === 'string' ? `data: ${e}` : `${e.type ? `event: ${e.type}${eol}` : ''}data: ${JSON.stringify(e)}`) + eol + eol).join('');
export const ndjson = (events) => events.map((e) => JSON.stringify(e) + '\n').join('');
export async function reply(res, text, { type = 'text/event-stream', size } = {}) { res.writeHead(200, { 'content-type': type }); if (size) await dribble(res, text, size); else res.write(text); res.end(); }
export const sendJson = (res, status, v, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(v)); };
export async function collect(gen) { const out = []; for await (const e of gen) out.push(e); return out; }
export const joined = (events, type) => events.filter((e) => e.type === type).map((e) => e.delta).join('');
