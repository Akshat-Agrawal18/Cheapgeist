// Connectors: Model Context Protocol servers, started here or reached at a web address.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
export function createConnectors(store, onChange) {
  const live = new Map(); // id -> {client, tools, status, error}
  const secret = (c) => { try { return JSON.parse(store.getSecret(`connector:${c.id}`) || '{}'); } catch { return {}; } };
  async function start(c) {
    await stop(c.id); const st = { status: 'starting', tools: [] }; live.set(c.id, st); onChange();
    try {
      const env = secret(c); let client;
      const connect = async (t) => { client = new Client({ name: 'sprig', version: '1.0.0' }); await client.connect(t, { timeout: 60000 }); };
      if (c.url) { const u = new URL(c.url); if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('The address must start with https://'); const o = { requestInit: { headers: env } }; try { await connect(new StreamableHTTPClientTransport(u, o)); } catch (e) { if (e.code === 401 || /401|unauthor/i.test(e.message)) throw new Error('This connector wants a sign-in. Add an “Authorization” header with your token.'); await connect(new SSEClientTransport(u, o)); } }
      else await connect(new StdioClientTransport({ command: c.command, args: c.args || [], env: { ...getDefaultEnvironment(), ...env }, stderr: 'ignore' }));
      if (live.get(c.id) !== st) return client.close();
      st.client = client; client.onclose = () => { if (live.get(c.id) === st && st.status === 'on') { st.status = 'error'; st.error = 'It stopped. Press Try again.'; st.tools = []; onChange(); } };
      const tools = []; let cursor; do { const r = await client.listTools({ cursor }); tools.push(...r.tools); cursor = r.nextCursor; } while (cursor);
      st.tools = tools; st.status = 'on';
    } catch (e) { st.status = 'error'; st.error = /ENOENT/.test(e.message) ? `Could not find “${c.command}” on this computer. It may need to be installed first.` : e.message; }
    onChange();
  }
  async function stop(id) { const s = live.get(id); live.delete(id); try { await s?.client?.close(); } catch {} }
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20);
  return {
    startAll: () => store.connectors().filter((c) => !c.off).forEach(start), start, stop, stopAll: () => Promise.all([...live.keys()].map(stop)),
    state: () => store.connectors().map((c) => { const s = live.get(c.id); return { ...c, status: c.off ? 'off' : s?.status || 'off', error: s?.error, secretNames: Object.keys(secret(c)), tools: (s?.tools || []).map((t) => ({ name: t.name, description: t.description, readOnly: !!t.annotations?.readOnlyHint })) }; }),
    tools: () => store.connectors().filter((c) => !c.off).flatMap((c) => (live.get(c.id)?.tools || []).filter((t) => c.rules?.[t.name] !== 'never').map((t) => ({ name: `${slug(c.name)}__${t.name}`.replace(/[^\w-]/g, '_').slice(0, 64), description: (t.description || t.name).slice(0, 1000), schema: t.inputSchema || { type: 'object', properties: {} }, connector: c, tool: t.name }))),
    async call(t, args, signal) { const s = live.get(t.connector.id); if (s?.status !== 'on') throw new Error('This connector is not running.'); const r = await s.client.callTool({ name: t.tool, arguments: args }, undefined, { signal, timeout: 300000, resetTimeoutOnProgress: true }); const parts = r.content || []; return { text: parts.map((x) => x.type === 'text' ? x.text : x.type === 'resource' ? x.resource.text || `[${x.resource.uri}]` : x.type === 'resource_link' ? x.uri : '').filter(Boolean).join('\n') || (r.structuredContent ? JSON.stringify(r.structuredContent) : parts.length ? '' : 'Done.'), images: parts.filter((x) => x.type === 'image').map((x) => ({ mime: x.mimeType, data: x.data })), isError: r.isError }; },
  };
}
