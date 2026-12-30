// This preference belongs to the device and contains no account information.
let lite = !!navigator.connection?.saveData;
try {
  const setting = localStorage.getItem("studio.low-data");
  if (setting !== null) lite = setting === "true";
} catch {}
export const isLite = () => lite;
export function setLite(value) {
  lite = value;
  try {
    localStorage.setItem("studio.low-data", String(lite));
  } catch {}
  document.documentElement.dataset.lite = String(lite);
  document.dispatchEvent(new Event("studio-data"));
}
document.documentElement.dataset.lite = String(lite);
