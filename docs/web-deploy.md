# Deploy the web app (iPhone) to your own Cloudflare account

Curly Fries on iPhone is an installable web app. It is served by a small Cloudflare Worker that you deploy to **your own free Cloudflare account**. The same Worker also relays requests to your university's Sakai server, because browsers are not allowed to call it directly.

**Cost:** free. The Workers free plan allows 100,000 proxied requests per day (a full sync is roughly 50), and serving the app's files is free and unlimited.

## What the Worker can and cannot see

- It forwards your requests to the Sakai server(s) listed in `ALLOWED_ORIGINS` and nothing else. It is not an open proxy.
- Your Sakai session cookie passes through it on every request. It stores nothing and logs nothing, but it is code running on your Cloudflare account, so you are trusting your own deployment. If you type your password into the app, it passes through the Worker once, over HTTPS, to Sakai.
- Follow your university's IT policy about using the LMS through third-party tools.

## One-time setup

1. Create a free account at <https://dash.cloudflare.com/sign-up>.
2. In this project folder:

   ```bash
   npm install
   npx wrangler login        # opens a browser to authorise Wrangler on your account
   ```

3. Open `wrangler.jsonc` and set `ALLOWED_ORIGINS` to your university's Sakai address (it is `https://lms.iba.edu.pk` by default). Use several origins separated by commas if needed.

## Deploy (and redeploy after every change)

```bash
npm run deploy:web
```

This builds the web app into `dist/` and uploads it. Wrangler prints your address, something like `https://curly-fries.<your-name>.workers.dev`.

## Install on your iPhone

1. Open that address in **Safari** (it must be Safari, or another browser on iOS 16.4+).
2. Tap **Share** → **Add to Home Screen**.
3. Open Curly Fries from the new home-screen icon. It runs full screen and opens offline once it has loaded.

## Try it locally first (optional)

```bash
npm run mock              # fake Sakai on http://localhost:8787 (login demo / demo)
npm run web:preview       # builds the site and serves it with the Worker on http://localhost:8788
```

For the local mock, create a `.dev.vars` file next to `wrangler.jsonc`:

```
ALLOWED_ORIGINS=http://localhost:8787
ALLOW_INSECURE_LOCAL=1
```

and use the e2e build (`npm run e2e` builds one) if you want the app to accept an `http://localhost` address, which release builds refuse.

## Tests

`npm run e2e` runs 9 browser tests on desktop Chromium and on WebKit with an iPhone profile (the engine behind iPhone Safari): demo mode, sign-in through the Worker to the mock Sakai, session restore after reload, wrong password, expiry, and offline start.

## Known limits of the iPhone web version

- **No background sync and no scheduled notifications.** iOS does not let web apps do either. Data refreshes when you open the app. Deadline reminders will come from exporting deadlines to the iOS Calendar (planned), not from notifications.
- **Password-only login.** Universities that require single sign-on or multi-factor login through another website cannot be used from the web version. Use the Android app for those.
- **Storage can be cleared by iOS** if the app is not used for a long time. Installing it to the Home Screen and opening it regularly avoids that; everything can be re-synced from Sakai.
- Updating means redeploying; installed copies pick up the new version the next time they open online.
