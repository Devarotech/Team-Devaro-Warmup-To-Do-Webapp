import { isLite } from "./lite.js";
const $ = (s) => document.querySelector(s);
const skies = {
  rain: ["#0b1937", "#385a83", "#99b9c9", "#0b2142"],
  forest: ["#082e44", "#40807c", "#e7d6a5", "#052433"],
  city: ["#0b102e", "#443b81", "#df8fa0", "#100e2b"],
  sea: ["#0a285e", "#635eac", "#ffb187", "#081933"],
};
// Paint a stable landscape once. Only the small foreground details move.
function backdrop(w, h, key) {
  const paper = document.createElement("canvas");
  paper.width = w;
  paper.height = h;
  const ctx = paper.getContext("2d");
  let seed = 757;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const colors = skies[key];
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  [0, 0.38, 0.66, 1].forEach((at, i) => sky.addColorStop(at, colors[i]));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const sun = w * 0.77,
    level = key === "sea" ? h * 0.58 : h * 0.3,
    r = Math.min(w, h) * 0.053;
  const glow = ctx.createRadialGradient(sun, level, r, sun, level, 6 * r);
  glow.addColorStop(0, "#ffedcd8c");
  glow.addColorStop(1, "#fff4d400");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = key === "sea" ? "#ffe1ac" : "#fff7e2cc";
  ctx.beginPath();
  ctx.arc(sun, level, r, 0, 7);
  ctx.fill();
  if (key === "city" || key === "sea") {
    for (let i = 0; i < 200; i++) {
      ctx.fillStyle = "rgba(255,255,255," + random() * 0.72 + ")";
      ctx.fillRect(random() * w, random() * h * 0.46, 1.6, 1.6);
    }
  }
  if (key === "city") {
    for (let layer = 0; layer < 3; layer++) {
      for (let x = -10; x < w;) {
        const width = 18 + random() * 54,
          top = h * (0.42 + 0.13 * layer + random() * 0.26);
        ctx.fillStyle = ["#413462", "#211f49", "#100f2b"][layer];
        ctx.fillRect(x, top, width, h);
        if (random() < 0.18) ctx.fillRect(x + width / 2, top - 28, 2, 28);
        for (let y = top + 8; y < h; y += 10)
          for (let k = x + 5; k < x + width - 4; k += 8) {
            if (random() < 0.33) {
              ctx.fillStyle = random() > 0.65 ? "#ffbd7d99" : "#bccdff66";
              ctx.fillRect(k, y, 3, 5);
            }
          }
        x += width + 1;
      }
    }
  } else {
    for (let layer = 0; layer < 4; layer++) {
      const coast = key === "sea";
      ctx.fillStyle = coast
        ? ["#826b89", "#695f83", "#4f5478", "#34385f"][layer]
        : ["#325f7699", "#23465b99", "#132d42cc", colors[3]][layer];
      for (let x = 0; x < w; x += 2) {
        const hill =
          Math.sin((x / w) * 8 + layer * 2) * 0.07 +
          Math.sin((x / w) * 14 + layer) * 0.035 +
          Math.sin((x / w) * 32) * 0.013;
        const y = h * (coast ? 0.71 + hill + layer * 0.025 : 0.51 + hill + layer * 0.12);
        ctx.fillRect(x, y, 2, h);
        if (!coast && x % 8 === 0) {
          const size = (0.26 + random()) * (6 + layer * 26) * Math.min(1, h / 650);
          for (let branch = 0; branch < 4; branch++) {
            const spread = size * (0.095 + branch * 0.033),
              top = y - size * (1 - branch * 0.21);
            ctx.beginPath();
            ctx.moveTo(x, top);
            ctx.lineTo(x - spread, top + size * 0.45);
            ctx.lineTo(x + spread, top + size * 0.45);
            ctx.fill();
          }
        }
      }
    }
    if (key === "sea") {
      const water = ctx.createLinearGradient(0, h * 0.66, 0, h);
      water.addColorStop(0, "#8e7699");
      water.addColorStop(0.24, "#415889");
      water.addColorStop(1, colors[3]);
      ctx.fillStyle = water;
      ctx.fillRect(0, h * 0.66, w, h);
      for (let i = 0; i < 1200; i++) {
        const y = random(),
          x = random() * w;
        ctx.fillStyle = Math.abs(x - sun) < random() * (r + y * 120) ? "#ffbf9299" : "#b9d1ff38";
        ctx.fillRect(x, h * (0.66 + y * 0.34), random() * 30 + 4, 1 + y * 2);
      }
    }
  }
  return paper;
}
function vista(canvas) {
  const ctx = canvas.getContext("2d"),
    motion = $("#motion");
  let scene,
    still,
    timer,
    paused = matchMedia("(prefers-reduced-motion: reduce)").matches || isLite();
  function draw() {
    clearTimeout(timer);
    if (!still || document.hidden) return;
    const { width: w, height: h } = canvas;
    ctx.drawImage(still, 0, 0);
    const t = performance.now() / 1000;
    for (let i = 1; i <= 145; i++) {
      const x = ((i * 89.437) % 1) * w,
        y = ((i * 4.391) % 1) * h;
      if (scene === "rain") {
        const offset = (y + t * (200 + i)) % (h + 36);
        const left = (x + w - offset * 0.17) % w;
        ctx.strokeStyle = "#d6eaff40";
        ctx.beginPath();
        ctx.moveTo(left, offset);
        ctx.lineTo(left - 4, offset + 24);
        ctx.stroke();
      } else if (scene === "sea") {
        ctx.fillStyle = "#eff2ff40";
        ctx.fillRect(x + Math.cos(i + t) * 18, h * 0.665 + y * 0.33, 8 + y / 42, 1.4);
      } else {
        const fireflies = scene === "forest";
        ctx.fillStyle = "rgba(255,238,172," + (0.4 + 0.37 * Math.sin(i + t)) + ")";
        ctx.beginPath();
        ctx.arc(
          fireflies ? x + Math.cos(i + t * 0.45) * 14 : x,
          fireflies ? h * 0.46 + y * 0.54 + Math.sin(i + t) * 5 : y * 0.42,
          fireflies ? 1.8 : 1,
          0,
          7,
        );
        ctx.fill();
      }
    }
    if (!paused) timer = setTimeout(draw, scene === "rain" ? 50 : 95);
  }
  function resize() {
    if (!scene) return;
    const ratio = Math.min(1, 1600 / innerWidth);
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
    still = backdrop(canvas.width, canvas.height, scene);
    draw();
  }
  function label() {
    motion.textContent = paused ? "Animate scene" : "Pause scene";
    motion.setAttribute("aria-pressed", String(paused));
  }
  motion.onclick = () => {
    paused = !paused;
    label();
    draw();
  };
  label();
  addEventListener("resize", resize);
  document.addEventListener("visibilitychange", draw);
  return {
    show(key) {
      scene = key;
      resize();
    },
    stop() {
      clearTimeout(timer);
      scene = null;
      still = null;
    },
  };
}
export function initScenery(room, { persist, linked, account }) {
  const screen = vista($("#vista")),
    sound = new Audio(),
    toggle = $("#ambience"),
    volume = $("#sound-level");
  const switches = [...room.querySelectorAll("[data-scene]")];
  const status = $("#journal-status"),
    history = $("#past-notes"),
    note = $("#next-note"),
    cue = $("#breathe");
  const pref = "studio.scene." + account;
  let scene = "rain",
    journal = [],
    breath,
    phase,
    context = null;
  try {
    const saved = localStorage.getItem(pref);
    if (Object.hasOwn(skies, saved)) scene = saved;
  } catch {}
  sound.loop = true;
  sound.preload = "none";
  volume.oninput = () => {
    sound.volume = Number(volume.value) / 100;
  };
  volume.oninput();
  const audioStatus = () => {
    toggle.textContent = sound.paused ? "Play sound" : "Mute sound";
    toggle.setAttribute("aria-pressed", String(!sound.paused));
  };
  sound.onplay = sound.onpause = audioStatus;
  async function play() {
    $("#audio").pause();
    const path = "/assets/" + (scene === "rain" ? "rain" : "ambient-" + scene) + ".mp3";
    if (sound.getAttribute("src") !== path) sound.src = path;
    try {
      await sound.play();
    } catch (err) {
      if (err.name !== "AbortError")
        status.textContent = "Sound unavailable. Tap Play sound to retry.";
    }
  }
  toggle.onclick = () => (sound.paused ? play() : sound.pause());
  function paint() {
    screen.show(scene);
    for (const b of switches) b.setAttribute("aria-pressed", String(b.dataset.scene === scene));
  }
  for (const b of switches)
    b.onclick = () => {
      scene = b.dataset.scene;
      paint();
      try {
        localStorage.setItem(pref, scene);
      } catch {}
      if (!sound.paused) play();
    };
  async function write(body) {
    try {
      const saved = await persist("/studio/resume", "POST", body);
      if (saved && !body.remove && note.value === body.note) note.value = "";
      status.textContent = saved
        ? body.remove
          ? "Note removed"
          : "Note saved"
        : "Waiting for a connection.";
    } catch (err) {
      status.textContent = err.message;
    }
  }
  $("#next-form").onsubmit = (e) => {
    e.preventDefault();
    if (note.value.trim()) write({ note: note.value, taskId: linked()?.id || null });
  };
  function notes() {
    const id = linked()?.id || null;
    if (id !== context) {
      note.value = "";
      status.textContent = "";
      context = id;
    }
    const last = journal.find((j) => j.taskId === id);
    const resume = $("#resume-here");
    resume.hidden = !last;
    resume.textContent = last ? "Pick up here · " + last.note : "";
    history.replaceChildren();
    for (const entry of journal) {
      const row = document.createElement("div"),
        title = document.createElement("strong"),
        body = document.createElement("p"),
        remove = document.createElement("button");
      title.textContent = entry.label + " · " + new Date(entry.at).toLocaleDateString();
      body.textContent = entry.note;
      remove.textContent = "Remove";
      remove.onclick = () => write({ remove: entry.id });
      row.append(title, body, remove);
      history.append(row);
    }
    $("#journal-history").hidden = !journal.length;
  }
  function breathing() {
    const active = room.open && phase === "rest";
    cue.hidden = !active;
    clearInterval(breath);
    if (active) {
      const step = () => {
        cue.textContent =
          Math.floor(Date.now() / 4000) % 2 ? "Breathe in slowly" : "Breathe out slowly";
      };
      step();
      breath = setInterval(step, 500);
    }
  }
  room.addEventListener("close", () => {
    sound.pause();
    screen.stop();
    clearInterval(breath);
    status.textContent = "";
  });
  return {
    open() {
      paint();
      notes();
      breathing();
      room.scrollTop = 0;
    },
    update(data, mode) {
      journal = data.extras?.journal || [];
      phase = mode;
      if (room.open) {
        notes();
        breathing();
      }
    },
  };
}
