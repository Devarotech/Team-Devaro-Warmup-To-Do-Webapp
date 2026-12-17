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
