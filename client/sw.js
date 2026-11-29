// Service worker: shows a notification when the server pushes a new message,
// even if the site is closed. It lives at the site root so it can handle the whole site.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = {}
  }

  event.waitUntil((async () => {
    // The person is looking at the site right now: the page plays its own sound, no popup needed.
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (windows.some((w) => w.visibilityState === 'visible' && w.focused)) return

    await self.registration.showNotification(data.title || 'New message', {
      body: data.body || '',
      tag: data.tag || 'chat',   // one notification per person...
      renotify: true,            // ...but it still makes a sound for every new message
      icon: '/img/avatar.png',
      badge: '/img/avatar.png',
      vibrate: [120, 60, 120],
      silent: false,
      timestamp: Date.now(),
      data: { url: data.url || '/chat.html', from: data.from || '' }
    })
  })())
})

// Clicking the notification: open the site (or bring it to the front) on that conversation.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { url, from } = event.notification.data || {}

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const open = windows.find((w) => new URL(w.url).origin === self.location.origin)
    if (open) {
      await open.focus()
      open.postMessage({ type: 'open-chat', peer: from })
      return
    }
    await self.clients.openWindow(url || '/chat.html')
  })())
})
