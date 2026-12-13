# Team Devaro · ATF warm-up

**Devaro Tasks 2.0** helps people plan work in private lists, prioritize tasks and track deadlines on a phone or desktop.

| Deliverable | Location |
| --- | --- |
| Public HTTPS app | [Launch Devaro Tasks](https://devaro-v2-preview.up.railway.app/) |
| Source | [GitHub · devaro-v2](https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp/tree/devaro-v2) |
| Setup, hosting and known issues | [README](README.md) |
| Judge account | Supplied privately with the submission. Starts with four lists, eight open tasks and four completed tasks. |

## Two-minute walkthrough

1. **0:00–0:20** Sign in with the supplied judge account. Compare the task totals, open counts beside each list and the overdue view. Switch themes.
2. **0:20–0:50** Create a list called “Demo”, add two tasks and give one a due date and high priority. Rename the list. Edit a task, then move it with the handle or the options menu.
3. **0:50–1:15** Check one task off, switch between Open and Done and reopen it. Search by name and combine filters. Mark a demo task done and clear completed items **within that demo list**.
4. **1:15–1:40** Refresh or sign in on a second device. Check the saved order and open counts. Cancel a list deletion, then confirm deletion of the temporary demo list.
5. **1:40–2:00** Sign out and revisit the dashboard. It redirects to sign-in. A separate account starts with its own empty workspace.

## Implementation

Express serves the browser interface and JSON API over a single origin. A dedicated PostgreSQL database holds the preview’s accounts and tasks. The automated tests exercise account isolation, persistence, safe retries, dates, filters, reordering and phone layouts. [View test runs](https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp/actions?query=branch%3Adevaro-v2).

Keep passwords out of the public repository. Use a separate account for any real work.
