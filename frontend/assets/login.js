import { request, accountChanged } from "./api.js";

const form = document.querySelector("#account");
const password = form.elements.password;
const reveal = form.querySelector("#reveal");
const submit = form.querySelector("#submit");
const switchMode = form.querySelector("#switch");
const error = form.querySelector("#error");
let signup = false;

function showPassword(show) {
  password.type = show ? "text" : "password";
  reveal.setAttribute("aria-label", show ? "Hide password" : "Show password");
  reveal
    .querySelector("use")
    .setAttribute("href", "/assets/icons.svg#" + (show ? "eye-off" : "eye"));
}
reveal.onclick = () => showPassword(password.type === "password");
switchMode.onclick = () => {
  signup = !signup;
  form.querySelector("#name-field").hidden = !signup;
  form.elements.displayName.disabled = !signup;
  showPassword(false);
  password.value = "";
  password.autocomplete = signup ? "new-password" : "current-password";
  password.placeholder = signup ? "At least 8 characters" : "Enter your password";
  error.textContent = "";
  form.querySelector("#heading").textContent = signup ? "Create account" : "Welcome back";
  form.querySelector("#description").textContent = signup
    ? "Sign up to plan your day."
    : "Sign in to manage your lists and tasks.";
  form.querySelector("#question").textContent = signup
    ? "Already have an account?"
    : "Don’t have an account?";
  submit.textContent = signup ? "Create account" : "Sign in";
  switchMode.textContent = signup ? "Sign in" : "Sign up";
  form.elements.email.focus();
};

form.onsubmit = async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  error.textContent = "";
  const label = submit.textContent;
  submit.disabled = switchMode.disabled = true;
  submit.textContent = "Please wait…";
  try {
    const values = Object.fromEntries(new FormData(form));
    await request(signup ? "/auth/signup" : "/auth/login", "POST", values);
    accountChanged();
    location.replace("/dashboard");
  } catch (err) {
    error.textContent = err.message;
    submit.disabled = switchMode.disabled = false;
    submit.textContent = label;
  }
};
