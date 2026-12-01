// 共有で受け取ったものを、送り終わるまでスマホの中に置いておく（IndexedDB）
// sw.js と app.js の両方から使う
const LIStore = (() => {
  const DB = 'line-inbox', OS = 'pending';
  function open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(OS, { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(OS, mode);
      const out = fn(t.objectStore(OS));
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  }
  return {
    put: (item) => tx('readwrite', (s) => s.put(item)),
    all: () => tx('readonly', (s) => s.getAll()),
    del: (id) => tx('readwrite', (s) => s.delete(id)),
  };
})();
