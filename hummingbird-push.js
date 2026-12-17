// Data-only messages. No caching or interception of notebook requests.
self.addEventListener('push', event => {
  let data;
  try { data = event.data.json().data; } catch { return; }
  if (!data || !['published','preview'].includes(data.kind)) return;
  const preview = data.kind === 'preview';
  const root = new URL('./', self.location.href);
  const target = new URL(root);
  if (!preview && data.story) target.searchParams.set('id', data.story);
  target.searchParams.set('alert', data.kind);
  event.waitUntil(self.registration.showNotification('Daily Hummingbird', {
    body: preview ? 'A new inspiration is ready for your reflection.' :
      (data.title || 'Today’s inspiration is ready to read.'),
    tag: 'hummingbird-' + data.kind + '-' + String(data.event || ''),
    icon: new URL('assets/launcher-round-192.png', root).href,
    badge: new URL('assets/hummingbird-badge-96.png', root).href,
    data: {url: target.href}
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const root = new URL('./', self.location.href);
  const url = new URL(event.notification.data?.url || root, root);
  if (url.origin !== root.origin || url.pathname !== root.pathname) return;
  event.waitUntil(self.clients.openWindow(url.href));
});
