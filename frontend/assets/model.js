// Calendar dates stay in the user's time zone, even around midnight and DST.
export function todayKey(now = new Date()) {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}
export function dateLabel(value, today) {
  if (!value) return "";
  if (value === today) return "Today";
  const date = new Date(value + "T12:00:00");
  const tomorrow = new Date(today + "T12:00:00");
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (value === todayKey(tomorrow)) return "Tomorrow";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: value.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
  });
}
export function matchesDate(task, when, today) {
  if (when === "today") return task.dueDate === today;
  if (when === "overdue") return !task.done && task.dueDate && task.dueDate < today;
  if (when === "upcoming") return task.dueDate > today;
  if (when === "none") return !task.dueDate;
  return true;
}
export function selectTasks(tasks, { view, status, date, priority, query, selected }, today) {
  const term = query.toLowerCase().trim();
  return tasks.filter((t) => {
    if (
      view !== "overview" &&
      view !== "all" &&
      view !== t.listId &&
      !(view === "calendar" && t.dueDate === selected) &&
      !(["today", "upcoming", "overdue"].includes(view) && matchesDate(t, view, today))
    )
      return false;
    if (status === "Starred" ? !t.starred : status !== "All" && t.done !== (status === "Done"))
      return false;
    if (priority && priority !== t.priority) return false;
    if (!matchesDate(t, date, today)) return false;
    return (
      !term ||
      [t.label, t.listName, t.description, ...(t.subtasks ?? []).map((s) => s.label)].some((text) =>
        text?.toLowerCase().includes(term),
      )
    );
  });
}
export function orderAfterMove(tasks, from, to) {
  const ids = tasks.map((t) => t.id);
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  return ids;
}
