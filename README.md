# Devaro Tasks 3.0

**Team Devaro · ATF To-Do List Challenge**

[Open the live app](https://devaro-todo.netlify.app/) · [Watch the demo](https://devaro-todo.netlify.app/demo) · [Review the submission](SUBMISSION.md) · [See CI results](https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp/actions?query=branch%3Adevaro-netlify)

Create an account, make a named list and add tasks. Check off an item to see the open count drop, or click its title to edit it. Lists, deadlines and completion status follow you across browsers. You can also search, filter, reorder, undo a deletion and schedule reminders. Judges can use the test account provided privately or create their own.

## Stack and hosting

The browser uses HTML, CSS and JavaScript. Netlify serves the interface and routes requests through a same-origin function to Node.js 24 and Express 5 on Railway. PostgreSQL 17 stores users, lists, tasks and sessions on a persistent volume. The API checks ownership, hashes passwords with bcrypt and uses HTTP-only session cookies. Netlify Identity handles Google sign-in and email reset links.

## Local setup

Install Git, Node.js 24, npm and PostgreSQL 17. Start PostgreSQL with a role that can create databases. Run the following in a shell.

```sh
git clone --single-branch --branch devaro-netlify https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp.git
cd Team-Devaro-Warmup-To-Do-Webapp
npm ci
createdb devaro_v3
createdb devaro_v3_test
cp .env.example .env
```

Set `DATABASE_URL` and `TEST_DATABASE_URL` in `.env` to the two matching local PostgreSQL connection strings. Keep them separate. Run `npm run db:init`, then `npm start`. Open [localhost](http://127.0.0.1:3000/), click **Get started free** and register with an email and password. The core app runs without cloud keys. For sample lists, run `npm run db:demo` in a second terminal.

Run `npm test` for API and database tests. Run `npx playwright install chromium`, then `npm run test:browser` and `npm run test:netlify` for browser tests. [The full guide](GUIDE.md) covers Docker, deployment and optional integrations.

## Known limitations

- An internet connection and the Railway service are required for accounts and saved tasks. The single server may be unavailable during restarts or if hosting credits expire.
- Other devices refresh on focus or at intervals of up to 45 seconds. Wait for changes to save before closing the tab.
- The shared test account contains fictional data. Keep personal information out of it. Use your own registered address to test [password recovery](https://devaro-todo.netlify.app/login?forgot=1).
- Google and email recovery require Netlify Identity. Task reminder emails need a separate sender. In-app reminders and calendar downloads work without one.
