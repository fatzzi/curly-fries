# Security and privacy

Curly Fries is an **unofficial** client. It is not affiliated with Sakai, Apereo or any university. Use it in line with your university's IT policies.

## Data flow

- **No analytics, no tracking, no accounts with us.** Nothing is sent to the project's authors.
- **Android / iOS app:** talks directly to your university's Sakai server over HTTPS. Data is stored on the phone; the session and any saved password are in the OS secure storage (Keychain / Keystore).
- **Web app (iPhone):** requests go through a small pass-through Worker that **you** deploy on **your own** Cloudflare account (see `docs/web-deploy.md`). Your Sakai session cookie passes through it on every request, and your password passes through it once at sign-in. It stores and logs nothing, and it can only reach the Sakai origins you list in `ALLOWED_ORIGINS`. Data is stored in the browser (IndexedDB); the session and any saved password are AES-GCM encrypted there with a non-extractable key. That protects against someone reading the browser's files; it does **not** protect against malicious script running on the page or someone using your unlocked browser, so "stay signed in" is off by default on the web.
- **Calendar export (web):** "Add to Calendar" opens a link to the same Worker's `/ics` route with the generated `.ics` (deadline titles, course names, due times) compressed into the link itself; the Worker only turns it back into a `text/calendar` response so Safari offers to import it. It stores and logs nothing, and refuses links opened from other websites. Because the data is in the link, it can end up in that browser tab's history.

## Reporting a vulnerability

Please open a private security advisory on the GitHub repository (Security tab → "Report a vulnerability") rather than a public issue. This is a personal open-source project, so responses are best-effort.
