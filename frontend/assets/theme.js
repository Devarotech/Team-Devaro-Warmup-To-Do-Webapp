// Run before paint so a saved dark theme never flashes white on navigation.
(() => {
  const key = "devaro.theme";
  let theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  try {
    theme = localStorage.getItem(key) || theme;
  } catch {}
  document.documentElement.dataset.theme = theme;
  addEventListener("DOMContentLoaded", () => {
    const button = document.querySelector(".theme");
    if (!button) return;
    function update() {
      const dark = theme === "dark";
      document.documentElement.dataset.theme = theme;
      button.title = dark ? "Switch to light mode" : "Switch to dark mode";
      button.setAttribute("aria-label", button.title);
      button
        .querySelector("use")
        .setAttribute("href", "/assets/icons.svg#" + (dark ? "sun" : "moon"));
    }
    update();
    document.addEventListener("studio-mode", (event) => {
      theme = event.detail;
      try {
        if (
          localStorage.getItem("studio.mode.palette") === document.documentElement.dataset.palette
        )
          theme = localStorage.getItem(key) || theme;
        else localStorage.removeItem("studio.mode.palette");
      } catch {}
      update();
    });
    button.onclick = () => {
      theme = theme === "dark" ? "light" : "dark";
      update();
      try {
        localStorage.setItem(key, theme);
        if (document.documentElement.dataset.palette)
          localStorage.setItem("studio.mode.palette", document.documentElement.dataset.palette);
      } catch {}
    };
  });
})();
