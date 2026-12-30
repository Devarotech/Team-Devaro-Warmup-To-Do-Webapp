import { isLite } from "./lite.js";
import { request } from "./api.js";
const $ = (s) => document.querySelector(s);
function category(code) {
  if (code === 0) return ["sunny", "Clear"];
  if (code <= 2) return ["partly", "Partly cloudy"];
  if (code === 3) return ["cloudy", "Overcast"];
  if (code <= 48) return ["cloudy", "Fog"];
  if (code >= 95) return ["storm", "Thunderstorms"];
  if ((code >= 71 && code <= 77) || code >= 85) return ["snow", "Snow"];
  return ["rainy", code < 60 ? "Drizzle" : "Rain"];
}
export function initWeather(account, { el, button, edit }) {
  const key = "weather." + account;
  let city = { name: "Lagos", latitude: 6.5244, longitude: 3.3792 },
    fahrenheit = false,
    data,
    serial = 0;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.city) ({ city, fahrenheit } = saved);
  } catch {}
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify({ city, fahrenheit }));
    } catch {}
  };
  const temp = (t) => Math.round(fahrenheit ? t * 1.8 + 32 : t) + "°";
  function symbol(code) {
    const [cls, name] = category(code);
    const img = el("span", null, "weather-art " + cls);
    img.setAttribute("role", "img");
    img.setAttribute("aria-label", name);
    img.append(
      el("i"),
      el("b"),
      el("span", cls === "storm" ? "ϟ" : cls === "snow" ? "•••" : cls === "rainy" ? "╱╱╱" : ""),
    );
    return img;
  }
  function draw() {
    $("#unit").textContent = fahrenheit ? "°F" : "°C";
    if (!data) return;
    const { current: c, daily: d } = data;
    const overview = el("div", null, "sky-summary");
    overview.append(
      el("strong", temp(c.temperature_2m)),
      el("span", category(c.weather_code)[1]),
      el("small", "↑ " + temp(d.temperature_2m_max[0]) + "　↓ " + temp(d.temperature_2m_min[0])),
    );
    $("#conditions").replaceChildren(symbol(c.weather_code), overview);
    $("#forecast").replaceChildren(
      ...d.time.slice(1).map((day, i) => {
        const item = el(
          "div",
          new Date(day + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" }),
        );
        item.append(symbol(d.weather_code[i + 1]), el("b", temp(d.temperature_2m_max[i + 1])));
        return item;
      }),
    );
  }
  async function refresh() {
    const id = ++serial;
    $("#city span").textContent = city.name;
    const status = $("#conditions");
    if (!data) status.textContent = "Getting forecast…";
    try {
      const result = await request(
        "/weather?lat=" + city.latitude + "&lon=" + city.longitude,
        "GET",
        {},
        { "X-Account": account },
      );
      if (id !== serial) return;
      data = result;
      draw();
    } catch {
      if (id !== serial) return;
      data = null;
      $("#forecast").replaceChildren();
      status.replaceChildren(el("p", "Forecast unavailable"), button("Retry", "text-btn", refresh));
    }
  }
  $("#city").onclick = () => {
    const { begin, show, fields, input, dialog } = edit;
    let results;
    begin("Change city", "Find city", async ({ name }) => {
      if (name.trim().length < 2) throw Error("Enter a city name.");
      const cities = await request(
        "/cities?name=" + encodeURIComponent(name.trim()),
        "GET",
        {},
        { "X-Account": account },
      );
      results.replaceChildren(
        ...cities.map((place) =>
          button(place.name + " · " + place.region, "option", () => {
            city = place;
            save();
            data = null;
            $("#forecast").replaceChildren();
            dialog.close();
            refresh();
          }),
        ),
      );
      if (!cities.length) throw Error("No matching cities. Try a nearby town.");
      return false;
    });
    input("City name", "name", city.name, 60);
    fields.append(
      el("p", "City search and forecast by Open-Meteo. Your choice stays on this device."),
      (results = el("div")),
    );
    show();
  };
  $("#unit").onclick = () => {
    fahrenheit = !fahrenheit;
    save();
    draw();
  };
  draw();
  function automatic() {
    if (!isLite()) {
      refresh();
      return;
    }
    serial++;
    $("#city span").textContent = city.name;
    $("#conditions").replaceChildren(
      el("p", "Low data mode"),
      button("Load forecast", "text-btn", refresh),
    );
    $("#forecast").replaceChildren();
  }
  automatic();
  document.addEventListener("studio-data", automatic);
  setInterval(
    () => {
      if (!document.hidden && !isLite()) refresh();
    },
    30 * 60 * 1000,
  );
}
