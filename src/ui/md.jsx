import { memo, useMemo } from 'react'; import { Marked } from 'marked'; import DOMPurify from 'dompurify'; import hljs from 'highlight.js/lib/common'; import katex from 'katex'; import { api, toast } from './state.js';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const paint = (code, lang) => { try { if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang }).value; } catch {} return esc(code); };
const tex = (s, block) => { try { return katex.renderToString(s, { displayMode: block, throwOnError: false, output: 'mathml' }); } catch { return esc(s); } };
const maths = { extensions: [
  { name: 'mathBlock', level: 'block', start: (s) => s.search(/\$\$|\\\[/), tokenizer(s) { const m = s.match(/^\$\$([\s\S]+?)\$\$(?:\n|$)/) || s.match(/^\\\[([\s\S]+?)\\\](?:\n|$)/); if (m) return { type: 'mathBlock', raw: m[0], text: m[1] }; }, renderer: (t) => `<div class="math">${tex(t.text, true)}</div>` },
  { name: 'mathInline', level: 'inline', start: (s) => s.search(/\$|\\\(/), tokenizer(s) { const m = s.match(/^\$\$([^$\n]+?)\$\$/) || s.match(/^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/) || s.match(/^\\\((.+?)\\\)/); if (m) return { type: 'mathInline', raw: m[0], text: m[1] }; }, renderer: (t) => tex(t.text, false) },
] };
const marked = new Marked({ gfm: true, breaks: true }, maths, { renderer: {
  code({ text, lang }) { const l = (lang || '').split(/\s/)[0]; return `<div class="code"><div class="code-top"><span>${esc(l || 'text')}</span><button type="button" data-copy>Copy</button></div><pre><code>${paint(text, l)}</code></pre></div>`; },
  image({ href, text }) { return /^data:image\//.test(href) ? `<img src="${esc(href)}" alt="${esc(text)}">` : `<a href="${esc(href)}">${esc(text || 'Picture')}</a>`; },
  html({ text }) { return esc(text); },
} });
DOMPurify.addHook('afterSanitizeAttributes', (n) => { if (n.tagName === 'A') { n.setAttribute('rel', 'noreferrer'); n.setAttribute('title', n.getAttribute('href') || ''); } });
const Block = memo(({ raw }) => { const html = useMemo(() => DOMPurify.sanitize(marked.parse(raw), { ADD_TAGS: ['semantics', 'annotation'], FORBID_TAGS: ['style', 'form', 'input'] }), [raw]); return <div dangerouslySetInnerHTML={{ __html: html }} />; });
export const Md = memo(({ text }) => { const blocks = useMemo(() => { const t = marked.lexer(text); return t.some((x) => x.type === 'def') || /^\[[^\]]+\]:\s/m.test(text) ? [text] : t.filter((x) => x.type !== 'space').map((x) => x.raw); }, [text]); return <div className="md" onClick={onClick}>{blocks.map((b, i) => <Block key={i} raw={b} />)}</div>; });
function onClick(e) { const a = e.target.closest('a[href]'); if (a) { e.preventDefault(); api.openLink(a.getAttribute('href')); return; } const b = e.target.closest('[data-copy]'); if (b) { api.copy(b.closest('.code').querySelector('code').innerText); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); } }
