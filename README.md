# Devaro Tasks 3.0

[Open the Railway preview](https://devaro-v3-preview-production.up.railway.app/) · [Submission and walkthrough](SUBMISSION.md) · [Automated tests](https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp/actions?query=branch%3Adevaro-netlify)

Team Devaro’s ATF warm-up is a private task manager built with browser JavaScript, HTML, CSS, Node.js 24, Express 5 and PostgreSQL. This preview runs from `devaro-v3-phase-2` in a dedicated Railway service with its own database and persistent volume. Accounts and tasks from earlier versions stay separate. Use **Sign up** or the judge login supplied privately.

[Watch the captioned walkthrough (2m 28s)](https://devaro-v3-preview-production.up.railway.app/demo) or [download the MP4](https://devaro-v3-preview-production.up.railway.app/assets/devaro-tour.mp4).

## Public homepage and Google branding

The public [homepage](https://devaro-todo.netlify.app/) includes an interactive sample list. It never reads or saves personal tasks. Signed-in visitors continue to the dashboard. Both the homepage and sign-in screen link to the public [privacy policy](https://devaro-todo.netlify.app/privacy) and [terms of service](https://devaro-todo.netlify.app/terms). The [120 px logo](https://devaro-todo.netlify.app/assets/devaro-120.png) is available for Google branding. Browser and installed-app icons use the same design.

### Verify ownership in Google Search Console

1. Add the URL-prefix property `https://devaro-todo.netlify.app/` in [Search Console](https://search.google.com/search-console/).
2. Select **HTML tag**. Copy only the value inside the `content` quotes.
3. In the **devaro-todo** Netlify project, add `GOOGLE_SITE_VERIFICATION` to the production environment with Functions access. Use the public value from step 2. Don't paste an HTML tag or an OAuth secret.
4. Deploy this branch again. Check the signed-out homepage source for the verification tag, then choose **Verify** in Search Console. Keep the variable for subsequent ownership checks. Submit `sitemap.xml` under **Sitemaps**.

The tag is optional and appears only in the public homepage HTML. The sitemap and robots file refer to the production URL. Update them and the function origin if hosting elsewhere. Ownership verification is separate from Google OAuth branding. Google sign-in continues through Netlify Identity using the existing provider configuration. Changing what Google displays requires a separately configured Google OAuth client and any applicable Google review.

## Netlify edition

The `devaro-netlify` branch targets `https://devaro-todo.netlify.app`. Netlify serves the frontend, fonts, icons and walkthrough. A Node function handles session-aware pages and forwards the API and calendar feed to the existing Railway 3.0 service. PostgreSQL and the reminder worker stay on Railway. Both sites share the same 3.0 task records. The 2.0 service remains separate.

Sign in with the same 3.0 credentials. Browser sessions, theme, avatar and push permission belong to each address. Enable push separately on each device and site you want to use. A calendar link from either 3.0 site can continue to work. Configured email links still point to the Railway origin. The Netlify site needs the 3.0 Railway service to be available.

Run `npm ci` and `npm run build:netlify` with Node.js 24. The build publishes only the selected public files in `dist`. Deploy from the repository root using the Netlify CLI with `netlify deploy --prod` after linking the correct site. Netlify must bundle the function defined in `netlify.toml`. A static drop alone cannot serve private accounts. For another domain, change the trusted origin in `netlify/functions/devaro.mjs` before deploying. Never put database credentials in the publish folder.

Run `npm run test:netlify` with the test database and Chromium described below. It runs the browser suite against the same Netlify function and an isolated local copy of the API.

## Using the app

- Create a colored list, then **Add task**. Click a task’s name to change its text, due date, priority or list. Use **Today**, **Tomorrow** or **In 7 days** to set the date quickly. The checkbox toggles completion.
- Choose a dashboard total or date view. Search within the current view using **/** and combine status, priority and due-date filters. **Clear completed** removes only completed tasks visible at confirmation.
- Drag the dotted handle to reorder. Keyboard users can focus a task and press **Alt + ↑** or **Alt + ↓**. The options menu also offers move buttons.
- Switch themes with the sun or moon. On a phone the menu opens the lists and account controls.
- Open **Calendar** and select any date to see that day's tasks. The badge counts all tasks due that day. Arrow keys move the selection by a day or a week. New tasks inherit the selected date.
- Add a description and up to 30 subtasks in the task editor. Expand a checklist to update its steps independently of the parent task. Both notes and subtask names are searchable.
- Use **Undo** or **Ctrl/⌘ + Z** outside a text field within 60 seconds of the last deletion. This includes a deleted list with all its tasks or a batch of completed tasks. A second deletion replaces the first undo opportunity.
- The ring counts completed tasks due today. The bars show tasks still marked complete by their last completion date over the past seven local dates. Reopened or removed tasks leave the chart. Next deadlines shows the three nearest open tasks due today or later.
- Select the palette to set an accent or photo for this account on this browser. Theme and sidebar preferences are per device. The app respects reduced-motion preferences.

## Recurring tasks and reminders

Start with **Add task** or open an existing task. Pick a due date, then use **Repeat** and **Remind me** together or independently. If you choose either option without a due date, the editor suggests today.

- Choose daily, weekdays, weekly, every two weeks, monthly or yearly. The editor previews the next date. Weekdays skips Saturday and Sunday. The first due date is always the date you select.
- Completing a repeating task saves the finished occurrence and creates the next one in the same list, with its description, priority and a fresh checklist. Reopening an older entry leaves the current repeat untouched. Set **Repeat** to **Does not repeat** on the open occurrence to stop the series.
- Each completion advances one scheduled date, including overdue dates. A monthly task due on January 31 falls on the last day of February and returns to March 31. February 29 follows the same rule in non-leap years.
- Set a reminder on the due date or one, two or seven days earlier. The time zone shown in the editor is retained across devices. The bell shows reminder times in the viewing device’s local time.
- Open the bell to see due, upcoming and dismissed reminders. Choose **Snooze 10 min** or **Dismiss**. Expand **Dismissed** to restore one. Editing the scheduled date or reminder time resets a dismissal. The next occurrence always gets a fresh reminder.
- In-app reminders are always on. Open the bell and expand **Push & email** to manage other delivery options. These start with future reminders, including the next snooze or recurring occurrence.

The ATF video covers the original 3.0 workflow. To try scheduling, create a weekly task due today and choose a reminder time that has just passed. Open the bell, snooze the reminder, then complete the task and check the following week in Calendar.

### Download calendar reminders

1. Set **Remind me** to a future time on a task. Open the bell → **Calendar reminders** and choose a single reminder or **All upcoming**. A snoozed reminder uses its new time.
2. Choose **Download .ics file**. Each alert is called **Devaro reminder** unless you select **Include task titles**. The browser builds the file locally. It excludes notes, subtasks, list names and account details.
3. Open the file in a calendar app that supports iCalendar, choose a calendar and save. For Google Calendar, use **Settings → Import & export → Import** in a computer browser and select the file. The events then sync to phones signed in to the same calendar. Check the imported alert settings, since some apps replace or ignore file alarms.

Each future alert becomes a one-minute event marked free and private. Calendar apps display it in their local time zone. The file contains the current occurrence of each selected task. Edits, completions, new repeats and snoozes made after download do not sync. Remove outdated events before importing a replacement to avoid duplicates.

### Subscribe to changing reminders

1. Open the bell → **Calendar reminders → Subscribe**. The link covers all upcoming reminders. Leave **Include task titles in the subscription** unchecked to show only times and the label **Devaro reminder**.
2. Choose **Create private link** and then **Copy link**. Save it before closing the panel. Anyone with this link can read the subscribed calendar without signing in. Only give it to a trusted calendar service.
3. Add the link in your calendar app. In Google Calendar on a computer, choose **Other calendars → + → From URL**. In iPhone Calendar, choose **Calendars → Add Calendar → Add Subscription Calendar**. In Outlook on the web, choose **Add calendar → Subscribe from web**.

Each refresh reflects edits and snoozes. Completed, dismissed, deleted and past reminders drop out. A recurring task’s next occurrence appears when it is created. Check your calendar’s alert settings. Clients decide when to refresh and some ignore alarms, so use push for time-sensitive alerts. A downloaded file and a subscription can produce duplicate alerts if both are kept.

There is one active link per account. Signing out leaves it active. To stop access, use **Revoke link → Confirm revoke** and remove the subscription from the calendar app. To change title privacy or replace a lost link, revoke it and create another. Password recovery also revokes the link. Existing copies may remain in a calendar service’s cache.

The app stores only a SHA-256 digest of the random link key. It returns the full link only during creation. Keep URLs with query parameters out of logs and support screenshots. The calendar excludes account details, lists, notes and subtasks.

### Background push

1. On your own device, sign in over HTTPS and open the bell → **Push & email** → **Enable push**. Choose **Allow** in your browser. On iPhone or iPad running iOS or iPadOS 16.4 or later, first use Safari’s **Share → Add to Home Screen**, then open Devaro from the new icon.
2. Choose **Send test**. Set a future reminder and close the tab to try background delivery. The operating system and browser must allow notifications and background activity. A device that is offline, in Focus mode or running a stopped browser may delay or miss alerts.
3. Click an alert to open the reminder panel. Task titles stay off the lock screen. Choose **Turn off push** to stop alerts on this browser. Signing out, resetting the password or reaching session expiry also stops delivery. Enable it again after signing back in.

### Check delivery

Open the bell → **Push & email** and select **Send test** on an enabled browser. **Test accepted** means the push service accepted the request. **Browser confirmed** appears after the service worker processes the notification and reports back. A confirmation cannot tell whether someone read the alert. Focus mode, battery restrictions and system settings can silence alerts.

If the browser hasn’t confirmed after 30 seconds, check notification permissions and background activity, then select **Refresh**. An offline browser may show an alert without being able to report back. An existing installation may need a moment to update its service worker before the first test.

**Recent deliveries** shows up to six scheduled reminders from the last 48 hours. The time beside each reminder is its scheduled time in your current time zone. Entries show push for this signed-in browser and email for the account, including retries and failures. An accepted email may still be delayed or filtered by the destination mail service. The list uses current task titles and stores no copies of task text. Disabling a channel clears its delivery history. The latest push test is kept separately for up to 48 hours and is cleared on sign-out.

### Push configuration

Railway’s public HTTPS address is sufficient. The server generates the Web Push signing keys once and stores them in the private PostgreSQL database. Only the public key reaches the browser. Set an optional `VAPID_SUBJECT` to an HTTPS contact URL or `mailto:` address. Protect database backups like other credentials.

### Optional email delivery

Email controls require a sender. In the **3.0 app service** on Railway, add the following private variables for one of these providers and deploy the changes. Keep keys out of Git and the browser.

- **Testing without a domain** — Verify an individual email address in [SendGrid Single Sender Verification](https://app.sendgrid.com/settings/sender_auth/senders) and confirm the link in that inbox. Create a [restricted API key](https://app.sendgrid.com/settings/api_keys) with Mail Send permission. Use the verified address alone as `REMINDER_FROM` and the key as `SENDGRID_API_KEY`. Free mailbox providers can filter or reject mail sent this way. Use an authenticated domain for production.
- **Resend** — Set `RESEND_API_KEY` and `REMINDER_FROM` for a verified domain. The server also accepts an existing `RECOVERY_FROM` as a fallback. Resend’s test sender only delivers to the Resend account owner. When both providers are configured, reminders use SendGrid.

Sign up with an inbox you control. Open the bell → **Push & email** → **Verify email** and enter the eight-digit code within 15 minutes. The shared demo account uses a fictional address. Verified users receive the task title and a link back to the dashboard even after signing out. Choose **Turn off email** or follow the unsubscribe link in a reminder to stop delivery.

The Express process checks PostgreSQL about every 20 seconds. It rechecks task state before delivery and skips completed, deleted and dismissed tasks. It records delivery attempts per reminder and channel, retries temporary failures and removes expired subscriptions. After a restart it can catch up on eligible reminders up to 24 hours old. Providers may delay or reject messages. The test suites simulate external providers so they can run without secrets or real recipients.

## Google sign-in and account recovery

On [Devaro Tasks](https://devaro-todo.netlify.app/login), choose **Continue with Google** to register or sign in. Netlify Identity handles the Google consent screen. Confirm the email shown before continuing. For an existing Devaro account the first connection requires its current password. A password reset disconnects Google until the account is linked again. Google sign-in from the Railway site continues on Netlify.

Use **Forgot password? → Send reset link**. Netlify sends a verification email the first time a local account uses Identity, then a recovery email on later requests. Follow the link, confirm the address shown and enter a new password twice within 15 minutes. The old password cannot be retrieved. This process signs out other sessions, revokes calendar subscriptions and rotates the backup key without deleting lists. For a Netlify record originally registered with email, use the password form if the provider does not identify it as Google.

For deployments, enable Identity on your own Netlify site with open registration, email confirmations and Google via the default configuration. Set `NETLIFY_IDENTITY_ORIGIN` on the API to that exact HTTPS Netlify origin and run the schema migration. Never point a separate installation at another project's identity service. The API verifies the confirmed account and provider directly with Netlify. Google credentials and session tokens are never saved in the app database. Recovery emails are separate from optional task reminder emails.

Save the one-use key displayed at registration. On the sign-in screen choose **Forgot password? → Use a recovery key instead**, enter your email, key and a new password, then save your replacement key. Resetting ends existing sessions. Only digests of recovery keys are stored.

Self-hosted deployments without Identity can also use email codes. A service owner can set `RESEND_API_KEY` and `RECOVERY_FROM` for a verified sender in the private Railway service variables to enable **Email me a code**. Email codes last 15 minutes. Without Identity, a configured sender or a saved key, an account cannot be recovered. The local database demo generator bypasses sign-up, so use an ordinary registration to try key recovery.

## Local setup

Install Node.js 24 LTS, npm and PostgreSQL 17 or later. With a local role that can create databases, run the following in a shell.

```sh
git clone --single-branch --branch devaro-v3-phase-2 https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp.git
cd Team-Devaro-Warmup-To-Do-Webapp
npm ci
createdb devaro_v3
createdb devaro_v3_test
cp .env.example .env
```

Set the two connection strings in `.env` to match your PostgreSQL role. Use separate development and test databases. URL-encode special characters in passwords. In Windows PowerShell, use `Copy-Item .env.example .env` for the copy step.

```sh
npm run db:init
npm start
```

Open [localhost on port 3000](http://127.0.0.1:3000/). The initializer adds missing tables, columns and indexes and preserves existing rows. `npm run dev` watches the server. `npm run db:demo` in another terminal creates a **local** account with four lists and 12 tasks, and prints its randomly generated credentials once.

## Tests

```sh
npm test
npx playwright install chromium
npm run test:browser
```

Both suites require `TEST_DATABASE_URL` and permission to create a temporary schema. Each suite starts Express locally, uses a unique schema and removes it afterward. Use `CHROMIUM_PATH` to select an existing Chromium executable. GitHub Actions runs both suites with a disposable PostgreSQL 17 service on pushes and pull requests targeting `devaro-v3-phase-2`.

## Hosting and privacy

The preview deploys only `devaro-v3-phase-2`. Railway's trial limits led to a single-container deployment in the older project's spare service slot. No tables, credentials or volumes are shared with other versions. Node 24 and PostgreSQL 17 run as separate unprivileged OS users. PostgreSQL uses a private Unix socket with peer authentication. Only Express is public. The startup script initializes a fresh cluster when needed and applies idempotent migrations. Use a single replica with its own persistent volume mounted at `/var/lib/postgresql/data`. Never point this preview at a previous version's database.

Railway builds `Dockerfile` with `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=8080` and `APP_ORIGIN=https://devaro-v3-preview-production.up.railway.app`. The container sets its own internal `DATABASE_URL`. Railway checks `/healthz` for both web and database readiness and retries failed starts up to five times. The entrypoint stops both processes when the container receives a termination signal. A local equivalent can be run without Railway.

```sh
docker build -t devaro-v3 .
docker run --name devaro-v3-local -p 127.0.0.1:8080:8080 -v devaro-v3-data:/var/lib/postgresql/data devaro-v3
```

Open [the local container](http://127.0.0.1:8080/). Local development uses HTTP. Public deployments require HTTPS and a configured origin. Passwords use bcrypt and HTTP-only sessions last seven days. The API checks account ownership for all operations, including bulk changes and undo. Deleted content is temporarily retained for undo. The server purges expired snapshots every minute while running.

## Known limitations

- This is a single-replica preview on a shared Railway trial. Credit or trial expiry can stop the service. Volume-backed deployments may have downtime. Keep independent backups for real data.
- An already open tab retains one pending change during a connection failure and retries automatically. Wait for it to sync before closing the tab or making another edit. Opening the app offline still requires a connection.
- Visible tabs check for updates every 45 seconds and when focused. If the account changes elsewhere, a stale edit may need review. Calendar dates use the viewer’s local day.
- The judge account is shared for evaluation. Use fictional data there. Sign up separately to test an empty workspace or account isolation.

The walkthrough uses fictional data and a synthetic voice generated with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M). The UI uses DM Sans via Fontsource and [Lucide icons](frontend/assets/lucide-license.txt).
