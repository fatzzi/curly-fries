# Testing against lms.iba.edu.pk

What is verified so far:

- **Automated, against a fake Sakai (the mock server):** the HTTP client, login, session restore, expiry and silent re-login, the capability probe, the database, the Cloudflare Worker proxy, and the whole web app in real browsers (Chromium and WebKit with an iPhone profile). 163 unit tests plus 18 browser tests.
- **Not verified:** anything against the real IBA server, the Sakai JSON shapes (see [sakai-assumptions.md](sakai-assumptions.md)), the Android native build on a device, and the real iPhone Safari.

This guide closes that gap. **iPhone first** (your main device), Android second.

## A. iPhone (web app)

1. Deploy the web app: follow [web-deploy.md](web-deploy.md) (Cloudflare account, `npx wrangler login`, `npm run deploy:web`).
2. Open the printed address in Safari, **Share → Add to Home Screen**, and launch it from the icon.
3. Try, in order:
   1. **Try demo mode.** Settings should say "Demo mode". Close the app fully and reopen it: it should still be in demo mode. **Exit demo mode.**
   2. **Connect my university.** The address is prefilled with `https://lms.iba.edu.pk` if you built it with your `.env.local`; otherwise type it. Tap **Test connection**. Expected: "Connected" and "Username and password sign-in is available."
   3. **Continue**, sign in with your IBA username and password. Leave "Stay signed in" **off** the first time.
   4. Settings → Account should show your name.
   5. Close and reopen the app. The IBA session expires quickly, so it may show "Your session expired"; that is expected. Tap it and sign in again.
4. Settings → **Developer tools → Run capability probe.**

### What to send me

From Developer tools (leave **Hide personal details** on):

- A screenshot of the **probe results** list.
- The **/direct/describe** output: tap "Fetch /direct/describe", then **Share** (on iPhone this opens the share sheet; pick Notes or Messages to yourself and paste it to me). It will be saved to `docs/iba-sakai-describe.md`.
- For every probe row with ✗ or an odd item count, and at least these: **Sites**, **Files (Resources)**, **Assignments (site)**, **Calendar (site)**, **Files (Lessons)**: tap the row and Share the raw response.
- Anything that looks wrong: error messages, sign-in problems, the app showing a blank screen.

The redaction masks names, emails and user ids but keeps structure. Skim what you share: course and file names are not masked.

### What a failure probably means

| You see                                                    | Likely cause                                                                                                                                                |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Could not reach the server" on Test connection            | The Worker can't reach IBA (IBA may block Cloudflare's addresses), or `ALLOWED_ORIGINS` in `wrangler.jsonc` doesn't exactly match `https://lms.iba.edu.pk`. |
| Test connection says "Reached the server", not "Connected" | IBA answered, but not with the Sakai JSON we expect. Send me the Developer tools output.                                                                    |
| "This server does not support in-app password login"       | `POST /direct/session` isn't enabled on IBA. Tell me; browser login is not available on the web version, so we'd need another approach.                     |
| Incorrect username or password, but you're sure            | Same message for any 401/403. Try logging in at lms.iba.edu.pk in Safari first.                                                                             |

## B. Android (native app)

The Android app has extra features the web version can't have (browser/single-sign-on login, background sync, scheduled notifications). It needs a development build, which EAS builds in the cloud:

```bash
npx eas-cli login          # free Expo account (expo.dev)
npx eas-cli init           # links this project to your account
npx eas-cli build --profile development --platform android
```

Install the APK on your phone (allow "install unknown apps" for your browser), then on your PC run `npm start` and open the app. Go through the same steps as above, and also try **Sign in with browser**. Send the same Developer tools output, tagged "Android", so I can compare it with the iPhone results.

## Known unknowns

See [sakai-assumptions.md](sakai-assumptions.md). The main risks: IBA blocking or rate-limiting the proxy's addresses, session expiry being very short, and every JSON shape.
