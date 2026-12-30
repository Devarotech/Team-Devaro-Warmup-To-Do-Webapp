// Keep only an encrypted task snapshot. Passphrases and keys never enter storage.
const enc = new TextEncoder();
function transact(mode, work) {
  return new Promise((resolve, reject) => {
    const db = indexedDB.open("studio-pocket", 1);
    db.onupgradeneeded = () => db.result.createObjectStore("lists");
    db.onerror = () => reject(Error("Offline storage is unavailable in this browser."));
    db.onsuccess = () => {
      const tx = db.result.transaction("lists", mode);
      const store = tx.objectStore("lists");
      const request = store.get("active");
      request.onsuccess = () => work?.(store, request.result, tx);
      tx.oncomplete = () => {
        db.result.close();
        resolve(request.result);
      };
      tx.onabort = () => {
        db.result.close();
        reject(Error("The saved copy changed or storage is full. Reopen offline tasks."));
      };
    };
  });
}
export const vault = () => transact("readonly");
export const forgetOffline = () => transact("readwrite", (store) => store.delete("active"));
export async function unlock(pass, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", iterations: 600000, hash: "SHA-256", salt },
    key,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function decrypt(record, key) {
  try {
    const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: record.iv }, key, record.data);
    return JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw Error("Check your offline passphrase and try again.");
  }
}
export async function seal(state, key, salt, version) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    enc.encode(JSON.stringify(state)),
  );
  const next = crypto.randomUUID();
  await transact("readwrite", (store, current, tx) => {
    if (current?.version !== version) {
      tx.abort();
      return;
    }
    store.put({ salt, iv, data, version: next }, "active");
  });
  return next;
}
