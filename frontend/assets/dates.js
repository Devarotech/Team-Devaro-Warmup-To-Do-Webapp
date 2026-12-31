import { shift } from "./intelligence.js";
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
export function plannedDue(due, plan) {
  if (!due) return "No due date";
  const text = new Date(due + "T12:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(due.slice(0, 4) !== plan.slice(0, 4) ? { year: "numeric" } : {}),
  });
  return (
    (due < plan ? "Due before plan" : due === plan ? "Due on plan day" : "Due after plan") +
    " · " +
    text
  );
}
export function zonedParts(ms, zone) {
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const o = Object.fromEntries(format.formatToParts(ms).map(({ type, value }) => [type, value]));
  return { day: o.year + "-" + o.month + "-" + o.day, time: o.hour + ":" + o.minute };
}
// Offsets on both sides of a DST transition may differ. Reject a missing wall
// time and choose the later occurrence of a repeated one as PostgreSQL does.
export function instant(day, time, zone) {
  const stamp = Date.parse(day + "T" + time + ":00Z");
  if (!Number.isFinite(stamp)) return NaN;
  const candidates = [stamp - 86400000, stamp + 86400000].map((t) => {
    const clock = zonedParts(t, zone);
    return stamp + t - Date.parse(clock.day + "T" + clock.time + ":00Z");
  });
  const valid = candidates.filter((t) => {
    const local = zonedParts(t, zone);
    return local.day === day && local.time === time;
  });
  return valid.length ? Math.max(...valid) : NaN;
}
export function reminderPreview(due, daysBefore, time, zone) {
  if (!due || !time) return null;
  const day = shift(due, -Number(daysBefore));
  const ms = instant(day, time, zone);
  if (!Number.isFinite(ms)) return null;
  const text = new Date(ms).toLocaleDateString("en-GB", {
    timeZone: zone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return { ms, label: text + " at " + time + " · " + zone };
}
