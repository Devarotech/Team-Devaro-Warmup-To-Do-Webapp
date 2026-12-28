# Devaro Studio

This development branch extends Team Devaro’s [ATF app](https://devaro-todo.netlify.app/) with a daily planner. The ATF website and its walkthrough show the earlier version. Studio runs separately.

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

## Daily planning

- Select a date in **Overview** to see events and open tasks due that day. Use the plus button beside the schedule to block out time. **Calendar** shows the same events alongside task lists.
- Click a task to edit it or the star to flag it. Open **All tasks** to reorder items, manage subtasks and reminders, or clear completed work.
- Add a note or habit with the plus button. Click a title to change it. Select a habit’s daily circle to record a check. Week arrows show previous weeks.
- Start a focus timer, change its length or switch to a break. The timer survives a reload in the same browser. Use the player for the original instrumental or rain track.
- Click the weather city to search or change location. Click the unit to switch between Celsius and Fahrenheit. The initial city is Lagos. No device location permission is requested.

## Implementation and limits

The interface uses HTML, CSS, SVG and JavaScript modules. A Node.js and Express API serves private data from PostgreSQL. Session cookies are HTTP-only and passwords are hashed with bcrypt. Events, notes and habits share the account revision and retry checks already used by task edits. The dashboard refreshes on focus and at intervals of up to 45 seconds. Timers, theme, city, temperature unit and profile photo stay on the current device. Event times follow local clock time. Changing time zones keeps the same wall-clock hour.

The server retrieves forecasts and city matches from [Open-Meteo](https://open-meteo.com/), with a 15-minute cache. The weather panel is optional and needs internet access. Check provider terms before commercial use. Google and email reset links require a configured Netlify Identity project. Local password recovery uses the saved key. In-app reminders and calendar downloads work without an email provider. Task email reminders require a separate sender.

The original deployment uses a Netlify frontend and same-origin function with an Express API on Railway. **Use separate hosting and a separate database for Studio.** For a separate deployment, set the Netlify function variables `STUDIO_PUBLIC_ORIGIN` to the new site’s HTTPS origin and `STUDIO_API_ORIGIN` to the new Express HTTPS origin, each without a trailing slash. The function refuses to run without these values. Initialize the new database schema and configure a separate Identity project if desired. See [the existing deployment notes](GUIDE.md) for the earlier release.

## Tests

```sh
npm test
npx playwright install chromium
npm run test:studio
npm run test:browser
npm run test:netlify
```

Database tests create and remove isolated schemas in the test database. The browser suite uses simulated Identity and delivery providers. The Studio test supplies a repeatable weather forecast. The Netlify test runs the local function and a local API without changing hosting.
