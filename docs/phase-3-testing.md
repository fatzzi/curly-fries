# Phase 3: testing against lms.iba.edu.pk

Phase 3 is verified by unit tests against the in-process mock server (client, cookies, auth service, probe, redaction: 129 tests). **Nothing in the native layer has run on a real device yet**, and none of the Sakai response shapes have been checked against IBA. This guide is how we close that gap.

## 1. Get a development build on your phone (Android)

The app uses native modules (SecureStore, WebView, SQLite, cookie manager), so Expo Go can't run it. You need a development build. EAS builds it in the cloud, with no Android SDK needed on your PC.

```bash
npx eas-cli login          # free Expo account (create one at expo.dev)
npx eas-cli init           # links this project to your account
npx eas-cli build --profile development --platform android
```

When the build finishes, open the link on your phone, install the APK (allow "install unknown apps" for your browser), then on your PC:

```bash
npm start
```

Open the Curly Fries dev app on your phone and connect to the dev server (same Wi-Fi, or scan the QR code).

iOS needs an Apple Developer account (TestFlight) or a Mac with Xcode, so Android is the quickest path.

## 2. What to try

1. **Welcome → Try demo mode.** Settings should show "Demo mode"; Exit demo mode returns to the welcome screen.
2. **Connect my university.** The address is prefilled from `.env.local` (`https://lms.iba.edu.pk`). Tap **Test connection**. It should say "Connected" and "Username and password sign-in is available".
3. **Continue → sign in** with your IBA username and password. Leave "Stay signed in" **off** the first time.
4. Settings → **Account** should show your name. Then Settings → **Developer tools → Run capability probe**.
5. Close and reopen the app: you should still be signed in. (The IBA session expires quickly, so it may ask you to sign in again; that's expected.)
6. Try **Sign in with browser** as well and tell me whether it worked.

## 3. What to send me

From **Developer tools** (with "Hide personal details" left on):

- A screenshot of the **probe results** list.
- The **/direct/describe** output (tap the row or "Fetch /direct/describe", then Share). It will be saved to `docs/iba-sakai-describe.md`.
- For each probe row that shows ✗ or odd item counts, and at least these: **Sites**, **Files (Resources)**, **Assignments (site)**, **Calendar (site)**, **Files (Lessons)**: tap the row and Share the raw response.
- Anything on screen that looks wrong: error messages, sign-in problems, a crash.

The redaction masks names, emails and user ids but keeps structure. Skim what you share anyway; course names and file names are not masked.

## 4. Known unknowns

See [sakai-assumptions.md](sakai-assumptions.md). The main risks: cookie persistence across restarts (session cookies may not survive), the direct login response, WebView cookie sharing on iOS, and every JSON shape.
