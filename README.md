# Curly Fries 🍟

An open-source app that syncs a student's **Sakai LMS**: courses, lecture files and deadlines, with offline reading and deadline reminders. One codebase, three targets:

| Target            | How you get it                                                                  | Status                                                                                 |
| ----------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **iPhone**        | Installable web app (PWA): Safari → Add to Home Screen. Free, no Apple account. | Beta. Sign-in and sync verified against IBA's real Sakai (`lms.iba.edu.pk`) through the web app; browser tests pass. Other universities' Sakai installs are untested. |
| **Android**       | Native app (development build / APK).                                           | Beta. Builds an APK; not yet run on a physical device, so expect rough edges.          |
| **iOS App Store** | Same code via `eas build -p ios`. Needs a paid Apple Developer account.         | Not started.                                                                           |

> **Unofficial.** Curly Fries is not affiliated with, endorsed by, or sponsored by Sakai/Apereo or any university. Use it in line with your university's IT policies.

> **Status (beta):** sign-in and sync are verified against IBA's real Sakai through the iPhone web app. Sync pulls courses, deadlines, file listings and announcements into the local database (on open, on return to the app, pull-to-refresh, and hourly in the background on Android). The dashboard (grouped deadlines, swipe to mark done, your own deadlines, announcements) and the Calendar tab (month view; export to your calendar on Android only for now) are done. Courses have folder browsing, search, "new" badges, colours and hiding; files download for offline use (one at a time or a whole folder, cancellable), PDFs open in a built-in viewer in the web app, and other files open in another app. Search covers files, deadlines and announcements. Reminders come next. What is verified about Sakai: [docs/sakai-assumptions.md](docs/sakai-assumptions.md).

## Screenshots

Real screens from the iPhone web app, synced from IBA's Sakai.

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/home.png" width="180" alt="Home: deadlines grouped by Today and This week"><br><sub><b>Home</b><br>Deadlines by urgency, swipe to mark done</sub></td>
    <td align="center"><img src="docs/screenshots/announcements.png" width="180" alt="Home: new announcements across courses"><br><sub><b>Announcements</b><br>New ones highlighted</sub></td>
    <td align="center"><img src="docs/screenshots/courses.png" width="180" alt="Courses list with due badges"><br><sub><b>Courses</b><br>Colours and "due" badges</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/calendar.png" width="180" alt="Month calendar with deadline dots"><br><sub><b>Calendar</b><br>Month view with the day's items</sub></td>
    <td align="center"><img src="docs/screenshots/marks.png" width="180" alt="Marks per course with raw total"><br><sub><b>Marks</b><br>Graded items and raw totals per course</sub></td>
    <td align="center"><img src="docs/screenshots/new-deadline.png" width="180" alt="Add your own deadline"><br><sub><b>Your own deadlines</b><br>Add a deadline for any course</sub></td>
  </tr>
</table>

## Beta testers

Want to try it? Start here: **[docs/beta-testers.md](docs/beta-testers.md)**. Download the APK from the [latest release](https://github.com/fatzzi/curly-fries/releases/latest). Bugs and feedback: fatima.kaleem2006@gmail.com or [open an issue](https://github.com/fatzzi/curly-fries/issues).

## Privacy

No analytics, no trackers, no accounts with us. See [SECURITY.md](SECURITY.md) for exactly what goes where.

- **Android / iOS apps:** talk straight to your university's Sakai server; data stays on the phone.
- **iPhone web app:** browsers can't call Sakai directly, so requests pass through a tiny Cloudflare Worker that **you** deploy on your own free account. It is restricted to your university's address and stores nothing.

## Stack

Expo (SDK 57) · React Native (+ react-native-web) · TypeScript (strict) · Expo Router · NativeWind · TanStack Query · Zustand · Drizzle ORM on SQLite (expo-sqlite natively, sql.js in the browser) · zod · date-fns · Cloudflare Workers · Jest · Playwright.

## Development

Requires Node 20+ (tested on 24).

```bash
npm install
npm run lint
npm run typecheck
npm test              # unit tests
npm run e2e           # browser tests (Chromium + iPhone WebKit); first run: npx playwright install chromium webkit
```

### Web (iPhone)

```bash
npm run web           # dev server in your browser (Sakai calls need the proxy, see docs/web-deploy.md)
npm run web:preview   # build and serve the site + proxy locally on :8788
npm run deploy:web    # publish to your Cloudflare account
```

Deploy guide: [docs/web-deploy.md](docs/web-deploy.md).

### Android

The native app uses native modules, so it runs as an Expo **development build**, not Expo Go (which is no longer on the iOS App Store for SDK 55+ anyway). There are no committed `ios/` or `android/` folders (Continuous Native Generation).

```bash
npx eas-cli build --profile development --platform android   # cloud build, no Android SDK needed
npm start                                                    # then open the installed dev build
```

### Mock Sakai server

A local fake Sakai 11 (`/direct` API) for development and tests:

```bash
npm run mock                  # http://localhost:8787, login demo / demo
npm run mock -- --slow=1500   # add latency to every response
npm run mock -- --expired     # start with an expired session (HTML instead of JSON)
npm run mock -- --no-direct-login   # like IBA: sign-in only works through the portal form
npm run mock -- --no-form-login     # sign-in only works through POST /direct/session
```

While it runs, `POST /__mock/expire` and `POST /__mock/restore` toggle session expiry. Fixtures live in `mock-sakai/fixtures.ts` and are generated relative to the current time; demo mode loads the same data into the app's database.

### Database migrations

Schema lives in `src/db/schema.ts`. After changing it, run `npx drizzle-kit generate` and commit the new files in `drizzle/`.

## License

MIT, see [LICENSE](LICENSE).
