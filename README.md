# Devaro Tasks 2.0

[Open the Railway preview](https://devaro-v2-preview.up.railway.app/) · [Submission and walkthrough](SUBMISSION.md) · [Automated tests](https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp/actions?query=branch%3Adevaro-v2)

Team Devaro’s ATF warm-up is a private task manager built with browser JavaScript, HTML, CSS, Node.js 24, Express 5 and PostgreSQL. This preview runs from `devaro-v2` in a separate Railway project with its own database. Accounts and tasks from earlier versions stay separate. Use **Sign up** or the judge login supplied privately.

## Using the app

- Create a colored list, then **Add task**. Click a task’s name to change its text, due date, priority or list. The checkbox toggles completion.
- Choose a dashboard total or date view. Search within the current view using **/** and combine status, priority and due-date filters. **Clear completed** removes only completed tasks visible at confirmation.
- Drag the dotted handle to reorder. Keyboard users can focus a task and press **Alt + ↑** or **Alt + ↓**. The options menu also offers move buttons.
- Switch themes with the sun or moon. On a phone the menu opens the lists and account controls.

## Local setup

Install Node.js 24 LTS, npm and PostgreSQL 17 or later. With a local role that can create databases, run the following in a shell.

```sh
git clone --single-branch --branch devaro-v2 https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp.git
cd Team-Devaro-Warmup-To-Do-Webapp
npm ci
createdb devaro
createdb devaro_test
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

Both suites require `TEST_DATABASE_URL` and permission to create a temporary schema. Each suite starts Express locally, uses a unique schema and removes it afterward. Use `CHROMIUM_PATH` to select an existing Chromium executable. GitHub Actions runs both suites with a disposable PostgreSQL 17 service on pushes and pull requests targeting `devaro-v2`.

## Hosting and privacy

The Railway preview builds the branch with Node 24, runs `npm run db:init` before deployment, starts with `npm start`, and checks `/login`. Production settings include `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=8080`, `APP_ORIGIN=https://devaro-v2-preview.up.railway.app` and a private reference to `${{Postgres.DATABASE_URL}}`. Only the app has a public URL. Deployments use HTTPS, bcrypt hashes and seven-day HTTP-only cookies. PostgreSQL stores session digests. The API checks ownership on every list and task operation, including bulk changes.

## Known limitations

- An already open tab retains one pending change during a connection failure and retries automatically. Wait for it to sync before closing the tab or making another edit. Opening the app offline still requires a connection.
- Visible tabs check for updates every 45 seconds and when focused. If the account changes elsewhere, a stale edit may need review. Calendar dates use the viewer’s local day.
- The judge account is shared for evaluation. Use fictional data there. Sign up separately to test an empty workspace or account isolation.

The UI uses DM Sans via Fontsource and [Lucide icons](frontend/assets/lucide-license.txt).
