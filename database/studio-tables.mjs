// Foreign key order for loading a Studio snapshot. Only these identifiers can enter SQL.
// Snapshots from older preview releases have neither board rows nor imported flags.
export function upgradeSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  return {
    ...snapshot,
    studio_boards: Object.hasOwn(snapshot, "studio_boards") ? snapshot.studio_boards : [],
    planner_entries: Array.isArray(snapshot.planner_entries)
      ? snapshot.planner_entries.map((row) => ({ imported: false, ...row }))
      : snapshot.planner_entries,
  };
}
export const tables = [
  "users",
  "sessions",
  "lists",
  "tasks",
  "identity_exchanges",
  "deletions",
  "push_identity",
  "reminder_channels",
  "reminder_verifications",
  "reminder_deliveries",
  "push_tests",
  "calendar_subscriptions",
  "planner_entries",
  "studio_boards",
];
