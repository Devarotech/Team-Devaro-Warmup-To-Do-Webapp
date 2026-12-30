import { readFile } from "node:fs/promises";

const pages = new Map([
  [
    "/",
    [
      "home",
      "Devaro Studio 3.0 | Smart daily planner and focus timer",
      "Make lists, plan your week and get reminders with Devaro Studio, a private to-do list for your phone and computer.",
    ],
  ],
  [
    "/privacy",
    [
      "privacy",
      "Privacy policy | Devaro Studio",
      "How Devaro Studio uses Google account information, task data, reminders and local storage, and how to request deletion.",
    ],
  ],
  [
    "/terms",
    [
      "terms",
      "Terms of service | Devaro Studio",
      "Read the terms for creating an account, keeping your tasks private and using Devaro Studio.",
    ],
  ],
]);
const templates = new Map();
async function template(name) {
  if (!templates.has(name)) {
    templates.set(name, await readFile("frontend/public/" + name + ".html", "utf8"));
  }
  return templates.get(name);
}

// Only the project owner can set this value. Never reflect query parameters or raw HTML.
function ownershipTag(token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{10,256}$/.test(token.trim())) return "";
  return '<meta name="google-site-verification" content="' + token.trim() + '" />';
}

export async function publicPage(path, origin, verification) {
  const [file, title, description] = pages.get(path);
  const [frame, content] = await Promise.all([template("frame"), template(file)]);
  const parts = {
    title,
    description,
    url: origin + path,
    origin,
    content: content.replace(
      "{{studioStorage}}",
      process.env.STUDIO_BACKEND === "neon"
        ? "Studio stores its data in Neon PostgreSQL. A private copy of data from before the migration may remain in Netlify Blobs for recovery."
        : "Studio saves its PostgreSQL data in private Netlify Blobs storage.",
    ),
    verification: path === "/" ? ownershipTag(verification) : "",
    scripts:
      path === "/"
        ? '<script src="/assets/identity-return.js"></script><script type="module" src="/assets/home.js"></script>'
        : "",
  };
  return frame.replace(/\{\{(\w+)\}\}/g, (_, key) => parts[key]);
}
