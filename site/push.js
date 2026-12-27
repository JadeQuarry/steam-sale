// 收藏特價通知（網頁這一半）：跟瀏覽器要這台裝置的通知位址，連同收藏清單加密後，登記到資料庫。
// 什麼時候發、發給誰，由 steam-sale 專案的 scripts/notify.mjs 決定。SSShop 和 SSShop PC 用的是同一份檔案，改了要兩邊一起更新。
(() => {
  'use strict';
  const MAX_FAVS = 300; // 一台裝置最多登記幾款
  const te = new TextEncoder();
  const b64 = (u8) => {
    let s = '';
    for (const x of u8) s += String.fromCharCode(x);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const un = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

  // 加密：每次產生一把臨時鑰匙，跟網站的公開鑰匙合出密碼，只有拿著私鑰的發通知程式解得開。
  // id（資料庫裡的文件編號）也一起綁進去，別人把內容複製去自己那一筆會解不開。解密的那一半在 scripts/lib/push.mjs 的 open()
  async function seal(box, id, data) {
    const c = globalThis.crypto.subtle;
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const me = await c.generateKey(curve, true, ['deriveBits']);
    const pub = new Uint8Array(await c.exportKey('raw', me.publicKey));
    const bits = await c.deriveBits({ name: 'ECDH', public: await c.importKey('raw', un(box), curve, false, []) }, me.privateKey, 256);
    const key = await c.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: pub, info: te.encode('ssshop-push-v1') }, await c.importKey('raw', bits, 'HKDF', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const body = new Uint8Array(await c.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(id) }, key, te.encode(JSON.stringify(data))));
    return b64(new Uint8Array([...pub, ...iv, ...body]));
  }

  // 內容有沒有變，用一個短數字記著，沒變就不用重新登記
  function sum(...parts) {
    let x = 0;
    for (const ch of parts.join('\n')) x = (x * 31 + ch.codePointAt(0)) >>> 0;
    return x;
  }

  // site＝pc 或 sw；name＝主畫面圖示的名字；what＝什麼時候會通知；keys＝config.js 的公開鑰匙；db＝tags.js 的資料庫連線
  // favs()＝目前的收藏編號；area()＝選好的國家，沒選就是 null；h＝網頁畫東西用的
  function create({ site, name, what = '收藏的遊戲開始特價', keys, store, db, favs, area = () => null, h }) {
    const nav = window.navigator;
    const can = 'serviceWorker' in nav && 'PushManager' in window && 'Notification' in window && !!(window.crypto && window.crypto.subtle);
    const apple = /iP(hone|ad|od)/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
    const installed = nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    const home = new URL('./', location.href).href; // 跟 sw.js 的 scope 一樣
    const mine = () => store.get('push', null); // 這台裝置的登記：{ id: 資料庫裡的編號, u: 按下開啟時的隨機代號, sum: 上次登記的內容 }
    let reg = null; // 準備好的 sw.js
    let timer = 0;
    let line = Promise.resolve();
    const inLine = (job) => { const p = line.then(job); line = p.catch(() => {}); return p; }; // 一件做完再做下一件，開開關關才不會互相蓋掉

    // home＝iPhone 要從主畫面的圖示打開；old＝系統太舊；no＝這個瀏覽器不支援；blocked＝通知被關掉；on／off
    function state() {
      if (!can) return !apple ? 'no' : installed ? 'old' : 'home';
      if (Notification.permission === 'denied') return 'blocked';
      return mine() && Notification.permission === 'granted' ? 'on' : 'off';
    }
    // 先準備好，按下按鈕時才能馬上問使用者（iPhone 規定要在按下的當下問）
    async function prepare() {
      if (!reg) {
        await nav.serviceWorker.register('sw.js');
        reg = await nav.serviceWorker.ready;
      }
      return reg;
    }
    const ask = (r) => r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: un(keys.sign) });
    const list = () => favs().slice(-MAX_FAVS);
    const sign = (endpoint) => sum(endpoint, ...(area() || []), '|', ...list());
    // 加收藏的當下就已經在特價的，記下時間：使用者自己看得到，不用再通知一次。放三天就夠了，那之前一定檢查過
    const known = () => Object.fromEntries(Object.entries(store.get('pushKnown', null) || {}).filter(([, t]) => t > Date.now() / 1000 - 3 * 86400));

    async function save(sub, u) {
      const id = `${site}_${await db.whoami()}`;
      const { endpoint, keys: k } = sub.toJSON();
      const f = list();
      const old = known();
      const c = area();
      await db.putPush(id, await seal(keys.box, id, { s: { endpoint, p256dh: k.p256dh, auth: k.auth }, f, k: Object.fromEntries(f.filter((x) => old[x]).map((x) => [x, old[x]])), u, ...(c ? { c } : {}) }));
      store.set('push', { id, u, sum: sign(endpoint) });
      store.set('pushDrop', null);
    }
    // 把關掉的登記從資料庫刪掉；當時連不上的話，下次打開網站再刪
    async function clean() {
      const id = store.get('pushDrop', null);
      if (!id) return;
      if (id === `${site}_${await db.whoami()}`) await db.dropPush(id);
      store.set('pushDrop', null);
    }
    function on() {
      const asked = reg ? ask(reg) : prepare().then(ask); // 這一行要在按下的當下執行，前面不能等任何東西
      return inLine(async () => save(await asked, b64(window.crypto.getRandomValues(new Uint8Array(12)))));
    }
    const off = () => inLine(async () => {
      clearTimeout(timer);
      const was = mine();
      if (was) store.set('pushDrop', was.id);
      store.set('push', null);
      try {
        const sub = await (await prepare()).pushManager.getSubscription();
        if (sub) await sub.unsubscribe();
      } finally {
        await clean();
      }
    });
    // 登記的內容跟現在不一樣才更新；手機把通知位址換掉或清掉的話就重新登記
    const update = () => inLine(async () => {
      clearTimeout(timer);
      timer = 0;
      await clean();
      const was = mine();
      if (state() !== 'on') return;
      const r = await prepare();
      const sub = (await r.pushManager.getSubscription()) || (await ask(r));
      if (was.sum !== sign(sub.endpoint)) await save(sub, was.u);
    }).catch(() => {}); // 沒更新到也沒關係，下次打開網站會再試
    // 收藏有變動：等幾秒沒有再改，才更新一次
    function sync() {
      if (state() !== 'on') return;
      clearTimeout(timer);
      timer = setTimeout(update, 2500);
    }

    // 點了通知：跳到那一頁。要去哪裡由 sw.js 先記在快取裡，兩分鐘內有效
    async function follow() {
      const box = await caches.open('ssshop-push');
      const r = await box.match(home + 'go');
      if (!r) return;
      await box.delete(home + 'go');
      const { go, at } = await r.json();
      if (Date.now() - at < 120000 && String(go).startsWith(home) && go !== location.href) location.href = go;
    }

    // 「收藏」頁上面的開關
    const device = /iP(hone|od)/.test(nav.userAgent) ? '這支 iPhone' : apple ? '這台 iPad' : '這台裝置';
    const TIME = '網站更新完就會檢查，半夜的等早上再通知。';
    const TEXT = {
      off: ['特價通知', `${what}時，通知${device}。${TIME}`],
      home: ['特價通知', `${device} 要從主畫面的圖示打開這個網站，才能開啟通知。還沒有圖示的話，用 Safari 按「分享」，再選「加入主畫面」。`],
      old: ['特價通知', '系統要更新到 iOS 16.4 以上，才收得到通知。'],
      blocked: ['特價通知', apple ? `${device} 沒有允許通知。到「設定」→「通知」→「${name}」，打開「允許通知」，再回到這裡。` : '這個瀏覽器封鎖了通知。要收的話，按網址列左邊的圖示，把「通知」改成「允許」，再重新整理。'],
    };
    const box = h('section', { class: 'pushbox', 'aria-label': '特價通知' });
    let busy = ''; // 處理中的按鈕文字
    let note = {}; // 剛按完的結果：{ on 或 off: 要說的話 }
    function draw() {
      const now = state();
      box.hidden = now === 'no';
      if (box.hidden) return box;
      const c = area();
      const [title, text] = now === 'on' ? ['特價通知已開啟', `${c ? what.replace('開始特價', `在你選的 ${c.length} 個國家開始特價`) : what}時會通知你。${TIME}`] : TEXT[now];
      const button = now === 'on' ? h('button', { type: 'button', class: 'toggle', disabled: !!busy, onclick: () => press(off, '關閉中…') }, busy || '關閉')
        : now === 'off' ? h('button', { type: 'button', class: 'btn-push', disabled: !!busy, onclick: () => press(on, '開啟中…') }, busy || '開啟通知') : null;
      // 存了什麼、怎麼刪，要在按「開啟通知」之前就看得到（「說明」分頁只有管理員看得到）
      const kept = now === 'off' ? h('small', { text: '開啟後，收藏清單和通知用的資料會加密存到資料庫，按「關閉」就會刪掉。' }) : null;
      box.replaceChildren(h('p', { role: 'status' }, h('b', null, title), note[now] || text, kept), button || '');
      if (now === 'off' && !reg && !busy) {
        // 還沒準備好就先不能按，不然 iPhone 不會跳出詢問
        button.disabled = true;
        prepare().then(() => { button.disabled = !!busy; }, () => { box.hidden = true; });
      }
      return box;
    }
    async function press(job, text) {
      const work = job();
      busy = text;
      note = {};
      draw();
      try {
        await work;
        note = { on: `下次檢查時會先傳一則通知，讓你確認收得到。${TIME}`, off: '已關閉，登記的資料也刪掉了。' };
      } catch (e) {
        note = job === off ? { off: '已關閉。現在連不上網路，下次打開網站時會把登記的資料刪掉。' }
          : { off: e.name === 'NotAllowedError' ? '沒有開啟。跳出詢問時要按「允許」，才收得到通知。' : e.kind === 'net' ? '沒有開啟：連不上網路，請再試一次。' : '沒有開啟，請稍後再試一次。' };
      }
      busy = '';
      draw();
    }

    if (can) nav.serviceWorker.addEventListener('message', () => follow().catch(() => {}));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') return void (timer && update());
      if (can) follow().catch(() => {});
      if (box.isConnected) draw(); // 可能剛從「設定」把通知打開
    });

    return {
      state, sync,
      know: (id) => store.set('pushKnown', { ...known(), [id]: Math.floor(Date.now() / 1000) }),
      box: () => draw(),
      start() {
        if (!can) return;
        follow().catch(() => {});
        if (mine() || store.get('pushDrop', null)) update();
      },
    };
  }

  globalThis.SSPush = { seal, create };
})();
