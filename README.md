# Curly Fries 🍟

An open-source mobile app (iOS + Android) that syncs a student's **Sakai LMS**: courses, lecture files and deadlines, with offline reading and deadline reminders.

> **Unofficial.** Curly Fries is not affiliated with, endorsed by, or sponsored by Sakai/Apereo or any university. Use it in line with your university's IT policies.

> **Status:** Phase 1 (scaffold). The app shows placeholder tabs only. See [docs/phase-1-plan.md](docs/phase-1-plan.md).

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

## License

MIT, see [LICENSE](LICENSE).
