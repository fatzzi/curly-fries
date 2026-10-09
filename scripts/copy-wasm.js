// Copies browser runtime files into public/ so the web build serves them from the site root:
//  - the sql.js WebAssembly binary (the database, see src/db/client.web.ts)
//  - pdf.js (the in-app PDF viewer, see src/features/files/PdfViewer.web.tsx)
// Run before `expo export` / `expo start --web`. Bundled locally so nothing loads from a third party.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pub = path.join(root, 'public');

const copies = [
  ['node_modules/sql.js/dist/sql-wasm-browser.wasm', 'sql-wasm-browser.wasm'],
  ['node_modules/pdfjs-dist/build/pdf.min.js', 'pdfjs/pdf.min.js'],
  ['node_modules/pdfjs-dist/build/pdf.worker.min.js', 'pdfjs/pdf.worker.min.js'],
];

for (const [from, to] of copies) {
  const src = path.join(root, from);
  if (!fs.existsSync(src)) {
    console.error(`${from} is missing. Run \`npm install\` first.`);
    process.exit(1);
  }
  const dest = path.join(pub, to);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  console.log(`Copied ${to} to public/`);
}
