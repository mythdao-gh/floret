// IndexedDB-backed sealed-store persistence for the website service worker.
// Only the already-encrypted hostkey blob is written to disk.
const DB_NAME = "floret-link";
const STORE = "wallet";

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadSealedStore() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get("store");
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
    request.transaction.oncomplete = () => db.close();
  });
}

export async function saveSealedStore(value) {
  if (!Array.isArray(value) || !value.length || value.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
    throw new TypeError("only an encrypted hostkey byte array may be persisted");
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, "store");
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error("store write aborted")); };
  });
}
