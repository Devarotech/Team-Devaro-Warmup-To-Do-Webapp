import { request, accountChanged } from "./api.js";

const afterLogin = location.hash === "#reminders" ? "/dashboard#reminders" : "/dashboard";
document.querySelector("#save-key a").href = afterLogin;
const form = document.querySelector("#account");
const password = form.elements.password;
const reveal = form.querySelector("#reveal");
const submit = form.querySelector("#submit");
const switchMode = form.querySelector("#switch");
const error = form.querySelector("#error");
let signup = false,
  recovery = false;
const $ = (s) => document.querySelector(s);
$("#forgot").onclick = async () => {
  recovery = true;
  signup = false;
  $("#recovery").hidden = false;
  $("#code").disabled = false;
  $("#forgot").hidden = true;
  $("#heading").textContent = "Reset password";
  $("#description").textContent = "Enter your email and the recovery key you saved.";
  $("#pass-title").textContent = "New password";
  $("#question").textContent = "Remember your password?";
  switchMode.textContent = "Sign in";
  password.value = "";
  showPassword(false);
  password.autocomplete = "new-password";
  password.placeholder = "At least 8 characters";
  error.textContent = "";
  submit.textContent = "Reset password";
  form.elements.email.focus();
  try {
    $("#mail-code").hidden = !(await request("/auth/recovery")).emailEnabled;
  } catch {}
};
$("#mail-code").onclick = async () => {
  $("#mail-code").disabled = true;
  try {
    $("#mail-status").textContent = (
      await request("/auth/email-code", "POST", { email: form.elements.email.value })
    ).message;
  } catch (err) {
    error.textContent = err.message;
  } finally {
    $("#mail-code").disabled = false;
  }
};

function showPassword(show) {
  password.type = show ? "text" : "password";
  reveal.setAttribute("aria-label", show ? "Hide password" : "Show password");
  reveal
    .querySelector("use")
    .setAttribute("href", "/assets/icons.svg#" + (show ? "eye-off" : "eye"));
}
reveal.onclick = () => showPassword(password.type === "password");
switchMode.onclick = () => {
  signup = !signup && !recovery;
  recovery = false;
  $("#recovery").hidden = $("#code").disabled = true;
  $("#code").value = "";
  $("#pass-title").textContent = "Password";
  $("#forgot").hidden = signup;
  $("#mail-status").textContent = "";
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
  submit.disabled = switchMode.disabled = $("#forgot").disabled = true;
  submit.textContent = "Please wait…";
  try {
    const values = Object.fromEntries(new FormData(form));
    const result = await request(
      recovery ? "/auth/recover" : signup ? "/auth/signup" : "/auth/login",
      "POST",
      values,
    );
    accountChanged();
    if (result.recoveryCode) {
      form.reset();
      form.hidden = true;
      $("#save-key").hidden = false;
      $("#new-key").textContent = result.recoveryCode;
      $("#save-key h2").focus();
      $("#download-key").onclick = () => {
        const a = document.createElement("a");
        a.download = "devaro-recovery.txt";
        a.href = URL.createObjectURL(
          new Blob(
            [
              "Devaro Tasks 3.0 • " +
                location.origin +
                "\n" +
                result.email +
                "\n" +
                result.recoveryCode +
                "\nKeep this key private.",
            ],
            { type: "text/plain" },
          ),
        );
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      };
    } else location.replace(afterLogin);
  } catch (err) {
    error.textContent = err.message;
    submit.disabled = switchMode.disabled = $("#forgot").disabled = false;
    submit.textContent = label;
  }
};
