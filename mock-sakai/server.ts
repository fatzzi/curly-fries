import { serve } from '@hono/node-server';

import { createMockApp } from './app';

// Usage: npm run mock [-- --slow=1500] [-- --expired]
const args = process.argv.slice(2);
const slow = args.find((a) => a.startsWith('--slow'));
const slowMs = slow ? Number(slow.split('=')[1] ?? 1500) : 0;
const port = Number(process.env.PORT ?? 8787);

const { app } = createMockApp({ slowMs, expired: args.includes('--expired') });

serve({ fetch: app.fetch, port }, () => {
  console.log(`Mock Sakai listening on http://localhost:${port}  (login: demo / demo)`);
  if (slowMs) console.log(`  slow mode: ${slowMs} ms per request`);
  console.log('  POST /__mock/expire and /__mock/restore toggle the expired-session mode');
});
