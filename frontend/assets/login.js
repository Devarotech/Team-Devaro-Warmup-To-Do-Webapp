import { todayKey } from "./model.js";
import { request, accountChanged } from "./api.js";

const $ = (s) => document.querySelector(s);
const form = $("#account"),
  password = $("#password"),
  submit = $("#submit"),
  reveal = $("#reveal"),
  error = $("#error"),
  email = $("#email"),
  status = $("#status");
const switchMode = $("#switch"),
  forgot = $("#forgot");
let mode = "login",
  resendTimer,
  access,
  resetCode,
  demo = false,
  emailLinks = false,
  identityOrigin;
let afterLogin = location.hash === "#reminders" ? "/dashboard#reminders" : "/dashboard";
const googleAttempt = "devaro.google.start";
const flows = {
  login: ["Welcome back", "Sign in to your Devaro workspace.", "Sign in"],
  signup: ["Create account", "Sign up to plan your day.", "Create account"],
  send: [
    "Forgot password?",
    "Enter the email address you used for Devaro. We’ll send a link to choose a new password.",
    "Send reset link",
  ],
  key: [
    "Reset password",
    "Enter your email, saved recovery key and a new password.",
    "Reset password",
  ],
  reset: [
    "Choose a new password",
    "Use at least 8 characters. Resetting signs you out on other devices.",
    "Reset password",
  ],
  link: [
    "Connect Google",
    "You already have a Devaro account with this email. Enter your Devaro password once to connect Google.",
    "Connect and sign in",
  ],
  google: [
    "Continue with Google",
    "Confirm the Google account you want to use for Devaro.",
    "Continue",
  ],
};

function showPassword(show) {
  password.type = $("#confirm").type = show ? "text" : "password";
  reveal.setAttribute("aria-label", show ? "Hide password" : "Show password");
  reveal
    .querySelector("use")
    .setAttribute("href", "/assets/icons.svg#" + (show ? "eye-off" : "eye"));
}
reveal.onclick = () => showPassword(password.type === "password");
function busy(active) {
  for (const button of form.querySelectorAll("button")) button.disabled = active;
  submit.textContent = active ? "Please wait…" : flows[mode][2];
}
function render(next, focus = true) {
  clearTimeout(resendTimer);
  mode = next;
  const signup = next === "signup",
    reset = next === "reset",
    key = next === "key",
    send = next === "send";
  const google = next === "google" || next === "link",
    isNew = signup || reset || key;
  if (!google) access = null;
  if (!reset) resetCode = null;
  const [title, description] = flows[next];
  $("#heading").textContent = title;
  $("#description").textContent = description;
  document.title = "Devaro Studio | " + (next === "login" ? "Sign in" : title);
  error.textContent = status.textContent = $("#mail-status").textContent = "";
  $("#remember-row").hidden = next !== "login";
  alternatives();
  $("#name-field").hidden = $("#displayName").disabled = !signup;
  $("#recovery").hidden = $("#code").disabled = !key;
  $("#password-field").hidden = password.disabled = send || next === "google";
  $("#confirm-field").hidden = $("#confirm").disabled = !(reset || key);
  $("#code").value = password.value = $("#confirm").value = "";
  $("#pass-title").textContent =
    reset || key ? "New password" : next === "link" ? "Devaro password" : "Password";
  email.readOnly = google || reset;
  password.autocomplete = isNew ? "new-password" : "current-password";
  password.placeholder = isNew ? "At least 8 characters" : "Password";
  showPassword(false);
  forgot.hidden = next !== "login" && next !== "link";
  $("#question").textContent =
    next === "login" ? "Don’t have an account?" : signup ? "Already have an account?" : "";
  switchMode.textContent = next === "login" ? "Sign up" : signup ? "Sign in" : "Back to sign in";
  $("#other-recovery").hidden = !send && !(key && emailLinks);
  $("#other-recovery").textContent = send
    ? "Use a recovery key instead"
    : "Send me a reset link instead";
  busy(false);
  if (focus) $("#heading").focus();
}
function alternatives() {
  const main = mode === "login" || mode === "signup";
  $("#social").hidden = !main || !identityOrigin;
  $("#explore").hidden = !demo || mode !== "login";
  $("#alternative").hidden = $("#social").hidden && $("#explore").hidden;
}
$("#explore").onclick = async () => {
  busy(true);
  try {
    complete(await request("/auth/try", "POST", { day: todayKey() }));
  } catch (err) {
    error.textContent = err.message;
    busy(false);
  }
};
const methods = request("/auth/identity")
  .then(({ origin, demo: enabled, download, googleEnabled = true, emailEnabled = true }) => {
    if (download) $("#download-source").hidden = false;
    demo = enabled;
    emailLinks = Boolean(origin && emailEnabled);
    if (origin && googleEnabled) {
      identityOrigin = new URL(origin).origin;
    }
    alternatives();
  })
  .catch(() => {});
switchMode.onclick = () => render(mode === "login" ? "signup" : "login");
$("#other-recovery").onclick = () => render(mode === "send" ? "key" : "send");
forgot.onclick = async () => {
  busy(true);
  await methods;
  render(emailLinks ? "send" : "key");
};
request("/auth/recovery")
  .then(({ emailEnabled }) => ($("#mail-code").hidden = !emailEnabled))
  .catch(() => {});
