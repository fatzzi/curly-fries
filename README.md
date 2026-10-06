# Curly Fries 🍟

An open-source mobile app (iOS + Android) that syncs a student's **Sakai LMS**: courses, lecture files and deadlines, with offline reading and deadline reminders.

> **Unofficial.** Curly Fries is not affiliated with, endorsed by, or sponsored by Sakai/Apereo or any university. Use it in line with your university's IT policies.

> **Status:** Phase 3 (auth). Onboarding, direct and browser login, secure session storage, silent re-login, capability probe and a debug screen exist; tabs are still placeholders. Not yet verified on a device or against a real Sakai server: see [docs/phase-3-testing.md](docs/phase-3-testing.md) and [docs/sakai-assumptions.md](docs/sakai-assumptions.md).

## Privacy

No backend, no analytics, no trackers. Nothing leaves your device except requests to your own Sakai server.

## Stack

Expo (SDK 57) · React Native · TypeScript (strict) · Expo Router · NativeWind · TanStack Query · Zustand · zod · date-fns. SQLite/Drizzle, SecureStore, WebView login and notifications arrive in later phases.

## Development

Requires Node 20+ (tested on 24).

```bash
npm install
npm run lint
npm run typecheck
npm test
```

This app needs native modules, so it runs as an Expo **development build**, not Expo Go. There are no committed `ios/` or `android/` folders (Continuous Native Generation).

```bash
npx expo run:android   # needs Android Studio + an emulator or device
npx expo run:ios       # macOS + Xcode only
npm start              # start Metro for an installed dev build
```

## Mock Sakai server

A local fake Sakai 11 (`/direct` API) for development and tests:

```bash
npm run mock                  # http://localhost:8787, login demo / demo
npm run mock -- --slow=1500   # add latency to every response
npm run mock -- --expired     # start with an expired session (HTML instead of JSON)
```

While it runs, `POST /__mock/expire` and `POST /__mock/restore` toggle session expiry. Fixtures live in `mock-sakai/fixtures.ts` and are generated relative to the current time; demo mode loads the same data into the app's database.

## Database migrations

Schema lives in `src/db/schema.ts`. After changing it, run `npx drizzle-kit generate` and commit the new files in `drizzle/`.

## License

MIT, see [LICENSE](LICENSE).
