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
  methodsFailed = false,
  identityOrigin;
let afterLogin = location.hash === "#reminders" ? "/dashboard#reminders" : "/dashboard";
const googleAttempt = "devaro.google.start";
const flows = {
  login: ["Welcome back", "Sign in to your Studio workspace.", "Sign in"],
  signup: ["Create account", "Create your own Studio workspace.", "Create account"],
  send: [
    "Forgot password?",
    "Enter your Studio email address. We’ll send you a link to choose a new Studio password.",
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
    "This email already has a Studio workspace. Enter your Studio password once to connect Google. Keep your Google password private.",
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
  $("#otp-field").hidden = $("#otp").disabled = true;
  $("#otp").value = "";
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
  $("#open-gmail").hidden = true;
  $("#password-guide").hidden = true;
  $("#remember-row").hidden = next !== "login";
  $("#password-hint").hidden = !signup;
  if (isNew)
    password.setAttribute(
      "aria-describedby",
      signup ? "password-hint password-guide" : "password-guide",
    );
  else password.removeAttribute("aria-describedby");
  alternatives();
  $("#name-field").hidden = $("#displayName").disabled = !signup;
  $("#recovery").hidden = $("#code").disabled = !key;
  $("#password-field").hidden = password.disabled = send || next === "google";
  $("#confirm-field").hidden = $("#confirm").disabled = !(reset || key);
  $("#code").value = password.value = $("#confirm").value = "";
  $("#pass-title").textContent = isNew ? "New Studio password" : "Studio password";
  email.readOnly = google || reset;
  password.autocomplete = isNew ? "new-password" : "current-password";
  password.placeholder = reset || key ? "New password" : "Studio password";
  showPassword(false);
  forgot.hidden = !["login", "signup", "link"].includes(next);
  $("#question").textContent =
    next === "login" ? "Don’t have an account?" : signup ? "Already have an account?" : "";
  switchMode.textContent = next === "login" ? "Sign up" : signup ? "Sign in" : "Back to sign in";
  $("#other-recovery").hidden = !send && !(key && (emailLinks || methodsFailed));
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
  $("#provider-notice").hidden = !methodsFailed || !(main || mode === "key" || mode === "send");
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
async function discoverMethods() {
  try {
    const config = await request("/auth/identity");
    if (!config.unavailable) return config;
  } catch {
    // A cold function or a lost response must not permanently hide both options.
  }
  if (location.origin !== "https://devaro-studio.netlify.app")
    throw Error("Provider settings unavailable");
  const response = await fetch("/.netlify/identity/settings", {
    cache: "no-store",
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) throw Error("Provider settings unavailable");
  const settings = await response.json();
  const open = settings.disable_signup === false;
  return {
    origin: location.origin,
    googleEnabled: open && settings.external?.google === true,
    emailEnabled: open && settings.external?.email === true && settings.autoconfirm === false,
  };
}
async function loadMethods() {
  try {
    const {
      origin,
      demo: enabled,
      download,
      googleEnabled = true,
      emailEnabled = true,
    } = await discoverMethods();
    if (download) $("#download-source").hidden = false;
    demo = enabled;
    emailLinks = Boolean(origin && emailEnabled);
    identityOrigin = origin && googleEnabled ? new URL(origin).origin : null;
    methodsFailed = false;
  } catch {
    methodsFailed = true;
  }
  alternatives();
}
let methods = loadMethods();
$("#retry-methods").onclick = async () => {
  busy(true);
  methods = loadMethods();
  await methods;
  busy(false);
  if (mode === "key" && emailLinks) render("send");
};
switchMode.onclick = () => render(mode === "login" ? "signup" : "login");
$("#other-recovery").onclick = () => render(mode === "send" ? "key" : "send");
forgot.onclick = async () => {
  busy(true);
  await methods;
  if (methodsFailed) await (methods = loadMethods());
  render(emailLinks || methodsFailed ? "send" : "key");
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
    $("#open-gmail").hidden = true;
    status.textContent = "";
    busy(false);
  }
});

function checkNewPassword() {
  if (!["signup", "reset", "key"].includes(mode)) return "";
  const value = password.value;
  if (!value.trim() || [...value].length < 8)
    return "Use at least 8 characters for your Studio password.";
  if (new TextEncoder().encode(value).length > 72)
    return "Shorten your password to 72 bytes or fewer. Some characters use several bytes.";
  return "";
}
function passwordFeedback() {
  const guide = $("#password-guide");
  const problem = checkNewPassword();
  const confirmation = $("#confirm");
  const mismatch =
    !confirmation.disabled && confirmation.value && password.value !== confirmation.value;
  guide.hidden = !password.value || !["signup", "key", "reset"].includes(mode);
  guide.textContent =
    problem ||
    (mismatch
      ? "Passwords don’t match yet."
      : confirmation.value
        ? "Passwords match."
        : "Password length looks good.");
  guide.classList.toggle("ready", !problem && !mismatch);
}
password.addEventListener("input", passwordFeedback);
$("#confirm").addEventListener("input", passwordFeedback);

form.onsubmit = async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  error.textContent = status.textContent = "";
  $("#open-gmail").hidden = true;
  if (!email.checkValidity()) {
    error.textContent = "Enter a valid email address.";
    email.focus();
    return;
  }
  if (checkNewPassword()) {
    error.textContent = checkNewPassword();
    password.focus();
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
      const gmail = /@(gmail|googlemail)\.com$/i.test(address);
      $("#open-gmail").hidden = !gmail;
      status.textContent = gmail
        ? "If this address is registered in Studio, check Gmail for a Netlify email. Open “Confirm your mail” or “Reset Password” within 15 minutes. Check Updates and Spam too."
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
          otp: $("#otp").value,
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
    if (err.status === 428) {
      $("#otp-field").hidden = $("#otp").disabled = false;
      $("#otp").value = "";
      $("#otp").focus();
    }
    busy(false);
    error.textContent = err.message;
    if (mode === "login" && err.status === 401 && identityOrigin)
      error.textContent =
        "Incorrect email or Studio password. If you signed up with Google, choose Continue with Google.";
    if (mode === "signup" && err.status === 409)
      error.textContent =
        "There’s already a Studio account for this email. Sign in or choose Forgot password.";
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
      else
        error.textContent = "Google sign-in is unavailable. Try again or use your Studio password.";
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
      if (!hasGoogle)
        throw Error(
          hash.get("error") === "access_denied"
            ? "Google sign-in was cancelled. Choose Continue with Google to try again."
            : "Google couldn’t finish signing you in. Try again in your browser or use your Studio password.",
        );
      if (!attempt || !Number.isFinite(attempt.time) || Date.now() - attempt.time > 600000)
        throw Error("Start Google sign-in again in this tab and finish within 10 minutes.");
      if (attempt.reminders) afterLogin = "/dashboard#reminders";
      access = hash.get("access_token");
      const result = await request("/auth/google/preview", "POST", { access });
      email.value = result.email;
      render(result.link ? "link" : "google");
      if (result.newAccount) {
        submit.textContent = "Create account with Google";
        $("#description").textContent =
          "Create a private Studio workspace with this Google account.";
      }
    }
  } catch (err) {
    render(recovery || hash.has("confirmation_token") ? "send" : "login");
    error.textContent = err.message;
  }
}
const params = new URLSearchParams(location.search);
// Some mobile browsers return to an already-open document, changing only
// the fragment. Reuse the same verification and one-use attempt checks.
addEventListener("hashchange", handleReturn);
render(params.has("signup") ? "signup" : "login", false);
if (params.has("forgot") && !location.hash && !params.has("google")) {
  history.replaceState(null, "", "/login");
  forgot.click();
} else {
  handleReturn();
}
