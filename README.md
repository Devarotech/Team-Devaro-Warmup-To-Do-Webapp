# Team-Devaro-Warmup-To-Do-Webapp
A responsive, full-stack To-Do List web app built by Team Devaro for the ATF Warm-Up Challenge. Features secure authentication, private task lists, task creation, editing, deletion, completion tracking, and persistent database storage.

**[Open Devaro Tasks — ATF submission](https://devaro-tasks.devrotech-0257.chatgpt.site)**

[Alternate Vercel link](https://team-devaro-warmup-to-do-webapp.vercel.app)

## Stack and hosting

The primary site serves the React and TypeScript interface and API together. Vercel hosts a second copy of the interface built with Vite. The Vinext API runs on Cloudflare Workers through ChatGPT Sites and stores data in D1. The API derives salted password hashes with Web Crypto PBKDF2-SHA256. A seven-day HTTP-only cookie identifies a server session. The database stores only the session token hash. List and item queries use the authenticated owner.

## Run locally

Use Node.js 24 and npm. From the project root, run the following commands in order.

```sh
npm ci
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_tasks.sql
npm start
```

Open the local URL printed by Wrangler and select Sign up. The schema command is for the first run only. Local data stays in .wrangler/state and is separate from production. Rebuild after source edits. No external credentials are required for local use.

## Checks

Run `node test.mjs` to exercise the API and migration in memory with a SQLite adapter. Run `npx tsc --noEmit` to check types. To check a deployment, create two accounts in separate browsers, check that lists stay private, refresh, sign out and sign back in. Verify the open count changes when a task is completed or reopened.

## Limitations

Changes from another device appear on refresh. Email verification, password recovery and list sharing are outside this version. The judge login is supplied separately. Use only sample data in the shared demo.

The hosted app optionally seeds a demo user and four tasks once using the DEMO_HASH secret (salt and PBKDF2 digest separated by a colon). Leave it unset locally to start with an empty database.

## GitHub and Vercel

Vercel builds from the repository root on pushes to `main`. The included vercel.json builds the React interface with npm run build:vercel and serves web-dist. Vercel forwards /api to the existing HTTPS backend. Leave the original deployment online. No database secrets or demo credentials belong in Vercel or GitHub.

The two domains share users and tasks. Sign in separately on each domain. Updates to the primary site, including interface changes, API changes and migrations, require a separate deployment to the existing Cloudflare host. Vercel previews also use production data, so use sample accounts only. Verify sign-in, refresh, task changes and sign-out on the final domain before sharing it.
