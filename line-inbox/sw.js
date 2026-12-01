// LINE受信箱：共有メニューから届いたものを受け取り、画面に渡す
importScripts('./store.js');

const CACHE = 'line-inbox-v2';
const ASSETS = ['./', './index.html', './app.js', './store.js', './manifest.webmanifest',
                './icon-192.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) =>
    Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // 共有メニューからの受け取り（manifest の share_target）
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const fd = await e.request.formData();
      const files = fd.getAll('files').filter((f) => f && f.size);
      const item = {
        id: Date.now(),
        at: new Date().toISOString(),
        title: fd.get('title') || '',
        text: String(fd.get('text') || '').replace(/\r\n?/g, '\n'),
        url: fd.get('url') || '',
        files: await Promise.all(files.map(async (f) => ({
          name: f.name || 'file', type: f.type || '', data: await f.arrayBuffer(),
        }))),
      };
      await LIStore.put(item);
      return Response.redirect(new URL('./?shared=' + item.id, self.registration.scope).href, 303);
    })());
    return;
  }

  // 自分のページは「ネットを先に、だめなら手元」。更新がすぐ届くように
  if (e.request.method === 'GET' && url.origin === location.origin) {
    e.respondWith((async () => {
      try {
        const res = await fetch(e.request);
        const c = await caches.open(CACHE);
        c.put(e.request, res.clone());
        return res;
      } catch (err) {
        return (await caches.match(e.request, { ignoreSearch: true })) ||
               (await caches.match('./index.html'));
      }
    })());
  }
});
