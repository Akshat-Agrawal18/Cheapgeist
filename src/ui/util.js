import * as pdfjs from 'pdfjs-dist';
pdfjs.GlobalWorkerOptions.workerSrc = 'pdf.worker.js';
window.pdfText = async (b64) => {
  const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), isEvalSupported: false }).promise; const out = [];
  for (let i = 1; i <= Math.min(doc.numPages, 1000); i++) { const c = await (await doc.getPage(i)).getTextContent(); out.push(`[page ${i}]\n${c.items.map((t) => (t.str ?? '') + (t.hasEOL ? '\n' : '')).join('')}`); }
  return out.join('\n\n');
};