$("#mail-code").onclick = async () => {
  $("#mail-code").disabled = true;
  try {
    $("#mail-status").textContent = (
      await request("/auth/email-code", "POST", { email: email.value })
    ).message;
    if (mode === "key") $("#code").focus();
  } catch (err) {
    error.textContent = err.message;
  } finally {
    $("#mail-code").disabled = false;
  }
};
$("#google").onclick = () => {
  if (identityOrigin !== location.origin) {
    location.assign(
      identityOrigin + "/login?google=1" + (afterLogin.endsWith("#reminders") ? "#reminders" : ""),
    );
    return;
  }
  try {
    sessionStorage.setItem(
      googleAttempt,
      JSON.stringify({ time: Date.now(), reminders: afterLogin.endsWith("#reminders") }),
    );
    busy(true);
    location.assign("/.netlify/identity/authorize?provider=google");
  } catch {
    busy(false);
    error.textContent = "Allow site storage to sign in with Google.";
  }
};
function complete(result) {
  accountChanged();
  $("#save-key a").href = afterLogin;
  access = resetCode = null;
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
            "Devaro Studio • " +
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
}

email.addEventListener("input", () => {
  if (mode === "send" && status.textContent) {
    clearTimeout(resendTimer);
    status.textContent = "";
    busy(false);
  }
});

form.onsubmit = async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  error.textContent = status.textContent = "";
  if (!email.checkValidity()) {
    error.textContent = "Enter a valid email address.";
    email.focus();
    return;
  }
  if (!$("#confirm").disabled && password.value !== $("#confirm").value) {
    error.textContent = "The passwords don’t match.";
    $("#confirm").focus();
    return;
  }
  busy(true);
  try {
    if (mode === "send") {
      const address = email.value.trim();
      const result = await request("/auth/send-link", "POST", { email: address });
      busy(false);
      if (email.value.trim() !== address) return;
      status.textContent = /@(gmail|googlemail)\.com$/i.test(address)
        ? "If this address is registered, look for an email from no-reply@netlify.com in Gmail. Check Updates and Spam too. Open the reset or confirmation link within 15 minutes."
        : result.message;
      const retryAt = Date.now() + 60000;
      const updateButton = () => {
        const seconds = Math.ceil((retryAt - Date.now()) / 1000);
        submit.disabled = seconds > 0;
        submit.textContent = seconds > 0 ? `Send again in ${seconds}s` : "Send again";
        if (seconds > 0) resendTimer = setTimeout(updateButton, 1000);
      };
      updateButton();
      return;
    }
    if (mode === "google" || mode === "link") {
      complete(
        await request("/auth/google", "POST", {
          access,
          password: mode === "link" ? password.value : undefined,
        }),
      );
      return;
    }
    const values = Object.fromEntries(new FormData(form));
    if (mode === "login") values.remember = $("#remember").checked;
    if (mode === "reset") values.code = resetCode;
    const path = mode === "key" || mode === "reset" ? "recover" : mode;
    complete(await request("/auth/" + path, "POST", values));
  } catch (err) {
    busy(false);
    error.textContent = err.message;
    if (mode === "reset" && err.message.includes("expired")) {
      render("send");
      error.textContent = "Your link expired. Request a new one.";
    }
  }
};

async function handleReturn() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const hasGoogle = hash.has("access_token"),
    recovery = hash.has("recovery_token");
  if (
    !hasGoogle &&
    !recovery &&
    !hash.has("confirmation_token") &&
    !hash.has("error") &&
    !hash.has("error_description")
  ) {
    if (new URLSearchParams(location.search).has("google")) {
      history.replaceState(null, "", "/login" + location.hash);
      await methods;
      if (identityOrigin === location.origin) $("#google").click();
    }
    return;
  }
  // Remove the fragment before any request. Keep proofs only in this tab’s memory.
  history.replaceState(null, "", "/login");
  busy(true);
  try {
    if (recovery || hash.has("confirmation_token")) {
      const { email: address, code } = await request("/auth/verify-link", "POST", {
        type: recovery ? "recovery" : "signup",
        token: hash.get(recovery ? "recovery_token" : "confirmation_token"),
      });
      email.value = address;
      resetCode = code;
      render("reset");
    } else {
      const attempt = JSON.parse(sessionStorage.getItem(googleAttempt) || "null");
      sessionStorage.removeItem(googleAttempt);
      if (!hasGoogle || !attempt || Date.now() - attempt.time > 600000)
        throw Error("Google sign-in was cancelled or expired. Please try again.");
      if (attempt.reminders) afterLogin = "/dashboard#reminders";
      access = hash.get("access_token");
      const result = await request("/auth/google/preview", "POST", { access });
      email.value = result.email;
      render(result.link ? "link" : "google");
      if (result.newAccount) submit.textContent = "Create account with Google";
    }
  } catch (err) {
    render(recovery || hash.has("confirmation_token") ? "send" : "login");
    error.textContent = err.message;
  }
}
const params = new URLSearchParams(location.search);
render(params.has("signup") ? "signup" : "login", false);
if (params.has("forgot") && !location.hash && !params.has("google")) {
  history.replaceState(null, "", "/login");
  forgot.click();
} else {
  handleReturn();
}
