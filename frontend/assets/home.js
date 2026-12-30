// A local sample. No user information or API access is needed.
const sample = document.querySelector(".sample");
const tasks = [...sample.querySelectorAll("input")];
function updateSample() {
  const done = tasks.filter((task) => task.checked).length;
  const percentage = Math.round((100 * done) / tasks.length);
  sample.querySelector("#progress").textContent =
    done === tasks.length
      ? "All tasks complete!"
      : done + " of " + tasks.length + " tasks complete";
  sample.querySelector("#percent").textContent = percentage + "%";
  sample.querySelector(".value").setAttribute("stroke-dasharray", percentage + " 100");
  document.querySelector(".hint span").textContent =
    done === tasks.length ? "That’s the whole list!" : "Try checking one off!";
}
sample.addEventListener("change", updateSample);
window.addEventListener("pageshow", updateSample);

import { propose } from "./plan.js";
// This walkthrough uses the production scheduling algorithm locally.
const tour = document.querySelector("#studio-tour");
const part = (id) => tour.querySelector("#tour-" + id);
const steps = [
  [
    "Choose today’s priorities",
    "You have an hour before lunch and a call at 11:30. Find time for two tasks.",
    "Plan my day",
  ],
  [
    "Review your plan",
    "The call stays fixed. Check your proposed time blocks before adding them to your day.",
    "Apply plan",
  ],
  [
    "One task at a time",
    "Your plan is ready. Start with the brief and keep the rest for later.",
    "Start focus",
  ],
  [
    "Finish the brief",
    "In Studio, the timer follows you across devices. For this example, skip ahead and check off the task.",
    "Mark task done",
  ],
  [
    "A little progress",
    "You’ve earned the First step badge. Check Insights for your focus time and open Review to record a win.",
    "",
  ],
];
let step = 0;
function renderTour(index) {
  step = index;
  const [heading, description, next] = steps[index];
  part("heading").textContent = heading;
  part("text").textContent = description;
  part("count").textContent = "Sample day · " + (step + 1) + " of " + steps.length;
  part("next").textContent = next;
  part("back").disabled = step === 0;
  part("next").hidden = !next;
  part("signup").hidden = Boolean(next);
  const demo = part("example");
  demo.replaceChildren();
  function row(label, value, style = "") {
    const node = document.createElement("div");
    node.className = style;
    const title = document.createElement("strong");
    title.textContent = label;
    const tag = document.createElement("span");
    tag.textContent = value;
    node.append(title, tag);
    demo.append(node);
  }
  const tasks = [
    { id: 1, label: "Write project brief", estimate: 25, priority: "high" },
    { id: 2, label: "Send agenda", estimate: 10, priority: "medium" },
  ];
  const day = "2027-01-11";
  const events = [{ kind: "event", day, start: "11:30", end: "11:45" }];
  const { blocks } = propose({ tasks, events, day, start: "11:00", end: "12:00" });
  if (step === 3) row("Write project brief", "25:00", "tour-dial");
  else {
    for (const task of tasks) {
      const b = blocks.find((t) => t.id === task.id);
      if (task.id === 2 && step) row("Team call", "11:30 – 11:45", "tour-fixed");
      const done = step === 4 && task.id === 1;
      row(
        task.label,
        done ? "✓ Done" : step ? b.start + " – " + b.end : task.estimate + " min",
        done ? "tour-done" : "",
      );
    }
  }
}
function launchTour() {
  renderTour(0);
  tour.showModal();
}
for (const link of document.querySelectorAll('a[href$="#studio-tour"]'))
  link.onclick = (e) => {
    e.preventDefault();
    launchTour();
  };
part("close").onclick = () => tour.close();
part("back").onclick = () => renderTour(step - 1);
part("next").onclick = () => {
  renderTour(step + 1);
  if (part("next").hidden) part("signup").focus();
};
if (location.hash === "#studio-tour") launchTour();
