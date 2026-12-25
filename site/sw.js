// 收藏特價通知：手機收到通知時顯示出來，點了就打開那款遊戲。
// 這個檔只管通知，沒有攔截網頁讀取（沒有 fetch 事件），所以不會影響網站更新。
// SSShop 和 SSShop PC 用同一份，改了要兩邊一起更新。
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (ev) => ev.waitUntil(self.clients.claim()));

self.addEventListener('push', (ev) => {
  // iOS 18.4 以上會自己顯示通知，點了也自己打開那一頁，這裡不用插手
  if (ev.notification || ev.proposedNotification || !ev.data) return;
  let n = {};
  try {
    n = ev.data.json().notification || {};
  } catch {
    /* 看不懂也要顯示一則，不然瀏覽器會當成偷偷收通知，把權限收回去 */
  }
  ev.waitUntil(self.registration.showNotification(n.title || '收藏的遊戲有特價', { body: n.body || '', lang: 'zh-Hant', icon: 'icons/icon-192.png', data: { go: n.navigate || '' } }));
});

self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  const home = self.registration.scope;
  const to = String((ev.notification.data || {}).go || '');
  const go = to.startsWith(home) ? to : home + '#fav';
  ev.waitUntil((async () => {
    // 比較舊的 iPhone 常常只打開首頁，不理會指定的頁面。先把要去的地方記下來，網頁打開時自己跳過去（push.js 的 follow）
    await (await caches.open('ssshop-push')).put(home + 'go', new Response(JSON.stringify({ go, at: Date.now() })));
    const page = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => c.url.startsWith(home));
    if (!page) return self.clients.openWindow(go);
    page.postMessage('go');
    return page.focus();
  })());
});
