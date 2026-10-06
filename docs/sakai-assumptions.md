# Sakai response shapes: assumptions to verify (Phase 3)

The schemas in `src/sakai/schemas.ts` and the fixtures in `mock-sakai/fixtures.ts` were written from memory of Sakai 11's Entity Broker (`/direct`) API. **None of this has been checked against `lms.iba.edu.pk` yet.** In Phase 3, use the debug screen and `/direct/describe` to confirm each item below, then fix schemas, mappers and fixtures together.

Every field except the bare minimum is optional and per-item parse failures are skipped, so a wrong guess should degrade (missing data) rather than crash. But wrong guesses can still silently hide data, so check these:

| Area             | Assumption                                                                                                                                      | Risk if wrong                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Session          | `/direct/session/current.json` returns `userId`/`userEid` when logged in and none when expired (not a 401/404)                                  | Expiry detection; also handle 401 and HTML responses (done in client later) |
| Login            | `POST /direct/session` with `_username`/`_password` returns 201 + session id and sets `JSESSIONID`                                              | Direct login; WebView fallback exists                                       |
| Sites            | `site.json` -> `site_collection`; course sites have `type: "course"` and/or `props.term`                                                        | Courses missing or non-course sites included                                |
| Content          | `content/site/{id}.json` -> `content_collection`, flat list with `resourceId`, `container`, `type` = MIME or `"collection"`, absolute `url`     | Empty/flat file trees; may need per-folder recursion                        |
| Timestamps       | Mixed: epoch ms, `{time}`, `yyyyMMddHHmmssSSS` (UTC), ISO. All handled by `toIso`                                                               | Wrong dates (e.g. if Sakai times are local, not UTC)                        |
| Assignments      | `assignment/my.json` and `assignment/site/{id}.json` -> `assignment_collection`; `dueTime: { time }`, `status` OPEN/CLOSED, `context` = site id | Missing deadlines; the endpoint may not exist on Sakai 11                   |
| Submitted flag   | `submitted` / `userSubmission` boolean on the assignment                                                                                        | Everything shows "open"                                                     |
| Calendar         | `calendar/site/{id}.json` -> `calendar_collection`; `firstTime: { time }`; all events are kept, including "Class session"                       | Dashboard clutter from lectures; may need a type filter                     |
| Announcements    | `announcement/user.json` -> `announcement_collection` with `createdOn`, `siteId`                                                                | Empty feed                                                                  |
| Lessons          | `lessons/site/{id}.json` -> items; resource items have `type: 1` and `sakaiId` = content path                                                   | Lessons files missing or wrongly merged                                     |
| Assignment links | We link to `/portal/site/{siteId}` rather than the assignment itself                                                                            | Link opens the course, not the assignment                                   |

Save the real `/direct/describe` output to `docs/iba-sakai-describe.md`.
