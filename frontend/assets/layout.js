import { widgets, palettes, scenes } from "./widgets.js";
const $ = (s) => document.querySelector(s);
const defaults = [
  "overview-tasks",
  "agenda",
  "timer",
  "notes",
  "habits",
  "mini-calendar",
  "weather",
  "deadlines",
  "player",
];
export const productivity = () => ({
  order: defaults,
  hidden: defaults.slice(3),
  wide: [],
  scene: "glow",
  palette: document.documentElement.dataset.theme === "dark" ? "midnight" : "arctic",
});
const dark = (p) => p === "midnight" || p === "black";
let applied, signature;
export function applyLayout(layout, changed = false) {
  if (!layout) layout = productivity();
  const root = document.documentElement;
  root.dataset.palette = layout.palette;
  root.dataset.scene = layout.scene;
  if (applied !== layout.palette || changed) {
    document.dispatchEvent(
      new CustomEvent("studio-mode", { detail: dark(layout.palette) ? "dark" : "light" }),
    );
    applied = layout.palette;
  }
  root.dataset.density = layout.compact ? "compact" : "roomy";
  const shape = JSON.stringify([layout.order, layout.hidden, layout.wide]);
  if (shape === signature) return;
  signature = shape;
  const studio = $("#studio");
  studio.classList.toggle(
    "arranged",
    layout.wide?.length > 0 || layout.hidden.length > 0 || layout.order.join() !== defaults.join(),
  );
  if (layout.hidden.includes("player")) $("#audio").pause();
  const panes = layout.order.map((key) => $("#studio ." + key));
  for (const [i, key] of layout.order.entries()) {
    panes[i].classList.toggle("wide-pane", !!layout.wide?.includes(key));
    panes[i].hidden = layout.hidden.includes(key);
    studio.append(panes[i]);
  }
  $("#studio").dataset.layout = layout.order.filter((k) => !layout.hidden.includes(k)).join(" ");
  for (const control of document.querySelectorAll("[data-target]")) {
    control.hidden = layout.hidden.includes(control.dataset.target);
  }
}
export function layoutEditor(current, { el, fields, icon, select }) {
  current ||= productivity();
  const order = [...(current?.order || defaults)],
    hidden = new Set(current?.hidden || []);
  const wide = new Set(current?.wide || []);
  const presets = el("div", null, "preset-row");
  const preview = el("div", null, "desk-preview");
  preview.setAttribute("aria-label", "Layout preview");
  const group = el("fieldset", null, "palette-grid");
  group.append(el("legend", "Dashboard theme"));
  for (const [key, name] of Object.entries(palettes)) {
    const label = el("label"),
      choice = el("input");
    choice.type = "radio";
    choice.name = "palette";
    choice.value = key;
    choice.checked = key === (current?.palette || "arctic");
    const chip = el("span", null, "color-chip " + key);
    chip.append(icon("check"));
    label.append(choice, chip, el("span", name));
    group.append(label);
  }
  fields.append(el("strong", "Start with a layout"), presets, preview, group);
  const density = select(
    "Spacing",
    "spacing",
    [
      ["normal", "Comfortable"],
      ["tight", "Compact"],
    ],
    current?.compact ? "tight" : "normal",
  );
  select("Background", "scene", Object.entries(scenes), current?.scene || "glow");
  const panel = el("details", null, "widget-editor");
  panel.append(
    el("summary", "Arrange dashboard widgets"),
    el(
      "p",
      "Drag to reorder or use the arrows. Uncheck to hide. Toggle Auto or Full for desktop width.",
    ),
  );
  const rows = el("div", null, "widget-list");
  function miniature() {
    preview.replaceChildren();
    for (const k of order.filter((k) => !hidden.has(k))) {
      const cell = el("span", widgets[k]);
      cell.className = wide.has(k)
        ? "full"
        : ["overview-tasks", "habits"].includes(k)
          ? "double"
          : "";
      preview.append(cell);
    }
  }
  for (const [title, items] of [
    ["Minimal", ["overview-tasks", "timer"]],
    ["Productivity", defaults.slice(0, 3)],
    ["Advanced", defaults],
    ["Classic", Object.keys(widgets)],
  ]) {
    const b = el("button", title, "coach-action");
    b.type = "button";
    b.onclick = () => {
      hidden.clear();
      wide.clear();
      for (const k of defaults) if (!items.includes(k)) hidden.add(k);

      order.splice(0, order.length, ...items, ...hidden);

      draw();
    };
    presets.append(b);
  }
  let dragged;
  function control(text, symbol, fn) {
    const b = el("button", null, "icon");
    b.type = "button";
    b.title = text;
    b.setAttribute("aria-label", text);
    b.append(icon(symbol));
    b.onclick = fn;
    return b;
  }
  function move(key, i) {
    if (i < 0 || i >= order.length) return;
    order.splice(order.indexOf(key), 1);
    order.splice(i, 0, key);
    draw();
    rows.children[i].querySelector("input").focus();
  }
  function draw() {
    miniature();
    rows.replaceChildren();
    for (const [i, key] of order.entries()) {
      const row = el("div"),
        label = el("label"),
        check = el("input");
      row.draggable = true;
      row.ondragstart = (e) => {
        dragged = key;
        e.dataTransfer.setData("text/plain", key);
      };
      row.ondragover = (e) => {
        if (dragged) e.preventDefault();
      };
      row.ondragend = () => {
        dragged = null;
      };
      row.ondrop = (e) => {
        e.preventDefault();
        if (dragged) move(dragged, i);
        dragged = null;
      };
      check.type = "checkbox";
      check.checked = !hidden.has(key);
      check.onchange = () => {
        if (check.checked) hidden.delete(key);
        else hidden.add(key);
        miniature();
      };
      label.append(check, widgets[key]);
      row.append(
        icon("grip-vertical"),
        label,
        control("Move " + widgets[key] + " up", "arrow-up", () => move(key, i - 1)),
        control("Move " + widgets[key] + " down", "arrow-down", () => move(key, i + 1)),
      );
      row.children[2].disabled = !i;
      row.children[3].disabled = i === order.length - 1;
      const size = el("button", wide.has(key) ? "Full" : "Auto", "pane-size");
      size.type = "button";
      size.setAttribute("aria-label", "Full width for " + widgets[key]);
      size.setAttribute("aria-pressed", String(wide.has(key)));
      size.onclick = () => {
        if (wide.has(key)) wide.delete(key);
        else wide.add(key);
        size.textContent = wide.has(key) ? "Full" : "Auto";
        size.setAttribute("aria-pressed", String(wide.has(key)));
        miniature();
      };
      row.append(size);
      rows.append(row);
    }
  }
  draw();
  const reset = el("button", "Restore default widgets", "plan-link");
  reset.type = "button";
  reset.onclick = () => {
    order.splice(0, order.length, ...defaults);
    hidden.clear();
    wide.clear();
    for (const k of defaults.slice(3)) hidden.add(k);
    draw();
  };
  panel.append(rows, reset);
  fields.append(panel);
  return (form) => {
    if (hidden.size === order.length) throw Error("Keep at least one widget visible.");
    return {
      order,
      wide: [...wide],
      compact: density.value === "tight",
      hidden: [...hidden],
      palette: form.palette,
      scene: form.scene,
    };
  };
}
