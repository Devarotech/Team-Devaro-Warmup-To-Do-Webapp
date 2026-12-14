import { request } from "./api.js";
const token = location.hash.slice(1);
history.replaceState(null, "", "/unsubscribe");
const result = document.querySelector("#result");
document.querySelector("#stop-email").onsubmit = async (e) => {
  e.preventDefault();
  const button = e.currentTarget.querySelector("button");
  button.disabled = true;
  try {
    await request("/notifications/unsubscribe", "POST", { token });
    document.querySelector("h2").textContent = "Email reminders off";
    result.textContent = "You can turn them on again from the bell in Devaro.";
    button.hidden = true;
  } catch (error) {
    result.textContent = error.message;
    button.disabled = false;
  }
};
