// Turn files people drop in into text a model can read.
import mammoth from 'mammoth'; import JSZip from 'jszip';
const unxml = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
export const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', html: 'text/html', csv: 'text/csv', md: 'text/markdown', json: 'application/json', svg: 'image/svg+xml', txt: 'text/plain', zip: 'application/zip', mp3: 'audio/mpeg' };
export const ext = (n) => (n.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
const LIMIT = 100e6;
async function open(buf) { const z = await JSZip.loadAsync(buf); let n = 0; for (const f of Object.values(z.files)) n += f._data?.uncompressedSize || 0; if (n > LIMIT * 3) throw new Error('This file is too big to open safely.'); return z; }

export async function xlsxToText(buf) {
  const z = await open(buf), get = (f) => z.file(f)?.async('string');
  const shared = [...((await get('xl/sharedStrings.xml')) || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml([...m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const rels = Object.fromEntries([...((await get('xl/_rels/workbook.xml.rels')) || '').matchAll(/<Relationship\b[^>]*>/g)].map((m) => [m[0].match(/Id="([^"]+)"/)?.[1], m[0].match(/Target="([^"]+)"/)?.[1]]));
  const out = [];
  for (const m of ((await get('xl/workbook.xml')) || '').matchAll(/<sheet\b[^>]*>/g)) {
    const t = rels[m[0].match(/r:id="([^"]+)"/)?.[1]]; const xml = t && await get(t.startsWith('/') ? t.slice(1) : `xl/${t}`); if (!xml) continue;
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) { const cells = []; for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) { const col = [...(c[1].match(/r="([A-Z]+)/)?.[1] || '')].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1; const v = c[2]?.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1]; const type = c[1].match(/t="(\w+)"/)?.[1]; const fx = c[2]?.match(/<f[^>]*>([\s\S]*?)<\/f>/)?.[1]; const val = v === undefined && fx ? `=${unxml(fx)}` : type === 's' ? shared[+v] : type === 'inlineStr' ? unxml(c[2]) : v !== undefined ? unxml(v) : ''; cells[col < 0 ? cells.length : col] = /[",\n]/.test(val ?? '') ? `"${val.replace(/"/g, '""')}"` : val ?? ''; } rows.push(Array.from(cells, (x) => x ?? '').join(',')); }
    out.push(`# Sheet: ${unxml(m[0].match(/name="([^"]*)"/)?.[1] || 'Sheet')}\n${rows.join('\n')}`);
  }
  return out.join('\n\n');
}
async function pptxToText(buf) { const z = await open(buf); const names = Object.keys(z.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => a.match(/\d+/) - b.match(/\d+/)); const out = []; for (const [i, n] of names.entries()) { const x = await z.file(n).async('string'); out.push(`# Slide ${i + 1}\n${[...x.matchAll(/<a:p>([\s\S]*?)<\/a:p>|<a:p [^>]*>([\s\S]*?)<\/a:p>/g)].map((p) => [...(p[1] ?? p[2]).matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => unxml(t[1])).join('')).filter(Boolean).join('\n')}`); } return out.join('\n\n'); }

export function createExtractor(pdfToText) {
  return async function extract(name, buf) {
    const e = ext(name); const mime = MIME[e];
    if (mime?.startsWith('image/') && e !== 'svg') return { mime, text: '' };
    if (e === 'pdf') return { mime, text: await pdfToText(buf).catch(() => '') };
    if (e === 'docx') return { mime, text: (await mammoth.convertToMarkdown({ buffer: buf })).value.replace(/!\[[^\]]*\]\(data:[^)]*\)/g, '').replace(/\\([!-/:-@[-`{-~])/g, '$1') };
    if (e === 'xlsx' || e === 'xlsm') return { mime: MIME.xlsx, text: await xlsxToText(buf) };
    if (e === 'pptx') return { mime, text: await pptxToText(buf) };
    if (buf.subarray(0, 8000).includes(0)) throw new Error(`Cheapgeist can't read “.${e || 'this'}” files yet. Try a PDF, Word, Excel, PowerPoint, picture or text file.`);
    return { mime: mime || 'text/plain', text: new TextDecoder().decode(buf) };
  };
}
