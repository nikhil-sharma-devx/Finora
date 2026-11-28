// Copies the pdf.js build (UMD, version pinned in package.json) into assets/pdfjs/ as .txt files,
// so the app ships it as a plain asset and loads it into a WebView only when a PDF is imported.
// Run after upgrading pdfjs-dist: node scripts/vendor-pdfjs.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'node_modules', 'pdfjs-dist', 'build');
const to = path.join(root, 'assets', 'pdfjs');
fs.mkdirSync(to, { recursive: true });
for (const file of ['pdf.min.js', 'pdf.worker.min.js']) {
  fs.copyFileSync(path.join(from, file), path.join(to, `${file}.txt`));
  console.log('copied', file, `${Math.round(fs.statSync(path.join(to, `${file}.txt`)).size / 1024)} KB`);
}
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'pdfjs-dist', 'package.json'), 'utf8'));
fs.writeFileSync(path.join(to, 'VERSION'), `pdfjs-dist ${version}\n`);
