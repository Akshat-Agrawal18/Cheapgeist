// web.js imports Electron at load time; outside Electron, give it inert stand-ins.
import { register } from 'node:module';
const stub = 'data:text/javascript,' + encodeURIComponent('export class BrowserWindow { constructor() { throw new Error("electron window used"); } } export class WebContentsView { constructor() { throw new Error("electron view used"); } } export const session = { fromPartition() { throw new Error("electron session used"); } };');
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) { if (s === 'electron') return { url: ${JSON.stringify(stub)}, shortCircuit: true }; return next(s, c); }`));
