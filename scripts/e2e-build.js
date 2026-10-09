// Builds the web app for the Playwright end-to-end tests into dist-e2e/.
// This build (only) may talk to the local mock Sakai server over plain http.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
const run = (cmd, args, env = {}) => {
  const r = spawnSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

run('node', ['scripts/copy-wasm.js']);
run('npx', ['expo', 'export', '--platform', 'web', '--output-dir', 'dist-e2e', '--clear'], {
  EXPO_PUBLIC_ALLOW_LOCAL_HTTP: '1',
  // The e2e tests type the mock's address themselves.
  EXPO_PUBLIC_DEFAULT_SAKAI_URL: '',
});
