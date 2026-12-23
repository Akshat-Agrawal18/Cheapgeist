import { build } from 'esbuild'; import fs from 'node:fs'; import path from 'node:path';
const o = { bundle: true, minify: !process.env.DEV, legalComments: 'none', logLevel: 'warning' };
fs.rmSync('dist', { recursive: true, force: true }); fs.mkdirSync('dist/ui/fonts', { recursive: true });
const browser = { ...o, platform: 'browser', target: 'chrome140', define: { 'process.env.NODE_ENV': '"production"' } };
await Promise.all([
  build({ ...o, entryPoints: ['src/main/main.js'], outfile: 'dist/main.cjs', platform: 'node', target: 'node22', format: 'cjs', external: ['electron'], define: { 'import.meta.dirname': '__dirname' }, logOverride: { 'empty-import-meta': 'silent' } }),
  build({ ...browser, entryPoints: { app: 'src/ui/main.jsx' }, outdir: 'dist/ui', format: 'iife', jsx: 'automatic', loader: { '.woff2': 'file', '.woff': 'empty', '.ttf': 'empty' }, assetNames: 'fonts/[name]-[hash]' }),
  build({ ...browser, entryPoints: { util: 'src/ui/util.js' }, outdir: 'dist/ui', format: 'esm' }),
  build({ ...browser, entryPoints: { 'pdf.worker': 'node_modules/pdfjs-dist/build/pdf.worker.mjs' }, outdir: 'dist/ui', format: 'esm' }),
  build({ ...browser, entryPoints: { react: 'src/frame/react.js', mermaid: 'src/frame/mermaid.js' }, outdir: 'dist/frame', format: 'iife' }),
]);
fs.copyFileSync('node_modules/@tailwindcss/browser/dist/index.global.js', 'dist/frame/tailwind.js');
fs.copyFileSync('src/preload.cjs', 'dist/preload.cjs'); fs.copyFileSync('src/ui/index.html', 'dist/ui/index.html'); fs.writeFileSync('dist/ui/util.html', '<!doctype html><script type="module" src="util.js"></script>');
if (fs.existsSync('build/icon.png')) fs.copyFileSync('build/icon.png', 'dist/icon.png');
