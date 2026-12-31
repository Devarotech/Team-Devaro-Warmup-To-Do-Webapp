import { initScenery } from "./scenery.js";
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

// Only transitions are written. Every device counts down to the same server
// deadline, even when its tab is sleeping or another device pauses the timer.
export function initTimer(account, { begin, input, select, show, fields, persist, save }, notice) {
  const blank = { taskId: null, focus: 25, rest: 5, mode: "focus", left: 1500000, until: 0 };
  const room = $("#focus-room");
  let state = blank,
    tasks = [],
    offset = 0,
    busy = false,
    snapshot,
    notified;
  const now = () => Date.now() + offset;
  const linked = () => tasks.find((t) => t.id === state.taskId && !t.done);
  const scene = initScenery(room, { persist, linked, account });
  const remaining = () => (state.until ? Math.max(0, state.until - now()) : state.left);
  const duration = () =>
    Math.min(
      state[state.mode],
      state.mode === "focus" ? (linked()?.estimate ?? Infinity) : Infinity,
    ) * 60000;
  const controls = [
    "#timer-play",
    "#timer-next",
    "#timer-reset",
    "#timer-settings",
    "#room-play",
    "#room-next",
    "#room-reset",
    "#finish-task",
    "#pick-focus",
  ];
  function paint() {
    const left = remaining(),
      playing = Boolean(state.until && left);
    const phase = state.mode === "focus" ? "Focus" : "Break";
    if (!left && state.until && notified !== state.until) {
      notified = state.until;
      notice(
        phase === "Focus" ? "Focus complete. Take a break." : "Break complete. Ready to focus?",
      );
    }
    const seconds = Math.ceil(left / 1000);
    const digits = [Math.floor(seconds / 60), seconds % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
    for (const pair of [
      ["#time-left", "#session-name", "#timer-progress", "#timer-play", "#timer-next"],
      ["#room-left", "#room-phase", "#room-progress", "#room-play", "#room-next"],
    ]) {
      const [display, caption, progress, play, next] = pair.map($);
      display.textContent = digits;
      caption.textContent = left ? phase : "Complete";
      progress.setAttribute("stroke-dasharray", Math.min(100, (100 * left) / duration()) + " 100");
      playable(play, playing, "timer");
      next.setAttribute("aria-label", phase === "Focus" ? "Switch to break" : "Switch to focus");
    }
    if (linked() && !$("#focus-now").hidden) $("#focus-now span").textContent = caption();
    const task = linked();
    $("#pick-focus").textContent = task?.label || "Choose a task";
    $("#pick-focus").title = task?.label || "Choose a task";
    $("#focus-title").textContent = task?.label || "Quiet time";
    $("#focus-context").textContent = task
      ? task.listName + " · " + task.estimate + " min estimated"
      : "A session without a task";
    $("#finish-task").hidden = !task;
    $("#room-status").textContent = !left
      ? phase + " complete."
      : playing
        ? "Your timer keeps running when you close this view."
        : left < duration()
          ? "Paused"
          : "Ready when you are.";
  }
  function update(data, items) {
    tasks = items;
    if (data !== snapshot) {
      offset = data.clockOffset || 0;
      state = data.focus || (!snapshot ? blank : state);
      if (!snapshot && !data.focus) {
        try {
          const local = JSON.parse(localStorage.getItem("focus." + account));
          if (
            local &&
            ["focus", "rest"].includes(local.mode) &&
            [local.focus, local.rest].every((v) => Number.isInteger(v) && v >= 1 && v <= 120) &&
            Number.isFinite(local.left) &&
            Number.isFinite(local.until)
          )
            state = { ...blank, ...local, taskId: null };
        } catch {}
      }
      snapshot = data;
    }
    if (state.taskId && !linked())
      state = { ...blank, focus: state.focus, rest: state.rest, left: state.focus * 60000 };
    scene.update(data, state.mode);
    paint();
  }
  async function change(body) {
    if (busy) return;
    busy = true;
    controls.forEach((k) => ($(k).disabled = true));
    try {
      const result = await persist("/focus", "POST", body);
      if (!result) throw Error("Waiting for a connection. Check the timer after reconnecting.");
      return true;
    } catch (error) {
      notice(error.message);
      if (room.open) $("#room-status").textContent = error.message;
      return false;
    } finally {
      busy = false;
      controls.forEach((k) => ($(k).disabled = false));
    }
  }
  function settings(mode = state.mode) {
    return {
      focus: state.focus,
      rest: state.rest,
      mode,
      taskId: state.taskId,
      running: false,
      left:
        mode === "focus"
          ? Math.min(state.focus, linked()?.estimate ?? Infinity) * 60000
          : state.rest * 60000,
    };
  }
  function expand() {
    if (!room.open) {
      room.showModal();
      scene.open();
    }
    $("#room-play").focus();
  }
  async function start(task) {
    if (linked()?.id === task.id) {
      expand();
      return;
    }
    const session = {
      ...settings("focus"),
      left: Math.min(state.focus, task.estimate) * 60000,
      taskId: task.id,
      running: true,
    };
    if (remaining() && (state.until || remaining() < duration())) {
      begin("Switch focus?", "Start new session", async () => {
        const result = await save("/focus", "POST", session);
        if (result) setTimeout(expand, 0);
        return result;
      });
      const text = document.createElement("p");
      text.textContent =
        "Replace this timer with a new session for “" +
        task.label +
        "”? Your current task will stay open.";
      fields.append(text);
      show();
    } else if (await change(session)) expand();
  }
  $("#expand-focus").onclick = expand;
  $("#exit-focus").onclick = () => room.close();
  $("#finish-task").onclick = async () => {
    const t = linked();
    if (!t || busy) return;
    $("#finish-task").disabled = true;
    try {
      const saved = await persist("/tasks/" + t.id, "PATCH", { done: true });
      room.close();
      notice(
        saved
          ? "Task completed. Take a moment to recharge."
          : "Completion pending. Keep this tab open.",
      );
    } catch (err) {
      $("#room-status").textContent = err.message;
    } finally {
      $("#finish-task").disabled = false;
    }
  };
  $("#timer-reset").onclick = $("#room-reset").onclick = () => change(settings());
  $("#timer-next").onclick = $("#room-next").onclick = () =>
    change(settings(state.mode === "focus" ? "rest" : "focus"));
  $("#timer-play").onclick = $("#room-play").onclick = () => {
    const left = remaining();
    change({ ...settings(), left: left || duration(), running: !(state.until && left) });
  };
  $("#pick-focus").onclick = () => {
    begin("Focus on a task", "Set task and reset", (form) =>
      save("/focus", "POST", {
        ...settings("focus"),
        taskId: form.task || null,
        left:
          Math.min(state.focus, tasks.find((t) => t.id === form.task)?.estimate ?? Infinity) *
          60000,
      }),
    );
    select(
      "Task",
      "task",
      [
        ["", "No task"],
        ...tasks.filter((t) => !t.done).map((t) => [t.id, t.label + " · " + t.listName]),
      ],
      state.taskId || "",
    );
    show();
  };
  $("#timer-settings").onclick = () => {
    begin("Timer settings", "Apply and reset", (form) => {
      const focus = Number(form.focus),
        rest = Number(form.rest);
      return save("/focus", "POST", {
        ...settings(),
        focus,
        rest,
        left:
          (state.mode === "focus" ? Math.min(focus, linked()?.estimate ?? Infinity) : rest) * 60000,
      });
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
  setInterval(() => {
    if (state.until && (!notified || notified !== state.until || remaining())) paint();
  }, 500);
  function caption() {
    const secs = Math.ceil(remaining() / 1000);
    const digits = [Math.floor(secs / 60), secs % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
    return !secs ? "Session complete" : (state.until ? "Open" : "Resume") + " · " + digits;
  }
  function resume() {
    if (!state.until && remaining()) $("#timer-play").click();
    expand();
  }
  return { update, expand, start, linked, caption, resume };
}
