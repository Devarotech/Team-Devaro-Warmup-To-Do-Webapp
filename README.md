# Devaro Tasks

[Open Devaro Tasks on Railway](https://devaro-atf-production.up.railway.app/) · Choose **Sign up** on your first visit. This app has its own accounts and lists.

Team Devaro’s ATF warm-up project. The `fullstack-javascript` branch runs a plain HTML, CSS and JavaScript interface and an Express API in one Node.js process. PostgreSQL stores accounts, sessions, lists and tasks. The production app on `main` has its own code and data.

## Run locally

Use Node.js 24 LTS, npm and a running PostgreSQL server. We tested with PostgreSQL 17. The following commands assume your local PostgreSQL role can create databases.

```sh
git clone --single-branch --branch fullstack-javascript https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp.git devaro-js
cd devaro-js
npm ci
createdb devaro
createdb devaro_test
cp .env.example .env
```

Edit `.env` to match your PostgreSQL setup. If your server requires a password, use the format `postgresql://USER:PASSWORD@localhost:5432/devaro` and URL-encode special characters. Set `TEST_DATABASE_URL` to the separate `devaro_test` database. Keep `.env` private and use fresh databases for this branch.

```sh
npm run db:init
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Select **Sign up** to make your own account. For a sample list with two open and two completed tasks, run `npm run db:demo` in another terminal. It creates a new local account and prints its generated login details once.

- `npm run db:init` creates missing tables and indexes. Running it again preserves existing rows.
- `npm run dev` restarts Express when server files change. Refresh the browser after editing HTML, CSS or client JavaScript.
- `npm test` starts a temporary HTTP server and runs the integration tests against `TEST_DATABASE_URL`. The test role needs permission to create a schema. Each run creates a unique schema and removes it on completion.

## Try the challenge

1. Create a list, rename it and add two tasks. Each list shows its own open count.
2. Edit a task, mark it complete and switch between **All**, **Open** and **Done**. Reopen it by selecting its checkbox again.
3. Refresh the page or sign in from a second browser. Refresh to see changes made on another device.
4. Cancel a deletion, then confirm one. Deleting a list also removes its tasks.
5. Sign out. The dashboard redirects to sign-in. A new account starts with an empty workspace.

## Code guide

| Path | Responsibility |
| --- | --- |
| `frontend/` | Sign-in, registration, responsive dashboard and browser modules |
| `backend/app.js` | Express routing, static files and error handling |
| `backend/routes/` | Account, list and task endpoints |
| `backend/session.js` | Session creation, lookup and expiry |
| `database/schema.sql` | Tables, constraints, indexes and cascading deletes |
| `tests/app.test.js` | Account, access control, data persistence and editing tests |

Passwords must be at least eight characters and fit bcrypt’s 72-byte limit. Express stores bcrypt hashes and issues a seven-day HTTP-only session cookie. Only the session token’s SHA-256 digest is stored in PostgreSQL. Queries use the signed-in account to check list ownership, including for tasks. The browser remembers the selected list ID for the tab.

## Hosting this branch separately

The Railway project `devaro-atf-javascript` connects the `devaro-atf` service to `fullstack-javascript`. Railway builds pushes to this branch with Node.js 24, runs `npm run db:init` before deployment and starts the app with `npm start`. The health check uses `/login`. Only the web service has a public endpoint. Its `DATABASE_URL` references `${{Postgres.DATABASE_URL}}` on the project's private network.

Use a separate Node.js service and PostgreSQL database. Run `npm ci`, set the service’s `DATABASE_URL`, run `npm run db:init` once, and start with `npm start`. Set `NODE_ENV=production`, `APP_ORIGIN` to the exact public HTTPS origin without a trailing slash, and `HOST=0.0.0.0` if required by your host. Serve the app and API together over HTTPS and redirect HTTP at the host. Production cookies require HTTPS.

The branch disables automatic Vercel deployments for `fullstack-javascript` in `vercel.json`. Railway stores its own database credentials. Accounts and lists from the app on `main` stay separate.

The interface uses DM Sans from Fontsource and [Lucide icons](frontend/assets/lucide-license.txt).
