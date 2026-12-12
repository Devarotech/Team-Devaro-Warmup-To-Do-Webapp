# Devaro Tasks

**Team Devaro · ATF Warm-Up Challenge**

[Open the app on Cloudflare](https://devaro-tasks.devrotech-0257.chatgpt.site/) · [Open on Vercel](https://devaro-atf.vercel.app/)

Both links use the same accounts and tasks. Sign in separately on each domain. If Vercel times out on your network, use the Cloudflare link.

Sign up with an email and a password of 8–128 characters. Create private lists, rename them or confirm their deletion. Add, edit, complete, reopen and delete tasks. Each list shows its open count. Use All, Open and Done to filter the current list.

## Stack and hosting

Cloudflare Workers hosts the full application through ChatGPT Sites. Vercel serves a newer version of the React and TypeScript interface built with Vite and forwards `/api` to the same Vinext API. Cloudflare D1 stores accounts, lists, tasks and sessions. The API scopes list and task queries to the signed-in user.

Passwords use salted PBKDF2-SHA256 hashes. An HTTP-only cookie with a seven-day lifetime holds a random session token. The server stores its hash and revokes the session on sign-out.

## Run locally

Install Node.js 24 with npm and Git. No cloud account or API key is required.

```sh
git clone https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp.git
cd Team-Devaro-Warmup-To-Do-Webapp
npm ci
npm run build
npm run db:init
npm start
```

Open the local URL printed by Wrangler, usually http://127.0.0.1:8787, and select **Sign up**. Run `npm run db:init` only once per new local database. Wrangler persists local data in `.wrangler/state`. After editing the source, stop the server, rebuild and restart it.

## Tests and deployment

- `npm test` runs the API and SQL migration against in-memory SQLite. It checks authentication, expiry, ownership, list and task changes, and deletion.
- `npm run typecheck` checks the TypeScript code.
- Vercel runs both checks before `npm run build:vercel` and serves `web-dist`. Pushes to `main` deploy to Vercel. The API, D1 migrations and Cloudflare interface deploy separately through Sites. Keep that deployment running.
- For a smoke test, create a list and complete a task. Sign in on a second device to check the result. Sign out, refresh and confirm that only the sign-in screen appears.

## Optional Netlify hosting

Import this repository into a signed-in Netlify account. The included `netlify.toml` runs both checks, builds the Vite interface on Node.js 24 and forwards `/api` to the existing production service. This shares the live database. Use sample accounts for tests. An anonymous CLI upload omits the proxy configuration and cannot sign in.

After deploying, verify sign-in, a task update, refresh and sign-out on the Netlify URL.

## Known limitations

Refresh to see changes from another device. Email verification, password recovery and list sharing are unavailable. The Cloudflare interface may differ from the Vite build. Vercel previews also use production data.

Share the judge login separately and use sample data only in that account. The optional server-side `DEMO_HASH` setting seeds the original demo account once. Leave it unset for a fresh local database. Keep credentials and secrets out of Git.
