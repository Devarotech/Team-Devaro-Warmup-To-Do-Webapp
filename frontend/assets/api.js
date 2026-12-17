const channel = "BroadcastChannel" in window ? new BroadcastChannel("devaro-auth") : null;
export function accountChanged() {
  channel?.postMessage("changed");
}
function resetPage() {
  document.body.hidden = true;
  location.replace(location.hash === "#reminders" ? "/login#reminders" : "/login");
}
if (channel) channel.onmessage = resetPage;
addEventListener("pageshow", (event) => {
  if (event.persisted) resetPage();
});

export async function request(path, method = "GET", body = {}, headers = {}) {
  const options = {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    headers: { ...headers },
  };
  if (method !== "GET") {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  let response, data;
  try {
    response = await fetch("/api" + path, options);
    data = await response.json();
  } catch {
    throw Object.assign(new Error("Connection interrupted. Please try again."), {
      retryable: true,
    });
  }
  if (response.status === 401 && location.pathname === "/dashboard") resetPage();
  if (!response.ok)
    throw Object.assign(new Error(data.error || "Please try again."), {
      status: response.status,
      retryable: response.status >= 500 || response.status === 408,
    });
  return data;
}
