import { test } from 'node:test'; import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { makeFile, toXlsx } from '../../src/main/documents.js';
import { createExtractor, xlsxToText, ext } from '../../src/main/extract.js';

const extract = createExtractor(async () => { throw new Error('no pdf'); });

test('docx: headings, styles, lists, table, code and unicode read back', async () => {
  const md = '# Title\n\nPlain **bold** _it_ "quoted" 🌿.\n\n- one\n- two\n  - nested\n\n1. first\n\n> quote\n\n| A | B |\n|---|---|\n| 1 | x y |\n\n```\ncode_line(a)\n```\n';
  const buf = await makeFile({ filename: 'a.docx', content: md });
  const { text, mime } = await extract('a.docx', buf);
  assert.match(mime, /wordprocessingml/);
  for (const s of ['# Title', 'bold', 'it', 'one', 'two', 'nested', 'first', 'quote', 'x y', 'code_line(a)', '"quoted"', '🌿']) assert.ok(text.includes(s), `missing ${s} in:\n${text}`);
});
test('docx: & < > [ ] read back without markdown backslashes', async () => {
  const { text } = await extract('a.docx', await makeFile({ filename: 'a.docx', content: 'R&D a < b > c [x] {y} | z' }));
  assert.equal(text.trim(), 'R&D a < b > c [x] {y} | z');
});
test('xlsx: values, commas, quotes, unicode, several sheets', async () => {
  const buf = await makeFile({ filename: 'a.xlsx', sheets: [{ name: 'Money', rows: [['Item', 'Cost'], ['a, b', 3.5], ['say "hi"', 0], ['é 🌿 <&>', true], ['', 'after blank']] }, { name: 'Money', rows: [['z']] }] });
  const { text } = await extract('a.xlsx', buf);
  assert.equal(text, '# Sheet: Money\nItem,Cost\n"a, b",3.5\n"say ""hi""",0\né 🌿 <&>,1\n,after blank\n\n# Sheet: Money_\nz');
});
test('xlsx: columns beyond Z keep their place', async () => {
  const row = Array.from({ length: 30 }, (_, i) => `c${i}`);
  assert.equal((await xlsxToText(await toXlsx([{ name: 'w', rows: [row] }]))).split('\n')[1], row.join(','));
});
test('xlsx: a formula is written as a formula', async () => {
  const z = await JSZip.loadAsync(await toXlsx([{ name: 's', rows: [['a'], ['=SUM(A1:A1)']] }]));
  assert.match(await z.file('xl/worksheets/sheet1.xml').async('string'), /<f>SUM\(A1:A1\)<\/f>/);
});
test('xlsx: formula cells are still visible when the file is read back', async () => {
  const { text } = await extract('a.xlsx', await toXlsx([{ name: 's', rows: [['n', 'double'], [2, '=A2*2']] }]));
  assert.match(text, /2,=?A2\*2/, `formula cell came back empty:\n${text}`);
});
test('pptx: titles, bullets and body read back in slide order (more than 9 slides)', async () => {
  const slides = [{ title: 'Cover & <more>', body: 'sub' }, ...Array.from({ length: 10 }, (_, i) => ({ title: `T${i + 2}`, bullets: [`point ${i + 2} 🌿`], notes: 'n' }))];
  const { text } = await extract('a.pptx', await makeFile({ filename: 'a.pptx', slides }));
  const got = text.split('\n\n');
  assert.equal(got.length, 11); assert.equal(got[0], '# Slide 1\nCover & <more>\nsub');
  for (let i = 1; i < 11; i++) assert.equal(got[i], `# Slide ${i + 1}\nT${i + 1}\npoint ${i + 1} 🌿`);
});
test('text formats, missing data and unreadable files', async () => {
  assert.equal((await makeFile({ filename: 'a.csv', content: 'a,b' })).toString(), 'a,b');
  await assert.rejects(makeFile({ filename: 'a.xlsx' }), /sheets/); await assert.rejects(makeFile({ filename: 'a.pptx', slides: [] }), /slides/);
  assert.equal((await extract('n.md', Buffer.from('# hi'))).text, '# hi');
  assert.equal((await extract('a.pdf', Buffer.from('%PDF'))).text, '');
  assert.equal((await extract('a.png', Buffer.from([0, 1]))).mime, 'image/png');
  await assert.rejects(extract('a.bin', Buffer.from([1, 0, 2])), /can't read/);
  assert.equal(ext('A.B.DOCX'), 'docx'); assert.equal(ext('noext'), '');
});
test('program files are refused', async () => {
  for (const f of ['a.exe', 'a.BAT', 'a.ps1', 'a.txt.lnk']) await assert.rejects(makeFile({ filename: f, content: 'x' }), /program/, f);
});
test('program files are refused with a trailing dot or space (Windows drops them, leaving .exe)', async () => {
  for (const f of ['a.exe.', 'a.bat ']) await assert.rejects(makeFile({ filename: f, content: 'x' }), /program/, JSON.stringify(f));
});
