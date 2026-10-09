import { serve } from '@hono/node-server';

import { createMockApp } from './app';

// Usage: npm run mock -- [--slow=1500] [--expired] [--no-direct-login] [--no-form-login]
//   --no-direct-login  POST /direct/session is disabled (like IBA); sign-in must use the portal form
//   --no-form-login    no /portal/xlogin form (only POST /direct/session works)
const args = process.argv.slice(2);
const slow = args.find((a) => a.startsWith('--slow'));
const slowMs = slow ? Number(slow.split('=')[1] ?? 1500) : 0;
const port = Number(process.env.PORT ?? 8787);

const { app } = createMockApp({
  slowMs,
  expired: args.includes('--expired'),
  directLogin: !args.includes('--no-direct-login'),
  formLogin: !args.includes('--no-form-login'),
});

serve({ fetch: app.fetch, port }, () => {
  console.log(`Mock Sakai listening on http://localhost:${port}  (login: demo / demo)`);
  if (slowMs) console.log(`  slow mode: ${slowMs} ms per request`);
  if (args.includes('--no-direct-login')) console.log('  POST /direct/session login disabled');
  if (args.includes('--no-form-login')) console.log('  portal form login disabled');
  console.log('  POST /__mock/expire and /__mock/restore toggle the expired-session mode');
});
