import { request } from "./api.js";
export function accountSecurity({ get, el, begin, fields, dialog, input, show, notice }) {
  const api = (body) =>
    request("/auth/security", body ? "POST" : "GET", body, { "X-Account": get().accountId });
  const secret = (title, key) => {
    const s = input(title, key, "", 100, "password");
    s.autocomplete = key === "otp" ? "one-time-code" : "current-password";
    return s;
  };
  function action(label, click) {
    const b = el("button", label, "coach-action");
    b.type = "button";
    b.onclick = click;
    return b;
  }
  const clean = () => {
    if (!dialog.open && fields.querySelector(".sensitive")) fields.replaceChildren();
  };
  dialog.addEventListener("close", clean);
  function confirmSetup({ qr, secret: key, setup }) {
    begin("Connect authenticator", "Verify and enable", async ({ otp }) => {
      const result = await api({ action: "enable", setup, otp });
      begin("Save your backup codes", null, null);
      const box = el("div", null, "backup-grid sensitive");
      for (const code of result.codes) box.append(el("code", code));
      fields.append(
        el("strong", "Two-step sign-in is on"),
        el(
          "p",
          "Store these eight one-time codes somewhere safe, separate from your password. You’ll need a code if you lose your authenticator. You won’t see them again.",
        ),
        box,
        action("Download codes", () => {
          const a = el("a");
          a.download = "studio-backup-codes.txt";
          const url = URL.createObjectURL(
            new Blob(["Devaro Studio • one-time backup codes\n" + result.codes.join("\n")], {
              type: "text/plain",
            }),
          );
          a.href = url;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }),
        el("p", "Your other sessions have been signed out."),
      );
      show();
      return false;
    });
    const image = el("img", null, "otp-qr sensitive");
    image.alt = "Scan with your authenticator or use the key below";
    image.src = qr;
    const keyBox = el("code", key, "setup-key");
    fields.append(
      el(
        "p",
        "Scan with Google Authenticator, Microsoft Authenticator or another TOTP app. On this device, enter the setup key manually. Keep this key private.",
      ),
      image,
      keyBox,
    );
    const node = input("Six-digit code", "otp", "", 6);
    node.autocomplete = "one-time-code";
    node.inputMode = "numeric";
    node.pattern = "[0-9]{6}";
    fields.append(
      el(
        "p",
        "Setup expires after 10 minutes. Enabling signs out other sessions. Save your backup codes carefully. You’ll also need a second factor for password resets.",
      ),
    );
    show();
  }
  function prepare() {
    begin("Set up two-step sign-in", "Continue", async ({ proof }) => {
      confirmSetup(await api({ action: "prepare", proof }));
      return false;
    });
    fields.append(
      el(
        "p",
        "Verify your Studio password. If you originally joined with Google, use the saved Studio recovery key. Never enter your Google password here.",
      ),
    );
    secret("Studio password or recovery key", "proof").className = "sensitive";
    show();
  }
  function disable() {
    begin(
      "Turn off two-step sign-in?",
      "Turn off",
      async ({ otp }) => {
        await api({ action: "disable", otp });
        notice("Two-step sign-in is off. Other sessions ended.");
      },
      true,
    );
    fields.append(
      el(
        "p",
        "Enter a fresh authenticator code or an unused backup code. Your other sessions and backup codes will expire.",
      ),
    );
    secret("Authenticator or backup code", "otp").className = "sensitive";
    show();
  }
  function revoke(id) {
    begin(
      id === "others" ? "Sign out other sessions?" : "End this session?",
      "Sign out",
      async () => {
        await api({ action: "revoke", id });
        notice("Session access revoked.");
        await open();
        return false;
      },
      true,
    );
    fields.append(
      el(
        "p",
        "This browser stays signed in. Offline copies on other devices remain passphrase protected until their owners remove them.",
      ),
    );
    show();
  }
  async function open() {
    if (!get()) return;
    try {
      const view = await api();
      begin("Account security", null, null);
      fields.append(
        el("strong", "Two-step sign-in · " + (view.enabled ? "On" : "Off")),
        el(
          "p",
          view.enabled
            ? view.remaining +
                " unused backup codes. You need a fresh code for each sign-in and password reset."
            : view.available
              ? "Protect password and Google sign-in with a code from an authenticator app."
              : "Authenticator setup is unavailable on this server.",
        ),
      );
      if (view.available || view.enabled)
        fields.append(
          action(
            view.enabled ? "Turn off two-step sign-in" : "Set up authenticator",
            view.enabled ? disable : prepare,
          ),
        );
      fields.append(
        el("strong", "Active sessions · " + view.sessions.length),
        el("p", "Browser names are approximate. End any session you don’t recognise."),
      );
      for (const s of view.sessions) {
        const box = el("div", null, "goal-card");
        box.append(
          el("strong", s.device + (s.current ? " · This device" : "")),
          el(
            "p",
            "Signed in " +
              new Date(Date.parse(s.expires) - 7 * 86400000).toLocaleString() +
              " · Expires " +
              new Date(s.expires).toLocaleDateString(),
          ),
        );
        if (!s.current) box.append(action("End session", () => revoke(s.id)));
        fields.append(box);
      }
      if (view.sessions.length > 1)
        fields.append(action("Sign out all other sessions", () => revoke("others")));
      show();
    } catch (error) {
      notice(error.message);
    }
  }
  document.querySelector("#account-security").onclick = open;
}
