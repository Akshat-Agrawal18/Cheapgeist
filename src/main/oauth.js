// Signing in to a connector: open the browser, catch the answer on this computer, keep the pass locked away.
import http from 'node:http'; import { randomBytes } from 'node:crypto';
// The connector library is large, so it is read the first time a connector is used, not when the app opens.
let lib; export const authLib = async () => (lib ||= await import('@modelcontextprotocol/sdk/client/auth.js'));
export const HOME_PORT = 41737; export const HOME_CALLBACK = `http://localhost:${HOME_PORT}/callback`;
export const needsSignIn = (e) => (!!lib && e instanceof lib.UnauthorizedError) || e?.code === 401;
const PAGE = (ok, text) => `<!doctype html><meta charset=utf-8><title>Cheapgeist</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F7F6F2;color:#1E2421;font:18px/1.6 system-ui,sans-serif;text-align:center}b{display:block;font-size:30px;color:#2D4C45}@media(prefers-color-scheme:dark){body{background:#121715;color:#EDEFEB}b{color:#6FA194}}</style><div><b>${ok ? 'All done' : 'That did not work'}</b>${text}</div>`;

function listen(port) { return new Promise((ok, no) => { const s = http.createServer(); s.once('error', no); s.listen(port, '127.0.0.1', () => { const p = s.address().port; const six = http.createServer((a, b) => s.emit('request', a, b)); six.on('error', () => {}); six.listen(p, '::1'); ok({ s, port: p, close: () => { for (const x of [s, six]) { x.close(); x.closeAllConnections?.(); } } }); }); }); }

export function createSignIn(store, openLink) {
  const k = (c) => `oauth:${c.id}`; const refreshing = new Map();
  const load = (c) => { try { const v = JSON.parse(store.getSecret(k(c)) || '{}'); return v.url === c.url ? v : {}; } catch { return {}; } };
  const save = (c, v) => store.setSecret(k(c), JSON.stringify({ ...load(c), ...v, url: c.url }));
  /** With `door` (a listening callback) the person can sign in now; without it we only use what is already saved. */
  function provider(c, door) {
    let verifier = ''; const port = door?.port || load(c).port || HOME_PORT;
    return {
      get redirectUrl() { return `http://localhost:${port}/callback`; },
      get clientMetadata() { return { client_name: 'Cheapgeist', redirect_uris: [this.redirectUrl], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: /(^|\.)make\.com$/.test(new URL(c.url).hostname) ? 'client_secret_post' : 'none', /* Make only accepts apps with a secret */ ...(c.scope ? { scope: c.scope } : {}) }; },
      state: () => door?.state || '',
      clientInformation: () => { const v = load(c); return v.own || (v.port === port ? v.client : undefined); }, saveClientInformation: (client) => save(c, { client, port }),
      tokens: () => load(c).tokens, saveTokens: (t) => save(c, { tokens: t, until: t.expires_in ? Date.now() + t.expires_in * 1000 : 0 }),
      saveCodeVerifier: (v) => { verifier = v; }, codeVerifier: () => verifier,
      redirectToAuthorization: (u) => { if (!door) return; if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('This service asked to sign in over an unsafe address.'); if (u.hostname === 'accounts.google.com') { u.searchParams.set('access_type', 'offline'); u.searchParams.set('prompt', 'consent'); } openLink(u.href); },
      invalidateCredentials: (what) => { if (what === 'all' || what === 'client') save(c, { client: undefined, tokens: undefined }); else if (what === 'tokens') save(c, { tokens: undefined }); },
    };
  }
  async function door(c, signal) {
    const want = load(c).own ? HOME_PORT : load(c).port || HOME_PORT; let d;
    try { d = await listen(want); } catch { if (load(c).own) throw new Error(`Another program is using port ${HOME_PORT}. Close it and try again.`); d = await listen(0); }
    d.state = randomBytes(24).toString('base64url');
    d.code = new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('Signing in took too long. Press Connect to try again.')), 10 * 60e3); signal.addEventListener('abort', () => { clearTimeout(t); no(new Error('cancelled')); }, { once: true });
      d.s.on('request', (q, r) => { const u = new URL(q.url, 'http://localhost'); const end = (code, ok_, text) => { r.writeHead(code, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }); r.end(PAGE(ok_, text)); };
        if (u.pathname !== '/callback') return end(404, false, 'Nothing here.'); if (u.searchParams.get('state') !== d.state) return end(400, false, 'This page is old. Go back to Cheapgeist and press Connect again.');
        clearTimeout(t); const code = u.searchParams.get('code'); if (code) { end(200, true, 'You can close this page and go back to Cheapgeist.'); ok(code); } else { end(200, false, 'Go back to Cheapgeist and try again.'); no(new Error(u.searchParams.get('error') === 'access_denied' ? 'You did not allow it, so nothing was connected.' : 'The service did not finish signing you in.')); } });
    }); d.code.catch(() => {}); return d;
  }
  /** Renew an old pass once, even when several tools ask at the same moment: many services accept each renewal only once. */
  async function fresh(c) { const v = load(c); if (!v.tokens?.refresh_token || !v.until || v.until > Date.now() + 60e3) return; if (!refreshing.has(c.id)) refreshing.set(c.id, authLib().then(({ auth }) => auth(provider(c), { serverUrl: c.url })).finally(() => refreshing.delete(c.id))); await refreshing.get(c.id); }
  return { provider, door, fresh, signedIn: (c) => !!load(c).tokens, own: (c) => !!load(c).own, setOwn: (c, id, secret) => save(c, { own: { client_id: id.trim(), ...(secret?.trim() ? { client_secret: secret.trim() } : {}) }, client: undefined, tokens: undefined }), forget: (id) => store.setSecret(`oauth:${id}`, '') };
}
