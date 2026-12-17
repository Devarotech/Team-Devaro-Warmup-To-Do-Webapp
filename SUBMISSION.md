# Team Devaro ATF submission

[**Launch Devaro Tasks**](https://devaro-todo.netlify.app/) · [Source code](https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp/tree/devaro-netlify) · [README](README.md) · [Captioned demo](https://devaro-todo.netlify.app/demo)

Our to-do app keeps each person’s lists and tasks private and synchronized. Netlify serves the web interface, including Google sign-in and email recovery. The Express API and PostgreSQL database run on Railway. See the [setup instructions](README.md#local-setup) and [known limitations](README.md#known-limitations).

## Judge access

Use the email and password provided privately with the submission at [Sign in](https://devaro-todo.netlify.app/login). The shared test account starts with four lists, eight open tasks and four completed tasks. Changes are shared with other reviewers. Please use fictional data. You can also [register separately](https://devaro-todo.netlify.app/login?signup=1) to try a new private workspace.

## Two-minute check

1. **Sign in** and compare open counts beside the lists. On a phone, use the menu to open the sidebar.
2. **Create a list** named “Demo”, rename it and add two tasks. Edit the text of one task. Mark it done, check that it is crossed out and that the count drops to one, then reopen it.
3. **Test persistence** by refreshing and signing in from a different browser. Both browsers should show the same saved lists and tasks.
4. **Delete a task** in your test list. Start deleting that list, cancel once, then confirm. Undo is available for the last deletion for 60 seconds.
5. **Sign out** and open [the dashboard](https://devaro-todo.netlify.app/dashboard). It should send you to the login page. A separate new account starts empty.

## Extras

Try due dates, drag and drop, All, Open and Done filters, Clear completed, calendar view, repeating tasks, reminders, dark mode and keyboard navigation. To test email recovery, use **Forgot password?** with your own registered email. Open the Netlify confirmation or reset link within 15 minutes. Gmail may file it under Updates or Spam.

[Watch the 2 minute 28 second walkthrough with captions and transcript](https://devaro-todo.netlify.app/demo) or [download the video](https://devaro-todo.netlify.app/assets/devaro-tour.mp4). The recording shows the core workflow before the latest branding and sign-in updates. [GitHub Actions](https://github.com/Devarotech/Team-Devaro-Warmup-To-Do-Webapp/actions?query=branch%3Adevaro-netlify) runs the test suites on pushes to the submitted branch.
