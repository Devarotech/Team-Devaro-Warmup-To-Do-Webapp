import { mkdir, copyFile, cp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

// Only publish public assets. The two session-aware pages stay in the function bundle.
const root = fileURLToPath(new URL("../", import.meta.url));
const out = join(root, "dist");
await rm(out, { recursive: true, force: true });
await mkdir(join(out, "fonts", "files"), { recursive: true });
await cp(join(root, "frontend", "assets"), join(out, "assets"), { recursive: true });
for (const name of ["demo.html", "unsubscribe.html", "sw.js"])
  await copyFile(join(root, "frontend", name), join(out, name));
const font = join(root, "node_modules", "@fontsource-variable", "dm-sans");
for (const name of [
  "index.css",
  "LICENSE",
  "files/dm-sans-latin-wght-normal.woff2",
  "files/dm-sans-latin-ext-wght-normal.woff2",
])
  await copyFile(join(font, name), join(out, "fonts", name));
console.log("Built public Devaro files in dist/");
