# Phase 1: plan & scaffold

## Folder structure

Matches the spec, with these concrete additions:

```
app/
  _layout.tsx            # providers (QueryClient, SafeArea, gestures) + root Stack
  (auth)/welcome.tsx     # placeholder (modal)
  (tabs)/                # index (Home), courses, calendar, settings
  course/[siteId]/       # empty, filled in Phase 6
src/
  sakai/{auth,endpoints}/  db/  sync/  notifications/  features/   # empty, with .gitkeep
  components/            # ScreenPlaceholder for now
  theme/                 # colors.js (+ .d.ts), index.ts (useThemeColors, spacing)
  lib/
mock-sakai/              # empty until Phase 2
__tests__/
```

`@/*` maps to `src/*` (tsconfig + Jest).

## Stack changes and decisions

| Item                         | Decision                                                                                                                                                                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Expo SDK                     | 57 (what `create-expo-app` ships today), React Native 0.86, React 19.2, TypeScript 6                                                                                                         |
| NativeWind                   | **v4.2.7 (stable)** with Tailwind 3. v5 is only a release candidate, so we revisit it later.                                                                                                 |
| Theme colors in plain JS     | `colors.js` is read by `tailwind.config.js`, which can't import TS. Types come from `colors.d.ts`.                                                                                           |
| `react-dom` pinned to 19.2.3 | Otherwise npm resolves 19.3.0 and conflicts with React 19.2.3.                                                                                                                               |
| `babel-preset-expo` explicit | Not hoisted automatically; Jest and Babel couldn't find it.                                                                                                                                  |
| RNTL v14                     | `render` is async (`await render(...)`).                                                                                                                                                     |
| Native libs deferred         | SQLite/Drizzle, SecureStore, WebView, cookies, FileSystem, PDF, notifications and background tasks are installed in the phase that uses them, so each phase's native build stays reviewable. |
| `mock` script                | Stub that prints a message until Phase 2.                                                                                                                                                    |

## Not done yet (by design)

- `eas.json`, release workflow, app icon/splash (Phase 8). The icon and splash are still Expo template placeholders.
- Maestro E2E (Phase 8).
- CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, issue/PR templates (Phase 8).
