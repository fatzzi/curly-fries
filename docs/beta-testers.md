# Beta testers: start here 🍟

Thanks for trying Curly Fries! It's an unofficial, open-source app that syncs your university's **Sakai LMS** (courses, lecture files, announcements, deadlines) with offline reading.

**Where it's been tested:** sign-in and sync are verified against IBA's real Sakai (`https://lms.iba.edu.pk`) through the iPhone web app. The Android app builds but has not been run on a physical device yet. Other universities' Sakai installs are untested, and that is exactly the feedback I'm after.

**Not built yet:** deadline reminders.

## Choose your path

### Android (APK)

1. Download the APK from the [latest release](https://github.com/fatzzi/curly-fries/releases/latest) on your phone.
2. Open it. Android will ask you to allow installs from this source ("install unknown apps"); allow it for your browser or file manager.
3. Open Curly Fries and enter your university's Sakai address, then sign in with your normal LMS login.
4. Pull down on the dashboard to sync.

If it won't install or crashes on launch, that's a useful bug report. Please tell me your phone model and Android version.

### iPhone (web app, needs a one-time setup, about 15 minutes)

Browsers can't call Sakai directly, so the iPhone version goes through a tiny relay that you deploy on your own free Cloudflare account. It stores nothing and only reaches the university address you allow.

Follow [docs/web-deploy.md](web-deploy.md), then open your address in **Safari** → **Share** → **Add to Home Screen**. You'll need Node 20+ on a computer.

### Just look around (no login)

Use the app's demo mode to explore with fake data.

## Privacy

No analytics, no trackers, no accounts with us. Android talks straight to your university's Sakai and keeps data on the phone. Details in [SECURITY.md](../SECURITY.md). Curly Fries is **unofficial**; use it in line with your university's IT policies.

## What I'd love to hear

- How does it **feel** to use day to day? Fast, clunky, confusing, satisfying?
- Where did setup lose you?
- Did sign-in and sync work with your university's Sakai?
- What's the one thing you'd want next?

## Reporting bugs

Email **fatima.kaleem2006@gmail.com** or [open a GitHub issue](https://github.com/fatzzi/curly-fries/issues). Please include:

- Android or iPhone, plus phone model and OS version
- What you did, what you expected, what happened (a screenshot helps)
- Your university (no passwords or session cookies, ever)

Known limits: Android not yet tested on a device; iPhone needs the Cloudflare setup; reminders aren't built yet.
