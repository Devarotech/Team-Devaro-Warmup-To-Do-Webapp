// Calendar arithmetic shared by the task editor and the server.
// Keep calendar dates independent of the host time zone and DST.
export const frequencies = {
  none: "Does not repeat",
  daily: "Every day",
  weekdays: "Weekdays",
  weekly: "Every week",
  fortnightly: "Every two weeks",
  monthly: "Every month",
  yearly: "Every year",
};

export function nextDue(due, repeat, anchorDay) {
  if (!due || !repeat || repeat === "none" || !Object.hasOwn(frequencies, repeat)) return null;
  const d = new Date(due + "T00:00:00Z");
  if (!Number.isFinite(d.getTime())) return null;
  if (repeat === "monthly" || repeat === "yearly") {
    // The 31st can become the 28th in February, then the 31st again in March.
    const day = anchorDay ?? d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + (repeat === "monthly" ? 1 : 12), 1);
    const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, lastDay));
  } else {
    d.setUTCDate(d.getUTCDate() + (repeat === "weekly" ? 7 : repeat === "fortnightly" ? 14 : 1));
    if (repeat === "weekdays")
      while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.getUTCFullYear() > 9999 ? null : d.toISOString().slice(0, 10);
}

export function reminderTime(reminder) {
  return Date.parse(reminder.snoozedUntil ?? reminder.at);
}

export function remindersFor(tasks, now = Date.now()) {
  const groups = { due: [], upcoming: [], dismissed: [] };
  for (const task of tasks) {
    const reminder = task.schedule?.reminder;
    if (task.done || !reminder) continue;
    const at = reminderTime(reminder);
    const group = reminder.dismissed ? "dismissed" : at <= now ? "due" : "upcoming";
    groups[group].push({ task, reminder, at });
  }
  for (const rows of Object.values(groups)) rows.sort((a, b) => a.at - b.at);
  return groups;
}
