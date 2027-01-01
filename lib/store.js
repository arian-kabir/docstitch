// IndexedDB: keeps each open document so a reload or an accidentally closed tab loses nothing,
// and hands documents from one extension page to another.
const KEEP_MS = 3 * 864e5;
let dbp;
const db = () =>
  (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('docstitch', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('files', { keyPath: 'id' });
      r.result.createObjectStore('edits', { keyPath: 'id' });
      r.result.createObjectStore('images', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
async function run(stores, mode, fn) {
  const t = (await db()).transaction(stores, mode);
  const out = fn(t);
  return new Promise((res, rej) => {
    t.oncomplete = () => res(out?.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
export const putFile = (id, name, bytes) =>
  run(['files'], 'readwrite', t => t.objectStore('files').put({ id, name, bytes }));
export const getFile = id => run(['files'], 'readonly', t => t.objectStore('files').get(id));
export const putEdits = (id, annots) =>
  run(['edits'], 'readwrite', t => t.objectStore('edits').put({ id, annots, time: Date.now() }));
export const getEdits = id => run(['edits'], 'readonly', t => t.objectStore('edits').get(id));
// Pictures are large and never change, so they are written once instead of with every edit.
export const putImages = (id, images) =>
  run(['images'], 'readwrite', t => t.objectStore('images').put({ id, images }));
export const getImages = id => run(['images'], 'readonly', t => t.objectStore('images').get(id));

export async function cleanup() {
  const old = Date.now() - KEEP_MS;
  const all = await run(['edits'], 'readonly', t => t.objectStore('edits').getAll());
  for (const e of all)
    if (e.time < old) {
      // Skip documents that are still open in some tab.
      await navigator.locks.request(
        'doc-' + e.id,
        { ifAvailable: true },
        lock =>
          lock &&
          run(['files', 'edits', 'images'], 'readwrite', t => {
            for (const s of ['files', 'edits', 'images']) t.objectStore(s).delete(e.id);
          }),
      );
    }
}
export async function handOff(name, bytes) {
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  await putFile(id, name, bytes);
  await putEdits(id, []);
  return id;
}
