# Team Devaro · ATF warm-up

**Devaro Tasks 3.0** helps people plan work in private lists, prioritize tasks and track deadlines on a phone or desktop.

| Deliverable                     | Location                                                                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Public HTTPS app                | [Launch Devaro Tasks](https://devaro-v3-preview-production.up.railway.app/)                                                                                                    |
| Source                          | [GitHub · devaro-v3-phase-2](https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp/tree/devaro-v3-phase-2)                                                             |
| Setup, hosting and known issues | [README](README.md)                                                                                                                                                            |
| Video                           | [Captioned walkthrough (2m 28s)](https://devaro-v3-preview-production.up.railway.app/demo) · [MP4](https://devaro-v3-preview-production.up.railway.app/assets/devaro-tour.mp4) |
| Judge account                   | Supplied privately with the submission. Starts with four lists, eight open tasks and four completed tasks.                                                                     |

## Two-minute live demonstration

1. **0:00–0:20** Sign in with the supplied judge account. Compare the task totals, open counts beside each list and the overdue view. Open Calendar, then select a day with the arrow keys.
2. **0:20–0:50** Create a list called “Demo”, add two tasks and give one a due date and high priority. Rename the list. Add a description and checklist to one task, then move it with the handle or the options menu.
3. **0:50–1:15** Check one task off, switch between Open and Done and reopen it. Search by name and combine filters. Mark a demo task done and clear completed items **within that demo list**.
4. **1:15–1:40** Refresh or sign in on a second device. Check the saved order and open counts. Cancel a list deletion, then confirm deletion of the temporary demo list. Choose Undo to restore it.
5. **1:40–2:00** Sign out and revisit the dashboard. It redirects to sign-in. A separate account starts with its own empty workspace.

## Scheduling demonstration

Set **Repeat** to **Every week** and **Remind me** to **On due date**. Pick a reminder time earlier today. Check the bell, snooze the reminder and mark the task complete. Calendar shows the next occurrence one week later. The original entry stays in the completed list.

## Implementation

Express serves the browser interface and JSON API over a single origin. A dedicated PostgreSQL database holds the preview’s accounts and tasks. The automated tests exercise account isolation, persistence, recovery, undo, accessibility, safe retries, dates, filters, reordering and phone layouts. [View test runs](https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp/actions?query=branch%3Adevaro-v3-phase-2).

Keep passwords out of the public repository. Use a separate account for any real work.
