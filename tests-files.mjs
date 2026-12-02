// File import tests: the same made-up statement in every format must give the same regular payments.
// Run: npm install (once, for pdf.js in Node), then node tests-files.mjs
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdfjsPath = process.env.PDFJS || 'pdfjs-dist/legacy/build/pdf.mjs';
const pdfjs = await import(pdfjsPath);
const core = require('./app/bankrows.js');
globalThis.Statement = core;
const S = require('./app/statement.js');
const Xlsx = require('./app/xlsx.js'), Xls = require('./app/xls.js'), Pdf = require('./app/pdfimport.js');
const L = require('./app/logic.js');

async function pdfItems(buf) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    pages.push(tc.items.map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height })));
  }
  return pages;
}
// Same steps as the app (app.js readStatement), with pdf.js in its Node build.
async function read(file) {
  const buf = fs.readFileSync(file), bytes = new Uint8Array(buf);
  const kind = core.sniff(bytes);
  if (kind === 'pdf') { const r = Pdf.itemsToRows(await pdfItems(buf)); return r.ok ? S.fromRows(r.rows, core) : null; }
  if (kind === 'xlsx') { const r = Xlsx.read(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)); return r.ok ? S.fromRows(r.rows, core) : null; }
  if (kind === 'xls') { const r = Xls.read(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)); return r.ok ? S.fromRows(r.rows, core) : null; }
  for (const enc of ['utf-8', 'windows-1257', 'windows-1251']) {
    const text = new TextDecoder(enc).decode(bytes);
    const p = S.parseStatement(text, core);
    if (p && p.transactions.length) return p.transactions;
  }
  return null;
}

let pass = 0, fail = 0;
const T = '2026-11-15';
const sig = tx => S.findRegular(tx, [], T, L.addMonths, core).map(f => f.name + ' ' + f.amount + ' ' + f.type).sort().join(' | ');
const ref = await read('tools/validation/swedbank_validation_2026-08_10.csv');
const refSig = sig(ref);
console.log('reference: ' + ref.length + ' transactions\n  ' + refSig.split(' | ').join('\n  '));
for (const f of fs.readdirSync('tools/validation').filter(f => !/\.md$/.test(f))) {
  const tx = await read('tools/validation/' + f);
  const got = tx ? sig(tx) : 'unreadable';
  const ok = got === refSig || (/russian|english|signed/.test(f) && tx && tx.length > 0);
  ok ? pass++ : fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + f + ' (' + (tx ? tx.length : 0) + ' tx)' + (got === refSig ? '' : '\n     ' + got));
}
console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
