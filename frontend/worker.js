// Vite substitutes the hashed production files. Cache only public app assets.
const assets = JSON.parse('__ASSETS__')
const cacheName = 'krikbuzz-shell-v1-' + assets.join(',')
const shell = ['/index.html', '/favicon.svg', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', ...assets]
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('krikbuzz-shell-') && key !== cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  const navigation = request.mode === 'navigate'
  if (!navigation && !shell.includes(url.pathname)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    if (navigation) return fetch(request).catch(() => cache.match('/index.html'))
    return (await cache.match(url.pathname)) || fetch(request)
  })())
})
self.addEventListener('push', event => {
  const { seq, text } = event.data.json()
  event.waitUntil(self.registration.showNotification('Wicket · Krikbuzz Live', {
    body: text, tag: 'demo-' + seq, icon: '/icon-192.png'
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const match = tabs.find(tab => new URL(tab.url).pathname === '/matches/demo')
    return match ? match.focus() : self.clients.openWindow('/matches/demo')
  })())
})
