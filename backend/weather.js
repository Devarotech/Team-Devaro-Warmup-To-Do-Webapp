import { rateLimit } from "express-rate-limit";
import { RequestError } from "./validation.js";

// Requests send city names or city coordinates only. No account data is forwarded.
const cache = new Map();
async function read(url) {
  const old = cache.get(url);
  if (old && old.until > Date.now()) return old.value;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: "error" });
    if (!response.ok) throw Error();
    const value = await response.json();
    if (cache.size >= 100) cache.delete(cache.keys().next().value);
    cache.set(url, { value, until: Date.now() + 15 * 60 * 1000 });
    return value;
  } catch {
    throw new RequestError(503, "Weather is unavailable. Try again later.");
  }
}
export function weatherRoutes(router) {
  const limit = rateLimit({
    windowMs: 60000,
    limit: 30,
    keyGenerator: (req) => req.user.id,
    message: { error: "Try again in a minute." },
  });
  router.get("/cities", limit, async (req, res) => {
    const name = req.query.name;
    if (typeof name !== "string" || name.length < 2 || name.length > 60)
      throw new RequestError(400, "Enter a city name.");
    const { results = [] } = await read(
      "https://geocoding-api.open-meteo.com/v1/search?name=" +
        encodeURIComponent(name) +
        "&count=5",
    );
    res.json(
      results.map(({ name, country_code, admin1, latitude, longitude }) => ({
        name,
        region: [admin1, country_code].filter(Boolean).join(", "),
        latitude,
        longitude,
      })),
    );
  });
  router.get("/weather", limit, async (req, res) => {
    const lat = Number(req.query.lat),
      lon = Number(req.query.lon);
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180))
      throw new RequestError(400, "Choose a city.");
    const { current, daily } = await read(
      "https://api.open-meteo.com/v1/forecast?latitude=" +
        lat +
        "&longitude=" +
        lon +
        "&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4",
    );
    if (!current || !daily) throw new RequestError(503, "No forecast available.");
    res.json({ current, daily });
  });
}
