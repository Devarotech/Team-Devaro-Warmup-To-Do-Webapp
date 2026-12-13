const channel = "BroadcastChannel" in window ? new BroadcastChannel("devaro-auth") : null;
export function accountChanged() {
  channel?.postMessage("changed");
}

function resetPage() {
  document.body.hidden = true;
  location.replace("/");
}
if (channel) channel.onmessage = resetPage;
window.addEventListener("pageshow", (event) => {
  if (event.persisted) resetPage();
});

export async function request(path, method = "GET", body = {}) {
  const options = { method, cache: "no-store", signal: AbortSignal.timeout(15000) };
  if (method !== "GET") {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }
  let response, data;
  try {
    response = await fetch("/api" + path, options);
    data = await response.json();
  } catch {
    throw new Error("We couldn't connect. Refresh to check your changes.");
  }
  if (response.status === 401 && location.pathname === "/dashboard") resetPage();
  if (!response.ok) throw new Error(data.error || "Please try again.");
  return data;
}
