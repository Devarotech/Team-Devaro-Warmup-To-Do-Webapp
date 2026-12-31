import { build } from "esbuild";
import { mkdir, copyFile, cp, rm, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

// Only publish public assets. Dynamic pages stay in the function bundle.
const root = fileURLToPath(new URL("../", import.meta.url));
const out = join(root, "dist");
await rm(out, { recursive: true, force: true });
await mkdir(join(out, "fonts", "files"), { recursive: true });
const assets = join(root, "frontend", "assets");
await cp(assets, join(out, "assets"), {
  recursive: true,
  // Local QA evidence is only for the owner's development preview.
  filter: (file) => file !== join(assets, "workspace-review"),
});
// Keep the public entry point stable. Dynamic tools load their own chunks
// only on demand, while dashboard bootstrap needs far fewer round trips.
await build({
  entryPoints: [join(root, "frontend/assets/dashboard.js")],
  outdir: join(out, "assets"),
  bundle: true,
  format: "esm",
  splitting: true,
  chunkNames: "studio-[name]-[hash]",
  minify: true,
  target: "es2022",
});
await build({
  entryPoints: [
    "dashboard",
    "workspace",
    "v3",
    "notifications",
    "reminders",
    "studio",
    "day",
    "coach",
    "connections",
    "studio5",
    "studio6",
  ].map((name) => join(root, "frontend/assets", name + ".css")),
  outdir: join(out, "assets"),
  minify: true,
  target: ["chrome100", "safari15", "firefox100"],
});
await copyFile(
  join(root, "node_modules/ical.js/dist/ical.min.js"),
  join(out, "assets/vendor-ical.js"),
);
await copyFile(join(root, "node_modules/ical.js/LICENSE"), join(out, "assets/ical-license.txt"));
for (const name of ["demo.html", "unsubscribe.html", "sw.js", "robots.txt", "sitemap.xml"])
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

// Initialize a fresh, empty cluster at build time. Never use a workspace
// database or publish this server-only template to the static asset directory.
if (process.env.STUDIO_BACKEND === "netlify") {
  const { PGlite } = await import("@electric-sql/pglite");
  const empty = new PGlite();
  try {
    await empty.exec(await readFile(join(root, "database/schema.sql"), "utf8"));
    const snapshot = await empty.dumpDataDir("gzip");
    await writeFile(
      join(root, "database/studio-empty.tar.gz"),
      Buffer.from(await snapshot.arrayBuffer()),
    );
  } finally {
    await empty.close();
  }
  console.log("Prepared empty Studio database");
}
