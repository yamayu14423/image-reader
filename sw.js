/* Image Reader Service Worker
   アプリ本体（HTML / manifest / アイコン）をキャッシュしてオフライン起動可能にする。
   画像データ自体はIndexedDB側に保存されるので、ここでは扱わない。

   更新がホーム画面アプリに確実に反映されるための方針:
   - 本体を更新したら CACHE_NAME のバージョンを上げ、index.html の
     APP_VERSION と数字をそろえること（現在 v15）
   - install: HTTPキャッシュを迂回して本体を取り直し、skipWaiting で
     待機させずに即時有効化する
   - activate: 旧バージョンのキャッシュを全て削除し、clients.claim で
     開いているページの制御を引き継ぐ（ページ側は controllerchange で
     一度だけ自動リロードする）
   - ページ遷移はネットワーク優先＋HTTPキャッシュ迂回。オフライン時のみ
     キャッシュした本体を返す */
const CACHE_NAME = 'image-reader-v15';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(APP_SHELL.map(url =>
        // cache:'reload' でHTTPキャッシュの古い本体を掴まないようにする
        cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// ページ側の「更新」タップから待機中SWを即時有効化する
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // ページ遷移: ネットワーク優先（HTTPキャッシュ迂回）、
  // オフライン時はキャッシュした本体を返す
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req.url, { cache: 'no-store', credentials: 'same-origin' })
        .then(res => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }

  // その他（manifest / アイコン等）: キャッシュを即返しつつ裏で更新する
  // （stale-while-revalidate）。古いまま固定されないようにするため
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(cached => {
      const network = fetch(req, { cache: 'no-cache' }).then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
