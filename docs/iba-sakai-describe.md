# What we know about https://lms.iba.edu.pk (observed Oct 2026)

Everything here was read from **public, unauthenticated pages** of IBA's server (`/direct/describe`, `/direct/<name>/describe`, `/portal/xlogin`, and the anonymous `/direct/session/current.json`). Nothing was sent with anyone's credentials. JSON _values_ for logged-in data (dates, nested objects) are still unseen: see [sakai-assumptions.md](sakai-assumptions.md).

## The server

- A real Sakai with the Entity Broker (`/direct`) API, **newer than 11**. Evidence: `java.time.Instant` in the assignment entity, and providers such as `ignite`, `pasystem`, `commons`, `gbng`, `delegated_access`.
- **Session timeout: 1800 s (30 min)** of inactivity (`maxInactiveInterval` in the anonymous session JSON).
- **Two cookies matter**, both `HttpOnly`:
  - `JSESSIONID` (`Secure; SameSite=None`), issued to anonymous visitors on the first request and kept (or replaced) at login;
  - `cookiesession1`, a load-balancer "sticky" cookie set on every response. Requests must send both back.
- **TLS certificate chain is incomplete.** The server presents only its leaf certificate (`*.iba.edu.pk`, issued by "Go Daddy Secure Certificate Authority - G2") and **not the intermediate**. Browsers, iOS and Cloudflare fill the gap automatically; Node, and probably Android's built-in networking, do not (`unable to verify the first certificate`). This is why the iPhone web app works but the native Android app may fail to connect until the intermediate certificate is bundled (see "Open risks").
- Anonymous `GET /direct/session/current.json` returns HTTP 200 JSON with `userId: null`, `userEid: null`, `active: true`, `maxInactiveInterval: 1800`: expiry detection by "no userId" is correct. Anonymous `/direct/describe` is HTML.

## Login

- `/portal/xlogin` serves the standard Sakai form (no CSRF token):

  ```html
  <form id="Mrphs-xlogin" method="post" action="https://lms.iba.edu.pk/portal/relogin">
    <input name="eid" type="text" /> <input name="pw" type="password" />
    <input name="submit" type="submit" value="Log in" />
  </form>
  ```

- **The app signs in the way a browser does:** GET `/portal/xlogin`, parse the form, POST `eid`, `pw`, `submit=Log in` to its action, follow the redirects, then confirm with `/direct/session/current.json`. `POST /direct/session` (documented by the session provider) is kept only as a fallback; the first attempt to use it on IBA reported "not supported".
- Fields are read from the page, so a differently named form on another Sakai still works. The form must post back to the same server, or the app refuses to send the password.

## Registered entity providers (75)

announcement, assignment, basiclti-events, calendar, chat-channel, chat-message, citation, cm-academic-session, cm-canonical-course, cm-course-offering, cm-course-set, cm-enrollment, cm-enrollment-set, cm-section, cm-section-category, commons, content, contentajax, delegated_access, dropbox, feedback, forum, forum_message, forum_topic, forums, gbng, ignite, lessonbuilder, lessons, lti, mailarchive, membership, my, mySignup, notify, pasystem, pasystem-admin, permissions, podcast, poll, poll-option, poll-vote, polls, portal, portal-chat, profile, profile-events, profile-image, profile-message, profile-status, roster-export, roster-membership, sam_core, sam_item, sam_pub, sam_publisheditem, server-config, session, signupEvent, site, sitestats-report, syllabus, synopticmsgcntritem, tagservice, tagservice-admin, tool, topic, tutorial, url, user, userPrefs, validation, webcontent, wiki.

`sam_*` are Tests & Quizzes (Samigo), a possible later source of quiz deadlines. `my` is a Profile2 redirect helper, not a data endpoint.

## Endpoints the app uses (from each provider's own description)

| Need               | URL (JSON)                                                                   | Notes                                                                                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session / who am I | `/direct/session/current.json`, `/direct/user/current.json`                  |                                                                                                                                                                                                      |
| Courses            | `/direct/site.json`                                                          | **Paged**: `_start` (1-based) and `_limit`; the server may cap `_limit`. The app pages until nothing new arrives.                                                                                    |
| Files              | `/direct/content/site/{siteId}.json` (also `content/my`)                     |                                                                                                                                                                                                      |
| Files in Lessons   | `/direct/lessons/site/{siteId}.json` (also `lessons/user`, `lessons/lesson`) |                                                                                                                                                                                                      |
| Assignments        | `/direct/assignment/site/{siteId}.json`, `/direct/assignment/my.json`        | Fields include `dueTime`/`openTime`/`closeTime` (**java.time.Instant**), `dueTimeString`, `status`, `draft`, `context`, `instructions`, `submissions` (list).                                        |
| Calendar           | `/direct/calendar/site/{siteId}.json`, **`/direct/calendar/my.json`**        | `my` returns all sites in one request; optional `firstDate`/`lastDate` (yyyy-MM-dd). Events carry `eventId`, `firstTime`, `duration`, `siteId`, `siteName`, `title`, `type`, and **`assignmentId`**. |
| Announcements      | `/direct/announcement/user.json`, `/direct/announcement/site/{siteId}.json`  | Optional `n` (count), `d` (days back), `a` (ascending). Fields include `attachments`, `createdOn` (Date).                                                                                            |

Consequences already built in: calendar events that have an `assignmentId` are mirrors of assignments and are dropped when assignments were fetched; `*TimeString` and `{epochSecond, nano}` date forms are understood; `calendar/my` is probed and available for the sync engine.

## Open risks

1. **Android and the missing intermediate certificate.** Likely fix: ship the GoDaddy intermediate as an extra trust anchor in the Android build (an Expo config plugin writing `network_security_config`). Verify on the user's Android phone first; do not build it before confirming the failure.
2. **Instant JSON format** for assignment times (`number` seconds, ISO string, or `{epochSecond, nano}`): all three are handled; the probe/raw views will show which one IBA uses.
3. **Shape of `submissions` entries** (used to mark an assignment as submitted): unverified; unknown shapes are treated as "not submitted".
4. **Cloudflare to IBA:** the connection test through the Worker reached the login form, so Cloudflare's addresses are not blocked at least for that page.
