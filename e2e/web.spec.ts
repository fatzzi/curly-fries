import { expect, test, type Page } from '@playwright/test';

const MOCK = 'http://localhost:8787';

/** Collects page errors so a test can assert the app never crashed in the browser. */
function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // Sync asks every course for optional tools (e.g. Lessons); Sakai answers 404 where a tool is
    // missing and the browser logs that. The app treats it as "no data", so it is not an error here.
    if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(m.text());
  });
  return errors;
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function signInToMock(page: Page) {
  await page.goto('/');
  await button(page, 'Connect my university').click();
  await page.getByLabel('Sakai address').fill(MOCK);
  await button(page, 'Test connection').click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByText('Username and password sign-in is available.')).toBeVisible();
  await button(page, 'Continue').click();
  await page.getByLabel('Username').fill('demo');
  await page.getByLabel('Password').fill('demo');
  await button(page, 'Sign in').click();
  await expect(tab(page, 'Settings')).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__mock/restore`);
});

test('boots to the welcome screen without errors', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Curly Fries' })).toBeVisible();
  await expect(button(page, 'Connect my university')).toBeVisible();
  await expect(button(page, 'Try demo mode')).toBeVisible();
  expect(errors).toEqual([]);
});

test('serves the PWA metadata', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ display: 'standalone', name: 'Curly Fries' });
  for (const icon of manifest.icons) {
    expect((await request.get(icon.src)).status()).toBe(200);
  }
});

test('shows the Add to Home Screen hint on iPhone Safari only', async ({ page, browserName }) => {
  await page.goto('/');
  const hint = page.getByText('Install on your iPhone');
  if (browserName === 'webkit') await expect(hint).toBeVisible();
  else await expect(hint).toHaveCount(0);
});

test('demo mode works, survives a reload, and can be exited', async ({ page }) => {
  const errors = trackErrors(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto('/');
  await button(page, 'Try demo mode').click();
  await expect(tab(page, 'Settings')).toBeVisible();

  await tab(page, 'Settings').click();
  await expect(page.getByText('Demo mode', { exact: true })).toBeVisible();

  await page.waitForTimeout(500); // writes are saved to IndexedDB ~200 ms after the last change
  await page.reload(); // data and mode are restored from IndexedDB
  await expect(tab(page, 'Settings')).toBeVisible();

  await tab(page, 'Settings').click();
  await button(page, 'Exit demo mode').click();
  await expect(button(page, 'Try demo mode')).toBeVisible();
  expect(errors).toEqual([]);
});

test('syncs right after sign-in and shows what was synced on Home', async ({ page }) => {
  const errors = trackErrors(page);
  await signInToMock(page);
  await tab(page, 'Home').click();
  await expect(page.getByText(/^Synced /)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Assignment 2: Trees')).toBeVisible();
  expect(errors).toEqual([]);
});

test('dashboard: groups, mark done with undo, and your own deadline', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await button(page, 'Try demo mode').click();
  // Which groups exist depends on the time of day the test runs; demo data always has "Later".
  await expect(page.getByRole('heading', { name: /^Later · \d+$/ })).toBeVisible();

  const title = 'Assignment 2: Trees';
  await expect(page.getByText(title)).toBeVisible();
  await page.getByRole('button', { name: `Mark ${title} done` }).click();
  await expect(page.getByText(`Marked “${title}” done`)).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();

  await button(page, 'Add your own deadline').click();
  await page.getByLabel('Title').fill('Print notes');
  await button(page, 'Save deadline').click();
  await expect(page.getByText('Print notes')).toBeVisible();

  await page.getByText('Print notes').click();
  await expect(button(page, 'Delete deadline')).toBeVisible();
  expect(errors).toEqual([]);
});

test('calendar tab shows the month; calendar export is hidden on the web for now', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await button(page, 'Try demo mode').click();
  await tab(page, 'Calendar').click();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeVisible();
  await expect(page.getByRole('button', { name: /upcoming to Calendar$/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('courses: browse folders and read a PDF in the viewer (demo)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await button(page, 'Try demo mode').click();
  await tab(page, 'Courses').click();
  await page.getByRole('button', { name: /Data Structures/ }).click();
  await page.getByRole('button', { name: 'Folder Lectures' }).click();
  await page.getByRole('button', { name: 'Folder Week 1' }).click();
  await page.getByRole('button', { name: /^File Intro slides\.pdf/ }).click();
  await expect(page.getByText('Page 1 of 2')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel('PDF pages').locator('canvas').first()).toBeVisible();

  // Back in the course, the file now shows as downloaded.
  await page.goBack();
  await expect(
    page.getByRole('button', { name: /^File Intro slides\.pdf.*downloaded/ }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('downloads a course file through the proxy when signed in', async ({ page }) => {
  const errors = trackErrors(page);
  await signInToMock(page);
  await tab(page, 'Home').click();
  await expect(page.getByText(/^Synced /)).toBeVisible({ timeout: 15_000 });
  await tab(page, 'Courses').click();
  await page.getByRole('button', { name: /Data Structures/ }).click();
  await page.getByRole('button', { name: /^File Course outline\.pdf/ }).click();
  await expect(page.getByText(/^Page 1 of \d+$/)).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('signs in through the proxy, restores the session after a reload, and probes the server', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await signInToMock(page);

  await tab(page, 'Settings').click();
  await expect(page.getByText('Demo Student')).toBeVisible();
  await expect(page.getByText('Signed in', { exact: true })).toBeVisible();

  // Sign-in starts a sync and a capability probe; let both finish so the reload doesn't abort them.
  await expect(page.getByText(/^Synced /).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
  // New page load: the session cookie comes back from the encrypted store, not from a password.
  await page.reload();
  await tab(page, 'Settings').click();
  await expect(page.getByText('Demo Student')).toBeVisible();

  await button(page, 'Open developer tools').click();
  await button(page, 'Run capability probe').click();
  await expect(page.getByRole('button', { name: 'Sites: works' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Files (Resources): works' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('rejects a wrong password with a clear message', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Connect my university').click();
  await page.getByLabel('Sakai address').fill(MOCK);
  await button(page, 'Test connection').click();
  await button(page, 'Continue').click();
  await page.getByLabel('Username').fill('demo');
  await page.getByLabel('Password').fill('wrong');
  await button(page, 'Sign in').click();
  await expect(page.getByText('Incorrect username or password.')).toBeVisible();
  await expect(button(page, 'Sign in with browser')).toHaveCount(0); // not offered on the web
});

test('refuses an address that is not https (outside the local mock)', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Connect my university').click();
  await page.getByLabel('Sakai address').fill('http://lms.example.edu');
  await button(page, 'Test connection').click();
  await expect(page.getByText('Only secure https:// addresses are supported.')).toBeVisible();
});

test('a server-side session expiry shows the banner but keeps the app usable', async ({
  page,
  request,
}) => {
  await signInToMock(page);
  await request.post(`${MOCK}/__mock/expire`);
  await page.reload();

  await expect(page.getByText('Your session expired. Tap to sign in again.')).toBeVisible();
  await tab(page, 'Settings').click();
  await expect(page.getByText('Session expired', { exact: true })).toBeVisible();
  await expect(button(page, 'Sign in again')).toBeVisible();
});

test('opens offline once it has been loaded (service worker)', async ({ page, context }) => {
  await page.goto('/');
  await expect(button(page, 'Try demo mode')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload(); // now controlled by the worker
  // Wait until the worker has cached the app bundle and the database engine, then go offline.
  await page.waitForFunction(async () => {
    const names = (await (await caches.open('curly-fries-v1')).keys()).map(
      (r) => new URL(r.url).pathname,
    );
    return (
      names.some((p) => p.startsWith('/_expo/static/js/')) &&
      names.includes('/sql-wasm-browser.wasm')
    );
  });
  await context.setOffline(true);
  await page.reload();
  await expect(button(page, 'Try demo mode')).toBeVisible();
  await context.setOffline(false);
});
