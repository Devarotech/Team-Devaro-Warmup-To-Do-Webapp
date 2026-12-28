const $ = (s) => document.querySelector(s);
function playable(button, playing, noun) {
  button.setAttribute(
    "aria-label",
    (playing ? "Pause " : noun === "timer" ? "Start " : "Play ") + noun,
  );
  button
    .querySelector("use")
    .setAttribute("href", "/assets/icons.svg#" + (playing ? "pause" : "play"));
}
export function initPlayer(notice) {
  const tracks = [
    ["Skyline", "Lo-fi beats", "song"],
    ["Rain garden", "Nature sounds", "rain"],
  ];
  const audio = $("#audio"),
    play = $("#play-song"),
    seek = $("#seek");
  let index = 0;
  async function start() {
    try {
      await audio.play();
    } catch {
      notice("Couldn’t play the track. Try again.");
    }
  }
  function load(delta, auto) {
    index = (index + delta + tracks.length) % tracks.length;
    const [title, subtitle, file] = tracks[index];
    $("#track").textContent = title;
    $("#artist").textContent = subtitle;
    audio.src = "/assets/" + file + ".mp3";
    seek.value = 0;
    if (auto) start();
  }
  audio.volume = 0.55;
  audio.onplay = () => playable(play, true, "audio");
  audio.onpause = () => playable(play, false, "audio");
  audio.ontimeupdate = () => {
    if (audio.duration) seek.value = (audio.currentTime * 100) / audio.duration;
  };
  audio.onended = () => load(1, true);
  seek.oninput = () => {
    if (audio.duration) audio.currentTime = (audio.duration * seek.value) / 100;
  };
  $("#prev-track").onclick = () => load(-1, !audio.paused);
  $("#next-track").onclick = () => load(1, !audio.paused);
  $("#loop").onclick = () => {
    $("#loop").setAttribute("aria-pressed", String((audio.loop = !audio.loop)));
  };
  play.onclick = () => (audio.paused ? start() : audio.pause());
  load(0, false);
}

export function initTimer(account, { begin, input, show }, notice) {
  const key = "focus." + account;
  const state = { focus: 25, rest: 5, mode: "focus", left: 25 * 60000, until: 0 };
  try {
    Object.assign(state, JSON.parse(localStorage.getItem(key)));
  } catch {}
  const duration = () => state[state.mode] * 60000;
  const left = () => (state.until ? Math.max(0, state.until - Date.now()) : state.left);
  const play = $("#timer-play");
  function paint() {
    const remaining = left();
    if (state.until && !remaining) {
      state.until = state.left = 0;
      notice(
        state.mode === "focus"
          ? "Focus complete. Take a break."
          : "Break complete. Ready to focus?",
      );
      persist();
    }
    const seconds = Math.ceil(remaining / 1000);
    $("#time-left").textContent = [Math.floor(seconds / 60), seconds % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
    $("#timer-progress").setAttribute(
      "stroke-dasharray",
      Math.max(0, Math.min(100, (remaining * 100) / duration())) + " 100",
    );
    $("#session-name").textContent = !remaining
      ? "Complete"
      : state.mode === "focus"
        ? "Focus"
        : "Break";
    $("#timer-next").setAttribute(
      "aria-label",
      state.mode === "focus" ? "Switch to break" : "Switch to focus",
    );
    playable(play, !!state.until, "timer");
  }
  function persist() {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {}
  }
  function reset() {
    state.until = 0;
    state.left = duration();
    persist();
    paint();
  }
  $("#timer-next").onclick = () => {
    state.mode = state.mode === "focus" ? "rest" : "focus";
    reset();
  };
  $("#timer-reset").onclick = reset;
  play.onclick = () => {
    if (state.until) {
      state.left = left();
      state.until = 0;
    } else state.until = Date.now() + (state.left || duration());
    persist();
    paint();
  };
  $("#timer-settings").onclick = () => {
    begin("Timer settings", "Apply and reset", async (form) => {
      if (![form.focus, form.rest].every((n) => Number.isInteger(Number(n)) && n >= 1 && n <= 120))
        throw Error("Choose 1 to 120 whole minutes.");
      state.focus = Number(form.focus);
      state.rest = Number(form.rest);
      reset();
    });
    for (const mode of ["focus", "rest"]) {
      const n = input(
        (mode === "focus" ? "Focus" : "Break") + " minutes",
        mode,
        state[mode],
        null,
        "number",
      );
      n.required = true;
      n.min = 1;
      n.max = 120;
    }
    show();
  };
  addEventListener("storage", (e) => {
    if (e.key === key && e.newValue) {
      Object.assign(state, JSON.parse(e.newValue));
      paint();
    }
  });
  setInterval(() => {
    if (state.until) paint();
  }, 500);
  paint();
}
