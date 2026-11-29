// Everything lives on the phone in IndexedDB: items, their media, and app settings.

const DB_NAME = "mind-pantry";
const DB_VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("items")) {
        const s = db.createObjectStore("items", { keyPath: "id" });
        s.createIndex("created", "created");
      }
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => (result = r));
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const db = {
  async allItems() {
    const items = await tx("items", "readonly", (s) => req2p(s.getAll()));
    return (items || []).sort((a, b) => b.created - a.created);
  },
  getItem: (id) => tx("items", "readonly", (s) => req2p(s.get(id))),
  putItem: (item) => tx("items", "readwrite", (s) => { s.put(item); }),
  deleteItem: (id) => tx("items", "readwrite", (s) => { s.delete(id); }),
  getBlob: (id) => tx("blobs", "readonly", (s) => req2p(s.get(id))),
  putBlob: (id, blob) => tx("blobs", "readwrite", (s) => { s.put(blob, id); }),
  deleteBlob: (id) => tx("blobs", "readwrite", (s) => { s.delete(id); }),
  allBlobKeys: () => tx("blobs", "readonly", (s) => req2p(s.getAllKeys())),
  getMeta: (key) => tx("meta", "readonly", (s) => req2p(s.get(key))),
  setMeta: (key, value) => tx("meta", "readwrite", (s) => { s.put(value, key); }),
  async clearAll() {
    await tx("items", "readwrite", (s) => { s.clear(); });
    await tx("blobs", "readwrite", (s) => { s.clear(); });
  },
};
