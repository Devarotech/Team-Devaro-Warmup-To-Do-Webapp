# Devaro Studio 6.0

Studio combines a smart daily planner, private tasks, a calendar, habits and a synchronized focus timer. [Try the interactive walkthrough](https://devaro-studio.netlify.app/#studio-tour) with example tasks. This release runs on Netlify Functions and a dedicated Neon PostgreSQL database. Team Devaro’s [ATF app](https://devaro-todo.netlify.app/) runs separately.

[Open Studio](https://devaro-studio.netlify.app/login) · [Create a Studio account](https://devaro-studio.netlify.app/login?signup=1)

Studio has separate accounts. Your ATF password, tasks and recovery key do not carry over. Save the new recovery key when you register.

- [Continue with Google](https://devaro-studio.netlify.app/login?google=1) works for both registration and sign-in. Finish in the same browser tab and confirm the account. If you have an existing Studio password for that address, enter it once to link Google. Only enter your Google password on Google's own site.
- [Forgot password](https://devaro-studio.netlify.app/login?forgot=1) accepts the address used for Studio. The first email from Netlify may say “Verify your email”. Use the confirmation or reset link within 15 minutes. Check Updates and Spam in Gmail. A saved recovery key is another way to reset your Studio password.

## Try it locally

Install Node.js 24, npm and PostgreSQL 17. Start PostgreSQL and use a local database role with permission to create databases. From the extracted source directory, run the following.

```sh
npm ci
createdb devaro_studio
createdb devaro_studio_test
cp .env.example .env
```

Set `DATABASE_URL` and `TEST_DATABASE_URL` in `.env` to connection strings for those separate databases. Keep secrets in the ignored file. For an isolated demo workspace, set `STUDIO_PREVIEW=true`, use local development mode and leave `NETLIFY_IDENTITY_ORIGIN` unset.

```sh
npm run db:init
npm start
```

Open [the login screen](http://127.0.0.1:3000/login). Choose **Explore demo workspace** for sample data, or choose **Sign up** and save your recovery key. Each demo visit creates an isolated account. Its session ends after at most one day, and the next demo setup removes expired demo accounts. Use a regular preview account for work you want to keep. A preview account is separate from the ATF service.

## Find your way around Studio

**Home** shows a greeting, your local time and a recommendation or your current focus session. In **My tasks**, type a title, check the list and date, then press Enter. On a phone use **Add** for a new task or list and **More** for the sidebar. Edit a task to see **More options**, including steps, repeat and reminder settings. A draft stays in this browser tab for your account. Sign out to clear it.

Use the search field to find items or commands across Studio. Select **View matching tasks** to explore results in List, Kanban, Matrix, Week or Calendar. Clearing the search returns to the previous view. Week and Matrix show open tasks. Week keeps unscheduled work in a separate group.

Set a focus budget on the blue card or open **Time & energy** on smaller screens. The planner can use that budget or a custom window. Review the tasks that fit and any conflicts before applying. **Undo plan** restores the last plan when the original times are still safe. Another plan or rescue can replace that undo point.

**Tools** opens less frequent features. **Settings → Customise** offers Minimal, Productivity, Advanced and Classic. Choose **Classic → Apply** to put the calendar, schedule and weather above tasks and the focus timer. Change the order or visibility with the keyboard controls. Existing saved layouts take precedence over defaults.

Date-only deadlines stay on their original date. Studio uses the device time zone. New manual events keep their original wall time, zone and UTC instants. Existing events without a zone keep their previous local time until edited. Plans and imported busy blocks use local schedule times. Check overlapping hours after travel. Push and email activity distinguish provider acceptance from browser confirmation. Neither verifies that someone read an alert.

## Studio 6.0 tools

Open **Home** after signing in. These tools work on your private workspace. Shared boards keep their own permissions.

1. **Rescue my day** previews a new schedule around fixed events, active focus and ongoing work. Choose your available time and buffer. Uncheck tasks you want to keep fixed. Studio can divide a task of 45 minutes or more into two sessions with a ten-minute break. Extra work can move to tomorrow between 09:00 and 18:00 local time. Tasks that cannot fit stay as they were. You can undo the latest approved plan while its tasks and original time slots are still available.
2. **Kanban and Matrix** show the same tasks. Drag cards or use the menus on a phone or keyboard. Completing a card follows the normal recurrence rules. The matrix considers due and overdue tasks urgent and starred or high-priority tasks important. Choose Auto to restore that rule after moving a card.
3. **Week** lets you drag a task onto a day or tap a task to set a start time. Studio checks the full duration against appointments and other work. Scheduling keeps your due date intact.
4. **Focus room** opens from a task’s play button or the expanded timer. Pick Rain, Ocean, Forest or Night city. Sound starts on request and stops when you close the room. You can pause animation, follow breathing cues on breaks and leave a next step for the next session. Studio keeps the latest 30 focus notes across sessions.
5. **Life Goals** tracks up to 50 measurable goals. Choose a category, unit, target, date and up to 20 milestones. Log the total so far to see your latest 30 progress entries per goal. The existing Goals tool still turns list milestones into tasks.
6. **Workspace** offers Student, Professional, Entrepreneur, Personal and Minimal layouts with tailored first-task suggestions. Switch back to My layout to recover your own widget choices. Saving a customized dashboard also switches to My layout.
7. **Search Studio** opens from the header, Ctrl+K or Command+K. Find tasks, lists, notes, calendar entries, habits, goals, focus notes and actions. Use the arrow keys and Enter to choose a result or Escape to close.

## Studio 5.0 tools

1. **Daily briefings** combine reflections, deadlines, the next calendar event and the longest opening in a 9 am to 6 pm local workday. Use the morning or evening tab to open a plan for today or tomorrow.
2. **Up next** checks the time you have, scheduled tasks, meetings, priorities, stars and due dates. Select Another idea to cycle through tasks that fit. Suggestions are calculated on this device.
3. **Energy** influences recommendations and the order within each deadline group in the planner. Set a task’s energy in its editor. Auto estimates low effort for at most 15 minutes and high effort for 45 minutes or more. Review a plan before applying it.
4. **Insights → 28 days** compares two four-week periods, with an interactive daily activity calendar, on-time completions, per-list totals and a two-hour window with frequent completions. Deleted or reopened tasks no longer count as completions.
5. **Settings → Customise** offers Minimal, Productivity, Advanced and Classic presets, compact spacing, a layout preview, full-width desktop widgets and new backgrounds.
6. **Offline tasks** encrypts several personal lists under one passphrase and reads previous single-list copies. **Low data** slows background list checks to three minutes and board checks to one minute, makes weather manual, pauses calendar polling and reduces motion. Saves, reconnects and manual refreshes still run.
7. **Account security** shows signed-in browsers and lets you revoke sessions or enable an authenticator. Verify your Studio password or saved recovery key and scan the QR code or enter the setup key manually. Store the eight backup codes privately. Two-step sign-in protects password, Google and reset flows. Without your authenticator or a backup code, a password reset alone cannot restore access. Remote sign-out ends server access. It cannot erase encrypted copies on other devices.

For authenticator enrollment, generate one independent 32-byte secret with `openssl rand -hex 32` for each environment and store it privately as `STUDIO_TOTP_KEY`. Keep it stable, back it up securely and never put the key in a browser bundle, repository or a shared preview. Without this key, enrollment is unavailable. Existing protected accounts still need a second factor. Verification rejects reused time steps and pauses for five minutes after five bad codes. The browser tests generate their own temporary key.

## Studio 4.0 connections

Open the sidebar on a phone or use the workspace links on a computer.

- **Shared boards** are separate from personal lists. Create one, open Members and send a code privately. Codes are single-use, expire after 24 hours and can be revoked. A new code replaces an old one. Members can create, assign, edit, check off and delete board tasks. A board supports 30 members and 200 tasks. It refreshes every 20 seconds when open. Concurrent writes are checked against the board version.
- **Calendar sync** reads one Google iCal address or an unzipped .ics file (up to 2 MB and 400 upcoming blocks). Preview the next 30 days in local time, including repeats. Titles are optional. Resolve conflicts with existing task times before saving. Sync replaces only imported events. With a link, foreground refresh is optional every 15 minutes while the dashboard tab stays open. Reconnect after closing the tab. Use task options on a scheduled task to create a separate Google event, or add a Studio reminder subscription in Google Calendar. Changes to personal Google events are made in Google Calendar.
- **Offline tasks** saves selected lists of task labels and completion states on this device. Choose a separate passphrase. The browser uses IndexedDB and Web Crypto with AES-GCM. Offline edits survive a reload. Reopen this screen and unlock it to sync. A conflict offers the online version or both versions. Back up changes before clearing storage, removing a copy or logging out. An offline copy can outlast the online session and requires the same Studio account for synchronization. The service worker caches the empty offline interface only.
- **Install Studio** explains installation on iOS, Android and desktop as a progressive web app. The microphone in **Ask Studio** uses your browser’s speech service where supported. Review the transcript before saving. Try “What is due today?” or “When do I have 45 minutes free tomorrow?” Schedule answers use local rules. Choose **Suggest steps** in the task editor for editable subtasks. Studio uses an already installed browser language model if available, with built-in templates otherwise. There is no subscription fee or required model key.

## Studio 3.0 tools

From **Home**, try these tools on a phone or computer.

- **Ask Studio** turns one English request into an editable task. Try “Remind me to submit my assignment on Friday at 10 am and schedule two hours tomorrow to work on it.” Review the list, date, reminder and work block before saving. The built-in parser supports weekdays, today, tomorrow, ISO dates, times, common durations, priorities and daily, weekly or monthly repeats. It runs locally without an AI key. Check the preview for unfamiliar phrases.
- **Insights** compares the last seven local dates with the previous seven. Completion rate counts tasks completed in the period divided by those completions plus still-open tasks due in it. Focus time counts elapsed focus intervals across pauses, clipped to local day boundaries. Breaks are excluded. Up to 2,000 intervals are kept, pruning entries older than 90 days on the next focus write.
- **Review changes** appears automatically after missed blocks. It finds free time from 9 am to 6 pm today and tomorrow, up to 12 moves per batch. Approving moves only the selected tasks. Use the manual planner for other hours.
- **Goals** creates a list of milestones with dates spread out to a target. You can also set a target on an existing list. Add, move, edit or complete tasks as usual. Clear the target to keep the list without a goal.
- **Badges** shows six achievements, daily records and streaks. A streak continues if you finished a task yesterday and still have today to work. Task-based reports and badges reflect retained tasks. Deleting or clearing completed tasks changes those records.
- **Settings → Customise** offers six themes, three backgrounds and widget visibility. Drag widgets or move them with the arrow buttons. The layout syncs to the account.
- **Review** shows a morning briefing and an evening summary, switching at 5 pm on the device. Select either one anytime. Save a private reflection or clear it by saving an empty field. Up to 60 reflections are kept per account.

## Daily planning

1. Select **Get started** to create your first list and task in one step. A task takes 25 minutes by default. Edit the estimate to any whole number of minutes from 5 to 480.
2. Choose **Plan my day**. Pick the date, available hours, break length and tasks. The planner considers existing blocks, overdue work, deadlines, priority and stars. It puts whole tasks into free intervals around calendar events. A shorter task can fill an earlier gap. Suggestions use local calendar time and run in JavaScript without an AI service.
3. Review the suggested times and tasks that do not fit. **Apply plan** replaces that day’s task blocks together. Cancel leaves your calendar untouched. Fixed events and deadlines never move. **Replan my day** offers unfinished work again. Edit a task to remove its block. Changing the estimate, completing or deleting the task releases its block. Undo restores the deleted task without reserving time again.
4. Select **Start focus** or the play icon on a task. A linked session starts with the shorter of the task estimate and the focus setting. You can pause, reset, switch to a break, or close the focus view without stopping the clock. **Mark task done** completes the task explicitly. Finishing a timer by itself leaves the task open.

### Other tools

- Select a date in **Tools → Calendar** to see events and open tasks due that day. Use the plus button beside the schedule to block out time. **Calendar** shows the same events alongside task lists.
- Click a task to edit it or the star to flag it. Open **All tasks** to reorder items, manage subtasks and reminders, or clear completed work.
- Add a note or habit with the plus button. Click a title to change it. Select a habit’s daily circle to record a check. Week arrows show previous weeks.
- Use the player for the original instrumental or rain track. Set focus and break lengths from the timer settings.
- Click the weather city to search or change location. Click the unit to switch between Celsius and Fahrenheit. The initial city is Lagos. No device location permission is requested.

## Implementation and limits

The interface uses HTML, CSS, SVG and JavaScript modules. A Node.js and Express API serves private data from PostgreSQL. Session cookies are HTTP-only and passwords are hashed with bcrypt. Events, notes and habits share the account revision and retry checks already used by task edits. The dashboard refreshes on focus and at intervals of 45 seconds in standard mode. The timer’s active task, settings, paused time and running deadline sync through PostgreSQL. Other open devices update on refresh, on focus or at the next sync. The local light or dark switch, accent, city, temperature unit and profile photo stay on the current device. Event times follow local clock time. Changing time zones keeps the same wall-clock hour.

The server retrieves forecasts and city matches from [Open-Meteo](https://open-meteo.com/), with a 15-minute cache. The weather panel is optional and needs internet access. Check provider terms before commercial use. Google and email reset links require a configured Netlify Identity project. Local password recovery uses the saved key. In-app reminders and calendar downloads work without an email provider. Task email reminders require a separate sender.

## Deploy Studio separately

For upgrades, test the additive Studio 6.0 section (and earlier missing sections) in `database/schema.sql` on an isolated copy of the Studio database. Apply those statements in one transaction as the database owner before deploying the new server. The existing server can still read its original fields. After enabling authenticator enrollment, keep all production servers on a version that checks the second factor. If the application role is separate, grant it SELECT, INSERT, UPDATE and DELETE on studio_boards. Keep the runtime role limited to data access. Check `/healthz` and the signed-out login screen after deployment.

For a fresh installation, use a separate site, database and Identity instance. Never copy credentials from the ATF app or point a Studio deploy at an ATF service. Set `STUDIO_PUBLIC_ORIGIN` to the new site's exact HTTPS origin without a trailing slash. Choose one backend.

- **Netlify preview** — Set `STUDIO_BACKEND=netlify` and leave `STUDIO_API_ORIGIN` unset. Install dependencies with `npm ci`, then use `netlify deploy --prod --site <studio-site-id>` with a current Netlify CLI. The function runs PostgreSQL through PGlite and stores a private snapshot in this site's Netlify Blobs store. The regular PostgreSQL schema also initializes this mode. This small, low-traffic preview reads a versioned snapshot and conditionally replaces it on writes. A concurrent change can return HTTP 409. Refresh before retrying. Cold starts can take several seconds. Keep production credentials and private data out of preview builds. Use a dedicated managed database or a Railway volume before scaling. The function supports in-app and calendar reminders but has no continuous background push worker.
- **Neon PostgreSQL and Netlify Functions** — Create a separate empty Neon project. Set `STUDIO_BACKEND=neon` and the private `STUDIO_DATABASE_URL` variable to its pooled PostgreSQL connection string in Netlify. Leave `STUDIO_API_ORIGIN` unset. Use the direct URL for schema setup, never in the browser. The server requires verified TLS and does not fall back to another app's database. For a fresh install, run `npm run db:init` with the new direct URL supplied as `DATABASE_URL`. For an existing preview, follow the transfer steps below instead.
- **Railway API** — Use a dedicated service from the `devaro-studio-v6` branch with a persistent volume mounted at `/var/lib/postgresql/data`, a single replica, port 8080, and a health check at `/healthz`. Set `NODE_ENV=production`, `APP_ORIGIN` to the service's own HTTPS origin and `NETLIFY_IDENTITY_ORIGIN` to the Studio site's origin. The Docker entry point initializes a private PostgreSQL server. On Netlify, unset `STUDIO_BACKEND` and set `STUDIO_API_ORIGIN` to the Railway origin. Redeploy after changing variables. Switching backends does not migrate Studio accounts automatically. Plan a private data migration before switching an active installation and update the privacy notice.

In the Studio Netlify dashboard, enable Identity with registration open, email confirmation required and Google added under external providers. With default Google credentials, the consent screen identifies Netlify Identity. Check `/api/auth/identity` for `googleEnabled` and `emailEnabled`. Disabled methods stay hidden. The first reset email may ask the user to confirm the address. The link can be used once within 15 minutes. A saved recovery key works even if Identity is unavailable.

### Move an existing Studio preview to Neon

1. Deploy this revision with the existing Netlify preview settings. Verify `/healthz` and leave the site running on its original storage while preparing the empty database.
2. In a private operator terminal, supply `STUDIO_SITE_ID`, `NETLIFY_AUTH_TOKEN` and `STUDIO_DIRECT_URL` through the process environment. Keep these out of the repository and the published site.
3. Run `node database/studio-transfer.mjs freeze`. The app continues serving reads and asks users to retry writes. Then run `node database/studio-transfer.mjs import`. The command initializes an empty destination and verifies each table before committing the data.
4. Switch the Netlify site to the Neon settings above and publish the same revision. Check the health endpoint, a saved list and a new write. The original snapshot stays private and frozen.
5. If switching fails before any Neon writes, restore the previous Netlify deployment and run `node database/studio-transfer.mjs resume`. After accepting Neon writes, reconcile new data first. Restoring an old snapshot alone would lose later edits.

## Tests

```sh
npm test
npx playwright install chromium
npm run test:studio
npm run test:connected
npm run test:studio5
npm run test:studio6
npm run test:workspace
npm run test:browser
npm run test:netlify
```

Database tests create and remove isolated schemas in the test database. The browser suite uses simulated Identity and delivery providers. The Studio test supplies a repeatable weather forecast. The Netlify test runs the local function and a local API without changing hosting.


For the layout measurements, run `npm run build:netlify` followed by `node --env-file=.env qa/measure.js`. This uses the local Netlify handler and the disposable test schema, writes screenshots to the parent directory and prints CSS coordinates and timing samples. Set `BENCH=1` for timing only. The Netlify build needs the development dependencies, including esbuild. Do not point either test runner at a live database.
