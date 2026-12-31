# Devaro Studio · Workspace update

[Open Studio](https://devaro-studio.netlify.app/dashboard) · [Local setup](../../README.md#try-it-locally) · [Screenshots](#screenshots)

**Release assessment** — Core journeys passed with synthetic accounts on isolated PostgreSQL. Published to Studio only. External delivery, physical-device behavior and long-term usability remain separate checks. No database migration, provider account, permissions change or new service is required. The ATF app is separate.

## Changes by journey

- **Find and capture.** Home puts tasks beside the schedule. A sticky Add task action, one-line entry, mobile Add sheet, named lists and a keyboard search replace multiple starting points. The editor retains drafts per tab and account. More options groups steps, estimates, notes, recurrence and reminders. See `frontend/dashboard.html` and `frontend/assets/workspace.js`, `workspace.css`, `dashboard.js`, `task-editor.js`.
- **Organise.** Carry a list or search through List, Kanban, Matrix, Week and Calendar. Clear the search or use Back to return. Tools, Settings, and the three presets keep the default layout compact. Choose Minimal, Productivity or Advanced without deleting data. See `studio.js`, `layout.js`, `six.js` and `model.js`.
- **Plan and work.** Up next explains the selection and shows saved focus time. Workday hours are separate from the available focus budget. The plan names excluded tasks and reserves events. Apply is disabled for invalid or empty plans. The latest plan or rescue can be undone unless the affected schedule has changed. See `day-plan.js`, `focus.js`, `backend/planner.js` and `backend/studio6.js`.
- **Stay informed.** Reminders preview date, time, zone and configured channels, with a correction for past times. Provider acceptance and browser processing are separate. Failed and queued saves retain work. Concurrent edits display the saved version alongside the draft. See `dates.js`, `reminders.js`, `notifications.js`, `sync.js` and `frontend/sw.js`.
- **Load the essentials.** The Netlify build minifies the dashboard, splits optional tools into separate JavaScript files and waits for weather to enter view. Audio requires user input. Low data avoids automatic forecast requests. See `deploy/build-netlify.mjs` and `connections.js`.

## Visibility

Three standard tasks and two lists, 100% zoom. Coordinates are CSS pixels from the viewport top. A row must fit fully above the bottom bar. On phones Add is the central dock action. The audit’s exact vertical offsets differed from the reproduced baseline. Both put all rows below the fold at the three desktop targets.

| Viewport | Add top before → after | Complete rows before → after | Page overflow after |
| --- | ---: | ---: | ---: |
| 863 × 577 | 867 → 9 | 0 → 2 | 0 px |
| 894 × 521 | 867 → 9 | 0 → 1 | 0 px |
| 1366 × 768 | 856 → 17 | 0 → 3 | 0 px |
| 1440 × 900 | 861 → 17 | 0 → 3 | 0 px |
| 768 × 1024 | 827 → 17 | 2 → 3 | 0 px |
| 430 × 932 | 870 → 872 | 1 → 3 | 0 px |
| 390 × 844 | 782 → 784 | 0 → 2 | 0 px |
| 320 × 720 | 658 → 660 | 0 → 1 | 0 px |

## Throttled network

Local Netlify handler, headless Chromium, cold cache, 100 ms latency, 3 Mbps down, 1 Mbps up. Measured from navigation to the first task row, then from clicking Add task to the visible editor. Counts represent responses and encoded bytes through opening and closing the editor. These local timings are sensitive to shared CPU load and do not predict a mobile carrier’s latency.

| Mode | Revision | Runs | Median load | Median Add | Median bytes | Responses |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Standard | Before | 3 | 4403 ms | 770 ms | 506,594 | 53 |
| Standard | After | 3 | 3904 ms | 376 ms | 410,178 | 28 |
| Low data | Before | 3 | 3801 ms | 808 ms | 505,189 | 52 |
| Low data | After | 3 | 3019 ms | 649 ms | 411,042 | 28 |

Low data primarily changes recurring polling and optional requests. In the three-run sample, the median time to the first low-data row went from 3.80 s to 3.02 s. Median responses fell from 52 to 28. The readings varied between runs. The [measurement script](../../qa/measure.js) and [recorded output](measurements.txt) include the conditions and raw samples.

## Verification

Node 24.22.3, PostgreSQL 17.12, Chromium 156 on Linux, Playwright, Africa/Lagos. All account mutations used temporary local schemas. The live site was checked without writing user data. Build, JavaScript syntax, formatting of changed code and whitespace checks ran. The repository defines no independent TypeScript or lint command. The [test record](checks.txt) lists the successful test output. The Studio mobile test was updated to verify that a newly saved schedule opens the agenda automatically. It previously closed the agenda during the check. The full suite passed on rerun.

| Scenario | Environment | Expected | Actual | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| Server and model | Node, Postgres | All tests pass | 84 passed, 0 failed | Passed | [Tests](../../tests) |
| First screen | Chromium, light and dark | One full row on short laptops and three at 1440 | Met at both short sizes and wide desktop, both lists visible | Passed | [Measurements](measurements.txt) |
| Access and input | Chromium and axe | Skip targets tasks, modal returns focus, zoom and small screens remain usable | Keyboard skip and return, emulated 2× visual zoom with keyboard activation, half-size reflow, landscape, long labels and reduced-height keyboard simulation passed | Passed | [Workspace](../../qa/workspace.js), [browser](../../qa/browser.js) |
| Capture and persistence | Two local logins | Keep one record and recover a draft | Whitespace rejected, repeated Enter saved once, failed submission retained, offline edit retried, remote edit protected, January deadline and reopen totals correct | Passed | [Workspace](../../qa/workspace.js) |
| Task lifecycle | Chromium | Keep list and task changes across reload | Lists, subtasks, priority, starring, order, edit, completion, clear, delete, undo and reload exercised | Passed | [Browser](../../qa/browser.js), [Studio](../../qa/studio.js) |
| Search and navigation | Chromium | Preserve context when changing views | Partial and missing titles, five views, Back, reload and clear restored expected tasks | Passed | [Workspace](../../qa/workspace.js) |
| Dates | Frozen Lagos clock at 23:59 on 30 Dec 2026 | +7 days gives 6 Jan 2027, selected plan day controls labels | Correct date, “Due before plan · 30 Dec” and “Due on plan day · 31 Dec”, labels refreshed at midnight | Passed | [Dates](../../tests/workspace.test.js) |
| Capacity | Local preview and API | One of two 25-minute tasks fits 09:00–09:30 with a five-minute break | One fit, second named, 08:00 end blocked, 60-minute option, fixed-event checks, cancel, repeat Apply, rescue and safe undo passed | Passed | [Planner](../../tests/app.test.js), [Workspace](../../qa/workspace.js) |
| Focus | Browser with persistence | Resume saved session and count progress safely | Countdown continued after reload, pause and resume, room controls, completion and notes passed | Passed | [Studio](../../qa/studio.js), [Focus](../../qa/studio6.js) |
| Delivery | Test transports and real local worker | Denied permission, retries and receipts handled honestly | Browser blocked state, simulated closed-tab push, recorded acceptance and worker confirmation, email verification, snooze, cancellation and recurrence passed | Passed | [Browser](../../qa/browser.js), [Workspace](../../qa/workspace.js) |
| Calendar | Test files and local feeds | Private export and revocable subscription | Export, recurrence, sync updates, privacy, busy times and revocation passed | Passed | [Connected](../../qa/connected.js), [API](../../tests/app.test.js) |
| Offline | Chromium offline mode | No duplicate on reconnect or cached account pages | Encrypted reopen, wrong key, competing versions, Keep both, retry and logout cache boundaries passed | Passed | [Connected](../../qa/connected.js) |
| Accounts and boards | Disposable accounts, simulated Identity | Preserve account boundaries and roles | Sign-in, reset, sign-out, authenticator backup login, invitations, role checks, revocation and private lists passed | Passed | [API](../../tests/app.test.js), [Security](../../qa/studio5.js) |
| Optional tools | Local browser, simulated weather and speech | Keep features available and saved | Notes, habits, playlist, forecasts, energy, badges, review, goals, reports, layout and low-data fallback passed | Passed | [Studio](../../qa/studio.js), [Tools](../../qa/studio5.js), [Studio 6](../../qa/studio6.js) |
| Public release | Netlify HTTPS | Healthy and private by default | Signed-out dashboard redirected, lists rejected, assets matched, Identity advertised Google and email | Passed | [Release checks](release.txt) |
| Real external delivery | External providers | End-to-end receipt on a real device | No controlled live destination or interactive Google login used. No email sent to a real person | Blocked | Test adapters only |
| Physical devices | iOS, Android and desktop assistive technology | OS keyboard, install, background notifications and screen reader | Browser emulation and automated accessibility checks only | Not run | Requires device checks |
| Five-person study | Real participants | At least four unaided completions | Proposed below | Not run | No participants recruited |

## Run this revision

Use Node 24, npm and PostgreSQL 17 with a local role that can create databases. From the source directory run

```sh
npm ci
createdb devaro_studio
createdb devaro_studio_test
cp .env.example .env
```

Set `DATABASE_URL` and `TEST_DATABASE_URL` in the ignored .env file to different, local databases. Use `STUDIO_PREVIEW=true` for disposable demos. Run the following commands, then open [local Studio](http://127.0.0.1:3000/login). Use a disposable sign-up or the demo. For local review, keep the two PostgreSQL databases separate from every production service.

```sh
npm run db:init
npm run build:netlify
npx playwright install chromium
npm test
npm run test:workspace
npm start
```

The [README](../../README.md#tests) lists the other tests. Use a separate local database for every environment. Never point tests at the production database.

## Operations and limitations

- The existing Studio Netlify site, Identity and PostgreSQL connection remain in place. No new environment variable is required. Existing settings include `STUDIO_BACKEND`, `STUDIO_DATABASE_URL` where configured, `NETLIFY_IDENTITY_ORIGIN` and optional `STUDIO_TOTP_KEY`. External reminders depend on an enabled browser subscription or verified sender. A calendar download is a snapshot. Subscription refresh is controlled by the calendar client.
- No schema change. Event times and plan undo metadata are optional properties of the existing per-account JSON. New manual events preserve original instants and zone. Legacy events without a zone stay on their original local clock until edited. Imported busy blocks and task planning use schedule wall time. Review plans when travelling. Date-only deadlines remain dates. Changing a layout does not delete items.
- Production deploy `6b366d64bf8ffcbf06138222` used code revision `37e4b2a`. For rollback, restore Studio deployment `6b358413fbfda4dd7ac28abc` in Netlify’s Deploys panel and reload the site. Do not restore a database backup over newer user data. Verify health, sign-in, private lists and the previous schedule. Earlier versions ignore the new event metadata. Operational rollback was not triggered on production.
- The design still needs a physical phone and assistive technology review. A cloud test cannot establish carrier availability, inbox placement, real notification presentation or delivery latency.

## Proposed usability study

Give five people the same prompt, “Add a task for tomorrow, find it and start a focus session.” Record first click, completion time and wrong turns for each person. Count unaided completions and aim for at least four of five.

## Screenshots

Synthetic records only. Open an image to inspect it at native size.

| Scenario | Before | After |
| --- | --- | --- |
| 894 × 521 | ![Previous 894 × 521](before-894.png) | ![Updated 894 × 521](after-894.png) |
| 1440 × 900 | ![Previous 1440 × 900](before-1440.png) | ![Updated 1440 × 900](after-1440.png) |
| 390 × 844 | ![Previous 390 × 844](before-390.png) | ![Updated 390 × 844](after-390.png) |
| Dark theme | ![Previous Dark theme](before-dark.png) | ![Updated Dark theme](after-dark.png) |
| Task editor | ![Previous Task editor](before-editor.png) | ![Updated Task editor](after-editor.png) |
| Plan preview | ![Previous Plan preview](before-planner.png) | ![Updated Plan preview](after-planner.png) |
