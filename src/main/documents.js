// Make real files (Word, Excel, PowerPoint, PDF, anything text) from what a model writes.
import { marked } from 'marked'; import JSZip from 'jszip';
// Word and PowerPoint writers are read the first time such a file is made.
let Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ExternalHyperlink, LevelFormat, AlignmentType, BorderStyle, H;
const word = async () => { ({ Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ExternalHyperlink, LevelFormat, AlignmentType, BorderStyle } = await import('docx')); H = [1, 2, 3, 4, 5, 6].map((n) => HeadingLevel[`HEADING_${n}`]); };
import { ext } from './extract.js'; import { riskyFormula, tameCsv } from './safety.js';
const decode = (s = '') => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function runs(tokens = [], o = {}) { return tokens.flatMap((t) => t.type === 'strong' ? runs(t.tokens, { ...o, bold: true }) : t.type === 'em' ? runs(t.tokens, { ...o, italics: true }) : t.type === 'del' ? runs(t.tokens, { ...o, strike: true }) : t.type === 'codespan' ? [new TextRun({ ...o, text: decode(t.text), font: 'Consolas' })] : t.type === 'link' ? [new ExternalHyperlink({ link: t.href, children: runs(t.tokens, { ...o, style: 'Hyperlink' }) })] : t.type === 'br' ? [new TextRun({ break: 1 })] : t.tokens ? runs(t.tokens, o) : [new TextRun({ ...o, text: decode(t.text ?? t.raw) })]); }
let listNo = 0;
function blocks(tokens, level = 0, list) {
  return tokens.flatMap((t) => {
    if (t.type === 'heading') return [new Paragraph({ heading: H[t.depth - 1], spacing: { before: 240, after: 120 }, children: runs(t.tokens) })];
    if (t.type === 'paragraph' || t.type === 'text') return [new Paragraph({ spacing: { after: list ? 60 : 160 }, ...(list || {}), children: runs(t.tokens || [t]) })];
    if (t.type === 'list') { const ref = t.ordered ? { numbering: { reference: 'num', level, instance: ++listNo } } : { bullet: { level } }; return t.items.flatMap((i) => { let first = true; return i.tokens.flatMap((x) => { if (x.type === 'list') return blocks([x], Math.min(level + 1, 5)); const r = blocks([x], level, first ? ref : { indent: { left: 720 * (level + 1) } }); first = false; return r; }); }); }
    if (t.type === 'code') return t.text.split('\n').map((l) => new Paragraph({ spacing: { after: 0 }, shading: { fill: 'EBF0EC' }, children: [new TextRun({ text: l || ' ', font: 'Consolas', size: 19 })] }));
    if (t.type === 'blockquote') return blocks(t.tokens, level, { indent: { left: 480 }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: '2D4C45', space: 12 } } });
    if (t.type === 'table') return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [t.header, ...t.rows].map((r, i) => new TableRow({ tableHeader: !i, children: r.map((c) => new TableCell({ margins: { top: 60, bottom: 60, left: 100, right: 100 }, shading: i ? undefined : { fill: 'EBF0EC' }, children: [new Paragraph({ children: runs(c.tokens, i ? {} : { bold: true }) })] })) })) }), new Paragraph({})];
    if (t.type === 'hr') return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'C9D2CC' } } })];
    return [];
  });
}
export async function toDocx(md) { await word(); return Packer.toBuffer(new Document({ styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } }, numbering: { config: [{ reference: 'num', levels: [0, 1, 2, 3, 4, 5].map((l) => ({ level: l, format: LevelFormat.DECIMAL, text: `%${l + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } })) }] }, sections: [{ children: blocks(marked.lexer(md)) }] })); }

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const col = (i) => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
/** sheets: [{name, rows:[[cell]]}]. Strings starting with "=" are formulas. First row is styled as a header. */
export async function toXlsx(sheets) {
  const z = new JSZip(), X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const used = new Set(); const names = sheets.map((s, i) => { let n = String(s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 28); while (used.has(n.toLowerCase())) n += '_'; used.add(n.toLowerCase()); return n; });
  z.file('[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  z.file('_rels/.rels', `${X}<Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  z.file('xl/workbook.xml', `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`);
  z.file('xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${PR}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdS" Type="${R}/styles" Target="styles.xml"/></Relationships>`);
  z.file('xl/styles.xml', `${X}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEBF0EC"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" xfId="0"/></cellXfs></styleSheet>`);
  sheets.forEach((s, i) => { const rows = (s.rows || []).map((r) => (Array.isArray(r) ? r : [r])); const w = []; rows.forEach((r) => r.forEach((c, j) => { w[j] = Math.min(60, Math.max(w[j] || 9, String(c ?? '').length + 2)); }));
    z.file(`xl/worksheets/sheet${i + 1}.xml`, `${X}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${w.length ? `<cols>${Array.from(w, (x, j) => `<col min="${j + 1}" max="${j + 1}" width="${x || 9}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => { const at = `r="${col(x)}${y + 1}"${y ? '' : ' s="1"'}`; return c == null || c === '' ? '' : typeof c === 'number' && isFinite(c) ? `<c ${at}><v>${c}</v></c>` : typeof c === 'boolean' ? `<c ${at} t="b"><v>${+c}</v></c>` : /^=./.test(c) && !riskyFormula(c) ? `<c ${at}><f>${esc(String(c).slice(1))}</f></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(typeof c === 'object' ? JSON.stringify(c) : c)}</t></is></c>`; }).join('')}</row>`).join('')}</sheetData></worksheet>`); });
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
/** slides: [{title, bullets?, body?, notes?}] */
export async function toPptx(slides, title) {
  const PptxGenJS = (await import('pptxgenjs')).default; const p = new PptxGenJS(); p.layout = 'LAYOUT_WIDE'; p.title = title;
  slides.forEach((s, i) => {
    const sl = p.addSlide(); const cover = i === 0 && !(s.bullets?.length) && !s.body?.includes('\n\n'); sl.background = { color: cover ? '2D4C45' : 'F7F6F2' }; const ink = cover ? 'F7F6F2' : '1E2421';
    sl.addText(String(s.title || ''), { x: 0.8, y: cover ? 2.5 : 0.6, w: 11.7, h: cover ? 1.4 : 0.9, fontSize: cover ? 40 : 28, bold: true, color: ink, fontFace: 'Calibri', valign: 'middle', fit: 'shrink' });
    const text = s.bullets?.length ? s.bullets.map((b) => ({ text: String(b), options: { bullet: { indent: 18 }, breakLine: true, paraSpaceAfter: 10 } })) : s.body ? String(s.body) : null;
    if (text) sl.addText(text, { x: 0.8, y: cover ? 4 : 1.7, w: 11.7, h: cover ? 1 : 4.9, fontSize: cover ? 20 : 18, color: cover ? 'D5DFD8' : ink, fontFace: 'Calibri', valign: 'top', fit: 'shrink' });
    if (s.notes) sl.addNotes(String(s.notes));
  });
  return Buffer.from(await p.write({ outputType: 'nodebuffer' }));
}
export const printHtml = (md, title) => `<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${esc(title)}</title><style>body{font:11pt/1.55 Calibri,Segoe UI,Helvetica,sans-serif;color:#1E2421;margin:0}h1,h2,h3{line-height:1.25;break-after:avoid}h1{font-size:22pt}h2{font-size:15pt;margin-top:1.4em}table{border-collapse:collapse;width:100%}td,th{border:1px solid #C9D2CC;padding:6px 9px;text-align:left}th{background:#EBF0EC}pre{background:#EBF0EC;padding:10px;white-space:pre-wrap;font-size:9pt}blockquote{border-left:3px solid #2D4C45;margin-left:0;padding-left:14px;color:#5C6661}tr,pre{break-inside:avoid}</style>${marked.parse(md)}`;

export async function makeFile({ filename, content = '', sheets, slides }, toPdf) {
  const e = ext(filename.replace(/[. ]+$/, ''));
  if (e === 'docx') return toDocx(content);
  if (e === 'xlsx') { if (!Array.isArray(sheets) || !sheets.length) throw new Error('For .xlsx pass `sheets`: [{name, rows:[[...]]}]'); return toXlsx(sheets); }
  if (e === 'pptx') { if (!Array.isArray(slides) || !slides.length) throw new Error('For .pptx pass `slides`: [{title, bullets}]'); return toPptx(slides, filename.replace(/\.pptx$/i, '')); }
  if (e === 'pdf') return toPdf(printHtml(content, filename));
  if (/^(exe|bat|cmd|com|scr|msi|msp|ps1|psm1|vbs|vbe|jse|wsf|wsh|jar|lnk|url|scf|dll|cpl|pif|reg|hta|chm|msc|inf|application|appref-ms|library-ms|search-ms|settingcontent-ms)$/.test(e)) throw new Error('Cheapgeist does not create program files.');
  return Buffer.from(e === 'csv' || e === 'tsv' ? tameCsv(content) : String(content), 'utf8');
}
