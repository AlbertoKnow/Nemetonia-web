// Browser storage: cached files by hash, photos not published yet, drafts.
const STORES = ['files', 'photos', 'drafts'];
let opening;

function open() {
  opening ??= new Promise((ok, fail) => {
    const r = indexedDB.open('nemetonia-panel', 1);
    r.onupgradeneeded = () => STORES.forEach((s) => r.result.createObjectStore(s));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
  return opening;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((ok, fail) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}

export const put = (store, key, value) => run(store, 'readwrite', (s) => s.put(value, key));
export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const del = (store, key) => run(store, 'readwrite', (s) => s.delete(key));
export const keys = (store) => run(store, 'readonly', (s) => s.getAllKeys());
export const all = (store) => run(store, 'readonly', (s) => s.getAll());
export const clear = () => Promise.all(STORES.map((s) => run(s, 'readwrite', (o) => o.clear())));
