import pg from "pg";

// Never fall back to DATABASE_URL. It can belong to a different project.
export function studioPostgres(connectionString) {
  const url = new URL(connectionString);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !/^ep-[a-z0-9-]+-pooler\.[a-z0-9.-]+\.neon\.tech$/.test(url.hostname) ||
    !url.username ||
    !url.password ||
    url.pathname.length < 2
  )
    throw Error("Set STUDIO_DATABASE_URL to Studio's pooled Neon PostgreSQL URL.");
  // Ignore connection-string overrides, including client file paths or TLS downgrades.
  url.search = "?sslmode=verify-full";
  const pool = new pg.Pool({
    connectionString: url.href,
    max: 3,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 7000,
    allowExitOnIdle: true,
  });
  pool.on("error", (error) => console.error("Studio database connection error", error.code));
  return pool;
}
