// Copies the sql.js WebAssembly binary into public/ so the web build serves it from the site root
// (the database is loaded by src/db/client.web.ts). Run before `expo export` / `expo start --web`.
const fs = require('node:fs');
const path = require('node:path');

const from = path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm-browser.wasm');
const toDir = path.join(__dirname, '..', 'public');

if (!fs.existsSync(from)) {
  console.error('sql.js is not installed. Run `npm install` first.');
  process.exit(1);
}
fs.mkdirSync(toDir, { recursive: true });
fs.copyFileSync(from, path.join(toDir, 'sql-wasm-browser.wasm'));
console.log('Copied sql-wasm-browser.wasm to public/');
