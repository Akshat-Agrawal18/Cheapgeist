// Connectors: Model Context Protocol servers, started here or reached at a web address.
import { createSignIn, needsSignIn, authLib } from './oauth.js'; import { launchOf } from './extensions.js';
// Read on first use: most of the app never needs the connector library.
let lib; const sdk = () => (lib ||= Promise.all([import('@modelcontextprotocol/sdk/client/index.js'), import('@modelcontextprotocol/sdk/client/stdio.js'), import('@modelcontextprotocol/sdk/client/streamableHttp.js'), import('@modelcontextprotocol/sdk/client/sse.js'), import('@modelcontextprotocol/sdk/types.js'), authLib()]).then((m) => Object.assign({}, ...m)));
/** Say what went wrong in words that help. */
function explain(e, c) {
  const t = e.message || String(e); const site = c.url && new URL(c.url).host;
  if (e.missing) return ['uv', 'uvx', 'python', 'python3'].includes(e.missing) ? 'This one needs Python tools called “uv”. Get them from docs.astral.sh/uv, then press Try again.' : `Could not find “${e.missing}” on this computer. It may need to be installed first.`;
  if (/dynamic client registration|registration|invalid_client|client_id/i.test(t)) return `${c.name} only lets in apps it already knows.`;
  if (e.code === 403 || /\b403\b/.test(t)) return `${c.name} said no. Your account may not have access, or it may not let new apps in yet.`;
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|EAI_AGAIN/.test(t)) return `Could not reach ${site}. Check your internet and the address.`; if (/ENOENT/.test(t)) return `Could not find “${c.command}” on this computer. It may need to be installed first.`;
  if (/Connection closed/i.test(t)) return 'It started and then stopped at once. A setting may be missing.'; return t.slice(0, 400);
}
export function createConnectors(store, onChange, { openLink, runtime } = {}) {
  const live = new Map(); // id -> {client, tools, status, error}
  const secret = (c) => { try { return JSON.parse(store.getSecret(`connector:${c.id}`) || '{}'); } catch { return {}; } }; const signIn = createSignIn(store, openLink);
  const all = async (f, key) => { const out = []; let cursor, n = 0; do { const r = await f(cursor ? { cursor } : {}); out.push(...(r[key] || [])); cursor = r.nextCursor; } while (cursor && ++n < 50); return out; };
  async function open(c, st, now) {
    const { Client, StdioClientTransport, getDefaultEnvironment, StreamableHTTPClientTransport, SSEClientTransport } = await sdk();
    const env = secret(c); const connect = async (t) => { const client = new Client({ name: 'cheapgeist', version: '1.0.0' }); await client.connect(t, { timeout: 60000 }); return client; };
    if (!c.url) { const l = c.ext ? launchOf(c.ext, env, store.path('extensions', c.id)) : { command: c.command, args: (c.args || []).map((a) => a.replace(/\$\{([^}]+)\}/g, (m, k) => env[k] ?? m)), env }; const r = await runtime.resolve(l.command, l.args); return connect(new StdioClientTransport({ command: r.command, args: r.args, env: { ...getDefaultEnvironment(), ...l.env, ...r.env }, ...(c.ext ? { cwd: store.path('extensions', c.id) } : {}), stderr: 'ignore' })); }
    const u = new URL(c.url); if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('The address must start with https://');
    const hasKey = Object.keys(env).length > 0; const door = now && !hasKey ? await signIn.door(c, st.cancel.signal) : null;
    try {
      let err;
      for (const T of [StreamableHTTPClientTransport, SSEClientTransport]) {
        const provider = hasKey ? null : signIn.provider(c, door); const o = { requestInit: { headers: env }, ...(provider ? { authProvider: provider } : {}) }; const t = new T(u, o);
        try { return await connect(t); } catch (e) {
          if (needsSignIn(e)) { if (hasKey) throw new Error('The key was not accepted. Check it and paste it again.'); if (!door) throw Object.assign(new Error('Sign in again to use this.'), { signin: true }); st.status = 'browser'; onChange(); await t.finishAuth(await door.code); st.status = 'starting'; onChange(); return await connect(new T(u, o)); }
          if (e.code && ![400, 404, 405, 406].includes(e.code) || /registration|authorization server|client_id/i.test(e.message)) throw e; err ??= e;
        }
      } throw err;
    } finally { door?.close(); }
  }
  /** `now` means the person is here and pressed a button, so opening the browser to sign in is fine. */
  async function start(c, now = false) {
    await stop(c.id); const st = { status: 'starting', tools: [], prompts: [], resources: [], cancel: new AbortController() }; live.set(c.id, st); onChange();
    try {
      const client = await open(c, st, now); if (live.get(c.id) !== st) return client.close();
      st.client = client; client.onclose = () => { if (live.get(c.id) === st && st.status === 'on') { st.status = 'error'; st.error = 'It stopped. Press Try again.'; st.tools = []; onChange(); } };
      const can = client.getServerCapabilities() || {}; const load = async () => { if (can.tools) st.tools = await all((p) => client.listTools(p), 'tools'); };
      await load(); if (can.tools?.listChanged) client.setNotificationHandler((await sdk()).ToolListChangedNotificationSchema, () => load().then(onChange, () => {}));
      if (can.prompts) st.prompts = await all((p) => client.listPrompts(p), 'prompts').catch(() => []); if (can.resources) st.resources = await all((p) => client.listResources(p), 'resources').catch(() => []);
      st.status = 'on';
    } catch (e) { if (live.get(c.id) !== st) return; const own = c.url && /dynamic client registration|registration|invalid_client/i.test(e.message || ''); st.status = e.signin || e.message === 'cancelled' ? 'signin' : own ? 'own' : 'error'; st.error = e.message === 'cancelled' ? 'Not signed in yet.' : e.signin ? e.message : explain(e, c); try { await st.client?.close(); } catch {} }
    onChange();
  }
  async function stop(id) { const s = live.get(id); live.delete(id); s?.cancel?.abort(); try { await s?.client?.close(); } catch {} }
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20);
  return {
    startAll: () => store.connectors().filter((c) => !c.off).forEach((c) => start(c)), start, stop, signIn, cancel: (id) => live.get(id)?.cancel.abort(), stopAll: () => Promise.all([...live.keys()].map(stop)),
    state: () => store.connectors().map((c) => { const s = live.get(c.id); return { ...c, status: c.off ? 'off' : s?.status || 'off', error: s?.error, secretNames: Object.keys(secret(c)), prompts: (s?.prompts || []).map(({ name, title, description, arguments: a }) => ({ name, title, description, args: a || [] })), resources: (s?.resources || []).slice(0, 500).map(({ uri, name, title, description }) => ({ uri, name, title, description })), tools: (s?.tools || []).map((t) => ({ name: t.name, description: t.description, readOnly: !!t.annotations?.readOnlyHint })) }; }),
    tools: () => { const used = new Set(); return store.connectors().filter((c) => !c.off).flatMap((c) => (live.get(c.id)?.tools || []).filter((t) => c.rules?.[t.name] !== 'never').map((t) => { let name = `${slug(c.name) || 'app'}__${t.name}`.replace(/[^\w-]/g, '_').slice(0, 60); for (let n = 2, b = name; used.has(name); n++) name = `${b}_${n}`; used.add(name); return { name, description: (t.description || t.title || t.name).slice(0, 1000), schema: t.inputSchema || { type: 'object', properties: {} }, connector: c, tool: t.name, readOnly: !!t.annotations?.readOnlyHint }; })); },
    async prompt(id, name, args) { const r = await live.get(id).client.getPrompt({ name, arguments: args }); return r.messages.map((m) => m.content.type === 'text' ? m.content.text : m.content.resource?.text || '').filter(Boolean).join('\n\n'); },
    async resource(id, uri) { const r = await live.get(id).client.readResource({ uri }); const x = r.contents?.[0]; if (!x) throw new Error('It is empty.'); return x.text != null ? { bytes: Buffer.from(x.text), text: true } : { bytes: Buffer.from(x.blob || '', 'base64') }; },
    async call(t, args, signal) { const s = live.get(t.connector.id); if (s?.status !== 'on') throw new Error('This connector is not running.'); const c = t.connector; const lost = (e) => { if (needsSignIn(e)) { s.status = 'signin'; s.error = 'Sign in again to use this.'; s.tools = []; onChange(); return new Error(`${c.name} needs you to sign in again, in Settings, Connectors.`); } return e; }; try { if (c.url && !Object.keys(secret(c)).length) await signIn.fresh(c); } catch (e) { throw lost(e); }
      const r = await s.client.callTool({ name: t.tool, arguments: args }, undefined, { signal, timeout: 300000, resetTimeoutOnProgress: true }).catch((e) => { throw lost(e); }); const parts = r.content || []; return { text: parts.map((x) => x.type === 'text' ? x.text : x.type === 'resource' ? x.resource.text || `[${x.resource.uri}]` : x.type === 'resource_link' ? x.uri : '').filter(Boolean).join('\n') || (r.structuredContent ? JSON.stringify(r.structuredContent) : parts.length ? '' : 'Done.'), images: parts.filter((x) => x.type === 'image').map((x) => ({ mime: x.mimeType, data: x.data })), isError: r.isError }; },
  };
}
