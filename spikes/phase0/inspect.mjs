// Prints the facts the spike needs from a PDF.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
const f = process.argv[2];
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(f)), verbosity: 0 }).promise;
const outline = await doc.getOutline();
const count = o => (o ?? []).reduce((n, i) => n + 1 + count(i.items), 0);
console.log('pages', doc.numPages, 'outline items', count(outline));
console.log(execFileSync('pdfinfo', [f], { encoding: 'utf8' }).split('\n').filter(l => /Tagged|Page size/.test(l)).join('\n'));
console.log(execFileSync('pdfinfo', ['-custom', f], { encoding: 'utf8' }).split('\n').filter(l => /Docs/.test(l)).join('\n'));
console.log(execFileSync('pdffonts', [f], { encoding: 'utf8' }));
