// SSShop PC by Justin：讀取 data/ 底下的資料檔，顯示 Steam 各地區特價、比價、遊戲詳細資料與收藏。
// 沒有用任何框架，改這個檔案後重新整理網頁就會生效。
(() => {
  'use strict';
  const X = window.SSSteam; // 對照表與圖片網址規則，在 assets.js
  const { F, deckOf } = X;

  // ───────── 小工具 ─────────
  const $ = (s, r = document) => r.querySelector(s);
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === false || v == null) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat(3)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return e;
  }
  const svg = (paths, cls) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    s.innerHTML = paths;
    return s;
  };
  const STAR = '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z"/>';
  const CLOSE = '<path d="M6 6l12 12M18 6 6 18"/>';
  const NOPE = '<circle cx="12" cy="12" r="8"/><path d="M6.6 6.6l10.8 10.8"/>';
  const BACK = '<path d="M15 5l-7 7 7 7"/>';
  const PLAYICON = '<path d="M9 7.5v9l7-4.5z"/>';
  const CHECK = '<path d="M5 12.5l4.5 4.5L19 7.5"/>';
  const steamUrl = (id) => `https://store.steampowered.com/app/${id}/?l=tchinese`;
  const newsUrl = (gid) => `https://store.steampowered.com/news/externalpost/steam_community_announcements/${gid}`; // 開發者的公告（Steam 會轉到公告頁）
  const extLink = (href, cls, ...kids) => h('a', { href, target: '_blank', rel: 'noopener', class: cls }, ...kids);

  // 設定與收藏存在這台裝置的瀏覽器裡（ssp. 開頭，跟任天堂版的分開）
  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem('ssp.' + k);
        return v == null ? d : JSON.parse(v);
      } catch {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem('ssp.' + k, JSON.stringify(v));
      } catch {
        /* 存不了就算了，功能照常 */
      }
    },
  };
  const idList = (x) => (Array.isArray(x) ? x : []);

  const S = {
    tab: 'sale', cc: store.get('cc', 'TW'), sort: store.get('sort', 'hot'), wide: store.get('wide', false),
    zh: false, party: false, deck: false, low: false, q: '', sq: '', hideAdult: store.get('hideAdult', true),
    rec: false, cat: new Set(), // 篩選：站長推薦、分類標籤
    board: true, // 「特價」頁正在看關注排行（true）還是全部特價（false）。不記住，每次打開都先看關注排行
    span: ['d', 'w', 'm'].find((x) => x === store.get('span', 'd')) || 'd', scope: store.get('scope', 'sale') === 'all' ? 'all' : 'sale', rankData: null, // 關注排行：哪段時間、列哪些遊戲、讀到的資料
    fsort: store.get('fsort', 'rec'), gift: false, // 免費遊戲的排序；免費頁現在看的是不是限時免費
    favs: new Set(idList(store.get('fav', [])).filter(Number.isInteger)),
    nopes: idList(store.get('nope', [])).filter((x) => x && Number.isInteger(x.id)),
    meta: null, on: [], sale: {}, cmp: {}, info: {}, search: {}, free: null, tags: null, limit: 40,
  };

  // ───────── 金額、日期 ─────────
  const CUR = {
    TWD: 'NT$', HKD: 'HK$', JPY: '¥', KRW: '₩', CNY: '¥', SGD: 'S$', MYR: 'RM', THB: '฿', PHP: '₱', IDR: 'Rp', VND: '₫', INR: '₹', USD: 'US$', CAD: 'CA$', MXN: 'MX$', BRL: 'R$', CLP: 'CL$', COP: 'CO$',
    GBP: '£', EUR: '€', PLN: 'zł', UAH: '₴', KZT: '₸', ZAR: 'R', AUD: 'A$',
  };
  const money = (v, cur) => {
    const d = Number.isInteger(v) ? 0 : 2;
    return (CUR[cur] || cur + ' ') + v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const nt = (v) => Math.round(v).toLocaleString('en-US');
  const int = (v) => Number(v).toLocaleString('en-US');
  // 評論數：滿一萬改用「萬」
  const many = (n) => (n >= 1e4 ? `${(n / 1e4).toFixed(n >= 1e6 ? 0 : 1).replace(/\.0$/, '')} 萬` : int(n));
  const manyOf = (n, unit) => many(n) + (n >= 1e4 ? '' : ' ') + unit; // 「10.5 萬則」中間不空格，「980 則」要空格
  const country = (cc) => S.meta.countries.find((c) => c.cc === cc);
  const toTwd = (v, c) => v * S.meta.rates[c.cur];
  const md = (ms) => {
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  const ymd = (day) => new Date(day * 86400000).toLocaleDateString('zh-TW', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
  const clock = (ms) => new Date(ms).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
  function endText(end) {
    if (!end) return { text: '', soon: false };
    const ms = end * 1000 - Date.now();
    if (ms <= 0) return { text: '特價已結束', soon: false };
    const hours = ms / 3600000;
    if (hours < 48) return { text: `剩 ${Math.max(1, Math.floor(hours))} 小時（${md(end * 1000)} 止）`, soon: true };
    return { text: `剩 ${Math.floor(hours / 24)} 天（${md(end * 1000)} 止）`, soon: false };
  }
  const live = (end) => !end || end * 1000 > Date.now();
  // 比對名稱用：不分大小寫、全形半形、重音（é＝e），也不管空白、標點和 ™® 這類符號
  const normQ = (s) => String(s || '').replace(/[™®©℠]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFKC').toLowerCase().replace(/[\s\-–—:：・·!！?？'’"“”()（）~～,，.。、&/_「」『』《》【】[\]]+/g, '');

  // ───────── 圖片 ─────────
  // 先放一塊帶首字的色塊，圖片載得到才蓋上去（第一台主機載不到就換第二台，都不行就維持色塊）
  function picture(cls, urls, title) {
    const t = String(title || '?').trim();
    let hue = 0;
    for (const ch of t) hue = (hue * 31 + ch.codePointAt(0)) % 360;
    const box = h('span', { class: cls, 'aria-hidden': 'true' }, t.charAt(0).toUpperCase());
    box.style.background = `hsl(${hue} 32% 40%)`;
    if (urls.length) {
      const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
      let i = 0;
      img.addEventListener('load', () => img.classList.add('ok'));
      img.addEventListener('error', () => (++i < urls.length ? (img.src = urls[i]) : img.remove()));
      img.src = urls[0];
      box.append(img);
    }
    return box;
  }
  const thumb = (id, i, title) => picture('thumb', i == null ? [] : X.assetUrls(id, i, 'capsule_231x87'), title);
  const banner = (id, hd, title) => picture('gbanner', hd == null ? [] : X.assetUrls(id, hd, 'header'), title);

  // ───────── 讀資料 ─────────
  async function getJson(p) {
    const r = await fetch('data/' + p, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`讀不到 ${p}（${r.status}）`);
    return r.json();
  }
  // 同一個檔只讀一次；失敗的話下次再試
  const once = (box, key, load) => {
    if (!box[key]) box[key] = load().catch((e) => ((box[key] = null), Promise.reject(e)));
    return box[key];
  };
  const loadOn = (k) => once(S.on, k, () => getJson(`on/${k}.json`));
  // 某地區某一段的特價：把「第幾款」對回遊戲資料，整理成一款一個物件
  const loadSale = (cc, k) => once((S.sale[cc] ||= []), k, async () => {
    const [b, s] = await Promise.all([loadOn(k), getJson(`sale/${cc}-${k}.json`)]);
    const c = country(cc);
    const low = new Set(s.l); // 有史低標籤的（平史低＋新史低）
    const fresh = new Set(s.n || []); // 其中的新史低
    const first = S.meta.on.slice(0, k).reduce((a, x) => a + x, 0);
    let j = 0;
    return (S.sale[cc][k] = s.x.map((d, i) => {
      j += d;
      return { id: b.id[j], n: b.n[j], e: b.e[j] || '', a: b.a[j] || '', r: b.r[j], q: b.q[j], f: b.f[j], d: b.d[j], i: b.i[j], s: s.s[i] / c.div, o: s.o[i] / c.div, c: s.c[i], t: s.E[s.t[i]], g: s.g ? s.g[i] : 0, low: fresh.has(i) ? 2 : low.has(i) ? 1 : 0, ord: first + j };
    }));
  });
  async function getEntry(id) {
    const n = X.shardOf(id, S.meta.shards);
    const d = await once(S.cmp, n, () => getJson(`cmp/${n}.json`));
    const g = d.G[id];
    return g ? { id, ...g, ends: d.E } : null;
  }
  async function getInfo(id) {
    const n = X.shardOf(id, S.meta.shards);
    return (await once(S.info, n, () => getJson(`info/${n}.json`)))[id] || null;
  }
  const getTags = () => once(S, 'tags', () => getJson('tags.json')).catch(() => ({}));

  // 一款遊戲在各地區的價格，由便宜到貴
  function priceRows(entry) {
    const rows = [];
    S.meta.countries.forEach((c, k) => {
      const p = entry.p[k];
      if (!p || !c.ok) return;
      const end = p.length > 1 ? entry.ends[p[3]] : 0;
      const sale = p.length > 1 && live(end);
      const reg = (p.length > 1 ? p[1] : p[0]) / c.div;
      const now = sale ? p[0] / c.div : reg;
      rows.push({ c, sale, reg, now, pct: sale ? p[2] : 0, end: sale ? end : 0, twd: toTwd(now, c) });
    });
    return rows.sort((a, b) => a.twd - b.twd);
  }

  // ───────── 全站設定（管理員決定每種標籤要不要顯示，所有人都一樣） ─────────
  const SITE_TAGS = [
    ['adult', '成人向遊戲', '關掉後，所有人都看不到成人向遊戲，「隱藏成人向」按鈕也會一起消失。', '依 Steam 官方的成人內容標示判斷；漏網或誤判的，可以到那款遊戲的頁面自己標。'],
    ['party', '派對', '關掉後，只拿掉「派對」標籤和篩選按鈕，遊戲照樣顯示。'],
    ['zh', '中文', '關掉後，只拿掉「繁中」「簡中」標籤和「有中文」按鈕，遊戲照樣顯示。'],
    ['deck', 'Steam Deck', '關掉後，只拿掉「Deck」標籤和「Steam Deck」按鈕，遊戲照樣顯示。'],
    ['low', '史低', '關掉後，只拿掉「新史低」「平史低」標籤和「史低」篩選按鈕，遊戲照樣顯示。'],
    ['tags', '玩家標籤', '關掉後，「評論」分頁不顯示玩家留的標籤，也不能新增。已經留下的不會刪除。'],
  ];
  // 資料庫裡的遊戲代碼。跟任天堂版共用同一個資料庫，所以用「est」加至少兩碼來區隔：
  // 任天堂版歐洲區的代碼是 e＋編號，est 後面只有一碼的（例如 esta）它會用到；兩碼以上的要編號超過 134 萬才會出現
  const tagCode = (id) => 'est' + id.toString(36).padStart(2, '0');
  const codeToId = (code) => (/^est[0-9a-z]{2,}$/.test(code) ? parseInt(code.slice(3), 36) : 0);
  const strs = (x, max) => (Array.isArray(x) ? x : []).filter((t) => typeof t === 'string' && t).slice(0, max);
  // 把讀到的設定整理成固定的樣子，缺的補空的、不合格的丟掉
  const tidySite = (x) => {
    const o = x && typeof x === 'object' ? x : {};
    const n = o.notice || {};
    const st = o.start || {};
    return {
      off: SITE_TAGS.map(([id]) => id).filter((id) => strs(o.off, 9).includes(id)),
      notice: { text: typeof n.text === 'string' ? n.text.slice(0, 120) : '', until: /^\d{4}-\d\d-\d\d$/.test(n.until) ? n.until : '' },
      block: strs(o.block, 100),
      cats: (Array.isArray(o.cats) ? o.cats : []).filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && c.name).slice(0, 12).map((c) => ({ id: c.id, name: c.name.slice(0, 12) })),
      start: { cc: typeof st.cc === 'string' ? st.cc : '', sort: typeof st.sort === 'string' ? st.sort : '' },
    };
  };
  const siteOn = (id) => !S.site.off.includes(id);
  const picked = (prop) => S[prop] && siteOn(prop); // 篩選有按下、而且這種標籤沒有被關掉

  // 管理員替單款遊戲做的標記：a＝成人向（1 是、0 不是）、h＝對所有人隱藏、r＝推薦的短評、c＝分類標籤
  const NO_MARK = Object.freeze({ c: [] });
  function indexMarks() {
    S.markIdx = new Map();
    for (const [code, m] of Object.entries(S.marks)) {
      const id = codeToId(code);
      if (!id || !m || typeof m !== 'object') continue;
      S.markIdx.set(id, { c: strs(m.c, 12), ...(m.a === 0 || m.a === 1 ? { a: m.a } : {}), ...(m.h ? { h: 1 } : {}), ...(typeof m.r === 'string' ? { r: m.r.slice(0, 60) } : {}) });
    }
    const all = [...S.markIdx.values()].filter((x) => !x.h);
    S.hasRec = all.some((x) => x.r !== undefined);
    S.liveCats = S.site.cats.filter((c) => all.some((x) => x.c.includes(c.id))); // 有套到遊戲上的分類標籤
  }
  const markOf = (id) => S.markIdx.get(id) || NO_MARK;
  // 成人向：管理員標過就照他的，沒標過才看 Steam 的標示
  const isAdult = (f, m) => m.a === 1 || (m.a !== 0 && !!(f & F.ADULT));
  // 對所有人都當作不存在：管理員隱藏的，或成人向被關掉時的成人向遊戲
  const banned = (f, m) => !!m.h || (!siteOn('adult') && isAdult(f, m));
  // 玩家標籤有沒有碰到擋字清單（不分大小寫、空白與標點）
  const blocked = (text) => {
    const t = normQ(text);
    return S.site.block.some((w) => normQ(w) && t.includes(normQ(w)));
  };

  // 廠商黑名單（管理員設定的）：這家廠商的遊戲對所有人都當作不存在。
  // 所有人都讀得到的設定裡只放廠商代號，不放名稱；哪些遊戲是它的，要查資料檔 mk/（見 scripts/lib/makers.mjs）
  const MAKER = /^mk_([0-9a-z]{1,6})$/;
  const banCodes = () => Object.keys(S.marks).map((k) => S.marks[k] && (MAKER.exec(k) || [])[1]).filter(Boolean);
  const loadMaker = async (code) => {
    const n = parseInt(code, 36) % S.meta.mk;
    if (!S.makers[n]) S.makers[n] = getJson(`mk/${n}.json`).catch((e) => ((S.makers[n] = null), Promise.reject(e)));
    return (await S.makers[n])[code] || null;
  };
  const indexBans = () => { S.banIds = new Set(banCodes().flatMap((c) => S.bans[c] || [])); };
  // 查出黑名單上每一家有哪些遊戲；讀不到的沿用上次的。有變動就回傳 true
  async function loadBans() {
    if (!S.meta || !S.meta.mk) return false;
    const next = {};
    await Promise.all(banCodes().map(async (c) => {
      try {
        next[c] = ((await loadMaker(c)) || { k: [] }).k;
      } catch {
        if (S.bans[c]) next[c] = S.bans[c];
      }
    }));
    const changed = JSON.stringify(Object.entries(next).sort()) !== JSON.stringify(Object.entries(S.bans).sort());
    S.bans = next;
    store.set('bans', next);
    indexBans();
    return changed;
  }

  let siteAt = 0;
  function useSite(site, marks) {
    const next = tidySite(site);
    const m = marks && typeof marks === 'object' ? marks : {};
    const changed = JSON.stringify([next, m]) !== JSON.stringify([S.site, S.marks]);
    S.site = next;
    S.marks = m;
    indexMarks();
    indexBans();
    store.set('site', next);
    store.set('marks', m);
    return changed;
  }
  S.site = tidySite(store.get('site', null));
  S.marks = store.get('marks', null) || {};
  S.makers = {};
  S.bans = store.get('bans', null) || {};
  indexMarks();
  indexBans();
  // 讀最新的全站設定；讀不到（沒網路、額度用完）就沿用上次的
  async function loadSite() {
    const T = playerTags();
    if (!T || !T.getSite) return false;
    siteAt = Date.now();
    try {
      const { site, games } = await T.getSite();
      const changed = useSite(site, games);
      return (await loadBans()) || changed;
    } catch {
      return false;
    }
  }
  function redrawAll() {
    showNotice();
    RENDER[S.tab]();
    refreshDots();
    if (game && game.entry) showGame(game.id, game.entry, game.tab, true);
  }
  // 公告：過了截止日就不顯示；看過按叉叉的人，同一則不再出現
  function showNotice() {
    const { text, until } = S.site.notice;
    const box = $('#notice');
    const over = until && Date.now() > new Date(until + 'T23:59:59').getTime();
    box.hidden = !text || !!over || store.get('noticeSeen', '') === text;
    if (box.hidden) return;
    box.replaceChildren(h('span', { text }), h('button', { type: 'button', 'aria-label': '關閉公告', onclick: () => { store.set('noticeSeen', text); box.hidden = true; } }, svg(CLOSE)));
  }

  // ───────── 不喜歡的遊戲、收藏 ─────────
  let nopeIds = new Set(S.nopes.map((x) => x.id));
  const saveNope = () => {
    nopeIds = new Set(S.nopes.map((x) => x.id));
    store.set('nope', S.nopes);
  };
  function removeNope(id) {
    S.nopes = S.nopes.filter((x) => x.id !== id);
    saveNope();
  }
  let toastTimer = 0;
  function toast(text, label, onAction) {
    let el = $('#toast');
    if (!el) {
      el = h('div', { id: 'toast', class: 'toast', role: 'status' });
      document.body.append(el);
    }
    el.replaceChildren(h('span', { text }), label ? h('button', { type: 'button', onclick: () => { el.hidden = true; onAction(); } }, label) : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 7000);
  }
  // 只重畫清單、不動上面的篩選列（畫面會停在原地）；目前不在清單上就整頁重畫
  const redrawList = () => (S.tab === 'sale' && saleDom ? updateList(false) : S.tab === 'free' && freeDom ? updateFree() : RENDER[S.tab]());
  // 標為不喜歡：馬上從畫面拿掉，並給一個「復原」的機會
  function dislike(id, title, f) {
    const wasFav = S.favs.delete(id);
    if (wasFav) store.set('fav', [...S.favs]);
    if (wasFav) favChanged(id);
    if (!nopeIds.has(id)) S.nopes.push({ id, t: title, ...(f & F.ADULT ? { x: 1 } : {}) });
    saveNope();
    redrawList();
    refreshDots();
    toast(`已隱藏「${title}」，之後不再顯示`, '復原', () => {
      removeNope(id);
      if (wasFav) toggleFav(id);
      redrawList();
    });
  }
  const nopeBtn = (id, title, cls, f) =>
    h('button', { type: 'button', class: cls, title: '不喜歡，不再顯示這款遊戲', 'aria-label': `不喜歡「${title}」，不再顯示`, onclick: (ev) => { ev.stopPropagation(); if (cls.includes('icon-btn')) closeGame(); dislike(id, title, f); } }, svg(NOPE));

  // 收藏特價通知（push.js）。收藏有變動，登記的清單也跟著更新；加收藏時就已經在特價的要記下來，免得又通知一次
  let PUSH = null;
  async function favChanged(id) {
    if (!PUSH || PUSH.state() !== 'on') return;
    const e = S.favs.has(id) ? await getEntry(id).catch(() => null) : null;
    if (e && (homeRow(e) || {}).sale) PUSH.know(id);
    PUSH.sync();
  }
  function toggleFav(id) {
    if (S.favs.has(id)) S.favs.delete(id);
    else S.favs.add(id);
    store.set('fav', [...S.favs]);
    favChanged(id);
    const on = S.favs.has(id);
    document.querySelectorAll(`[data-fav="${id}"]`).forEach((b) => {
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', on ? '取消收藏' : '加入收藏');
    });
    refreshDots();
  }
  const starBtn = (id, cls) =>
    h('button', { type: 'button', class: cls, 'data-fav': id, 'aria-pressed': String(S.favs.has(id)), 'aria-label': S.favs.has(id) ? '取消收藏' : '加入收藏', onclick: (ev) => { ev.stopPropagation(); toggleFav(id); } }, svg(STAR));
  // 臺灣區現在的價格（收藏與紅點用）
  const homeRow = (entry) => priceRows(entry).find((x) => x.c.cc === S.meta.home);
  async function refreshDots() {
    refreshGiftDot();
    const dot = $('#favDot');
    if (!S.favs.size) return void (dot.hidden = true);
    const list = await Promise.all([...S.favs].map((id) => getEntry(id).catch(() => null)));
    dot.hidden = !list.some((e) => e && !S.banIds.has(e.id) && !banned(e.f, markOf(e.id)) && (homeRow(e) || {}).sale);
  }

  // ───────── 標籤小方塊 ─────────
  const partyTag = (f) => (f & F.PARTY && siteOn('party') ? h('span', { class: 'tag party', title: 'Steam 玩家標為派對遊戲', text: '派對' }) : null);
  const zhTag = (f) => (!siteOn('zh') ? null : f & F.TC ? h('span', { class: 'tag zh', title: '有繁體中文', text: '繁中' }) : f & F.SC ? h('span', { class: 'tag zh maybe', title: '有簡體中文，沒有繁體', text: '簡中' }) : null);
  const deckTag = (f) => (deckOf(f) >= 2 && siteOn('deck') ? h('span', { class: 'tag', title: deckOf(f) === 3 ? 'Steam Deck 已驗證' : 'Steam Deck 可玩', text: 'Deck' }) : null);
  // 史低標籤：現在的特價跟「這一波特價之前」的最低價比，一樣是平史低（1）、更便宜是新史低（2）。管理員關掉「史低」就都不顯示
  const sinceText = () => S.meta.since.replace(/-/g, '/');
  const LOW_NAME = { 1: '平史低', 2: '新史低' };
  const lowTag = (flag) => (!LOW_NAME[flag] || !siteOn('low') ? null
    : h('span', { class: 'tag low' + (flag === 2 ? ' new' : ''), title: `${sinceText()} 開始記錄以來，${flag === 2 ? '比這次特價之前的最低價還便宜' : '跟這次特價之前的最低價一樣'}`, text: LOW_NAME[flag] }));
  const markTags = (m) => [
    m.r !== undefined ? h('span', { class: 'tag rec', title: m.r || '站長推薦', text: '推薦' }) : null,
    ...S.site.cats.filter((c) => m.c.includes(c.id)).map((c) => h('span', { class: 'tag cat', text: c.name })),
  ];
  function reviewLine(q, r) {
    const x = X.rating(q, r);
    return h('span', { class: 'rate ' + x.kind }, h('b', { text: x.text }), r >= 10 ? ` ${q}%・${manyOf(r, '則')}` : '');
  }

  // ───────── 「特價」與「免費」共用的篩選（按下後兩邊都有效） ─────────
  const toggle = (prop, label, title, redraw, keep) =>
    h('button', { type: 'button', class: 'toggle', title, 'aria-pressed': String(S[prop]), onclick: (ev) => { S[prop] = !S[prop]; if (keep) store.set(prop, S[prop]); ev.currentTarget.setAttribute('aria-pressed', String(S[prop])); redraw(); } }, label);
  const tagToggles = (redraw) => [
    siteOn('zh') ? toggle('zh', '有中文', '只看有繁體或簡體中文的遊戲', redraw) : null,
    siteOn('party') ? toggle('party', '派對', '只看玩家標為派對遊戲的', redraw) : null,
    siteOn('deck') ? toggle('deck', 'Steam Deck', '只看 Steam Deck 已驗證或可玩的遊戲', redraw) : null,
  ];
  const adultToggle = (redraw) => (siteOn('adult') ? toggle('hideAdult', '隱藏成人向', '依 Steam 官方的成人內容標示與站長的標記判斷', () => { redraw(); refreshGiftDot(); }, true) : null);
  const passes = (r) => (!S.hideAdult || !isAdult(r.f, markOf(r.id))) && (!picked('zh') || r.f & (F.TC | F.SC)) && (!picked('party') || r.f & F.PARTY) && (!picked('deck') || deckOf(r.f) >= 2);
  // 不喜歡的遊戲、管理員隱藏或關掉的，一律當作不存在
  const visible = (r) => !nopeIds.has(r.id) && !S.banIds.has(r.id) && !banned(r.f, markOf(r.id));

  // ───────── 特價清單 ─────────
  const SORTS = [['hot', '最熱銷'], ['pct', '折扣最多'], ['price', '價格最低'], ['rate', '評價最好'], ['end', '即將結束'], ['new', '最新特價'], ['rel', '最新上市'], ['name', '依名稱']];
  let saleDom = null;
  let observer = null;

  // 「說明」分頁只有管理員看得到，所以這句也放在特價頁最下面
  const UNOFFICIAL = '這是個人使用的非官方工具，與 Valve 和 Steam 無關，價格一律以 Steam 商店實際顯示為準。';
  const footNote = () => h('p', { class: 'foot-note', text: UNOFFICIAL });

  function renderSale() {
    if (boardOn()) return renderBoard();
    const view = $('#view');
    const m = S.meta;
    const regions = h('div', { class: 'regions', role: 'group', 'aria-label': '選擇地區' },
      m.countries.map((c) =>
        h('button', { type: 'button', class: 'region', 'data-cc': c.cc, 'aria-pressed': String(c.cc === S.cc), disabled: !c.ok, title: c.ok ? null : '還沒有這個地區的資料', onclick: () => pickRegion(c.cc) },
          h('span', { class: 'cc', text: c.tag || c.cc }), c.name)));
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '列出範圍' },
      [[false, '熱門', `評論 ${m.hotReviews} 則以上，或正在熱銷的遊戲`], [true, '全部', '連評論很少的遊戲也列出來']].map(([v, label, title]) =>
        h('button', { type: 'button', title, 'aria-pressed': String(S.wide === v), onclick: (ev) => { S.wide = v; store.set('wide', v); [...ev.currentTarget.parentNode.children].forEach((b) => b.setAttribute('aria-pressed', String(b === ev.currentTarget))); updateList(true); } }, label)));
    const sort = h('select', { class: 'select', id: 'sortBy', 'aria-label': '排序方式', onchange: (ev) => { S.sort = ev.target.value; store.set('sort', S.sort); updateList(true); } },
      SORTS.map(([v, label]) => h('option', { value: v, selected: S.sort === v }, label)));
    const redraw = () => updateList(true);
    const input = h('input', { type: 'search', id: 'saleFilter', placeholder: '在特價裡找遊戲', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': '在特價裡找遊戲', value: S.q,
      oninput: (ev) => { S.q = ev.target.value; updateList(true); } });
    const extra = h('span', { class: 'extra' }); // 站長推薦、分類標籤的篩選（由 drawExtra 填）
    const filters = h('div', { class: 'filters' }, seg, sort, tagToggles(redraw),
      siteOn('low') ? toggle('low', '史低', '只看新史低、平史低的遊戲', redraw) : null, extra, adultToggle(redraw),
      h('div', { class: 'field' }, input));
    const bulk = m.bulk && live(m.bulk.end) && S.cc === m.home
      ? h('p', { class: 'bulk' }, h('b', null, '大特賣進行中'), `多數特價到 ${md(m.bulk.end * 1000)} ${clock(m.bulk.end * 1000)} 為止`) : null;
    const count = h('p', { class: 'count', 'aria-live': 'polite' });
    const list = h('ul', { class: 'list' });
    const sentinel = h('div', { class: 'sentinel' });
    saleDom = { regions, count, list, extra, sig: '' };
    view.replaceChildren(switcher(), regions, filters, ...(bulk ? [bulk] : []), count, list, sentinel, footNote());
    if (observer) observer.disconnect();
    observer = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) growList(); }, { rootMargin: '600px' }) : null;
    if (observer) observer.observe(sentinel);
    const cur = regions.querySelector('[aria-pressed="true"]');
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
    updateList(true);
  }
  function pickRegion(cc) {
    S.cc = cc;
    store.set('cc', cc);
    saleDom.regions.querySelectorAll('.region').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cc === cc)));
    const bulk = $('.bulk');
    if (bulk) bulk.hidden = cc !== S.meta.home;
    updateList(true);
  }

  // 評價排序：好評率要打折扣，評論愈少折愈多，免得 10 則全好評的排在 10 萬則 97% 前面
  const score = (r) => r.q / 100 - (r.q / 100 - 0.5) * 2 ** -Math.log10(r.r + 1);
  const ORDER = {
    hot: (a, b) => a.ord - b.ord,
    pct: (a, b) => b.c - a.c || a.ord - b.ord,
    price: (a, b) => a.s - b.s || a.ord - b.ord,
    rate: (a, b) => score(b) - score(a),
    end: (a, b) => (a.t || 9e12) - (b.t || 9e12) || a.ord - b.ord,
    new: (a, b) => b.g - a.g || a.ord - b.ord,
    rel: (a, b) => b.d - a.d || a.ord - b.ord,
    name: (a, b) => a.n.localeCompare(b.n, 'zh-Hant'),
  };
  // 有被推薦的遊戲、有套到遊戲上的分類標籤，才會出現對應的篩選按鈕
  function drawExtra() {
    const sig = JSON.stringify([S.hasRec, S.liveCats]);
    if (saleDom.sig === sig) return;
    saleDom.sig = sig;
    const btn = (label, title, on, flip) => h('button', { type: 'button', class: 'toggle', title, 'aria-pressed': String(on()), onclick: (ev) => { flip(); ev.currentTarget.setAttribute('aria-pressed', String(on())); updateList(true); } }, label);
    saleDom.extra.replaceChildren(
      ...(S.hasRec ? [btn('推薦', '只看站長推薦的遊戲', () => S.rec, () => { S.rec = !S.rec; })] : []),
      ...S.liveCats.map((c) => btn(c.name, `只看標了「${c.name}」的遊戲`, () => S.cat.has(c.id), () => (S.cat.has(c.id) ? S.cat.delete(c.id) : S.cat.add(c.id)))));
  }
  let viewRows = [];
  function updateList(reset) {
    if (!saleDom || S.tab !== 'sale') return;
    drawExtra();
    const rec = S.rec && S.hasRec;
    const cats = S.liveCats.filter((x) => S.cat.has(x.id));
    const wide = S.wide || rec || cats.length > 0; // 站長標記的可能是冷門遊戲，所以篩選這些時連「其餘」那一段也讀
    const cc = S.cc;
    const c = country(cc);
    if (reset) S.limit = 40;
    // 需要哪幾段：熱門＝第 0、1 段；全部再加第 2 段。先到的先顯示，其餘在背景讀，讀到了再重畫一次
    const need = wide ? [0, 1, 2] : [0, 1];
    const got = S.sale[cc] || [];
    const ready = need.filter((k) => Array.isArray(got[k]));
    const lack = need.filter((k) => !Array.isArray(got[k]));
    if (lack.length) {
      const again = () => S.cc === cc && S.tab === 'sale' && updateList(false);
      loadSale(cc, lack[0]).then(again).catch(() => {
        if (S.cc !== cc || S.tab !== 'sale' || !saleDom) return;
        saleDom.count.textContent = '';
        if (!ready.length) saleDom.list.replaceChildren(h('li', { class: 'state' }, h('b', null, '讀不到這個地區的資料'), '請檢查網路後再試一次。'));
        else saleDom.count.textContent = '其餘的特價讀不到，請檢查網路後重新整理。';
      });
    }
    if (!ready.length) {
      saleDom.count.textContent = `正在讀取${c.name}的特價清單…`;
      saleDom.list.replaceChildren();
      viewRows = []; // 讀取期間清單是空的，會觸發「往下載入更多」；清掉才不會把上一個地區的遊戲接上來
      return;
    }
    const q = normQ(S.q);
    const shown = ready.flatMap((k) => got[k]).filter((r) => live(r.t) && visible(r));
    const marked = (m) => (!rec || m.r !== undefined) && cats.every((x) => m.c.includes(x.id));
    const rows = shown.filter((r) => marked(markOf(r.id)) && passes(r) && (!picked('low') || r.low)
      && (!q || (r.k ||= normQ(r.n + ' ' + r.e + ' ' + r.a)).includes(q)));
    viewRows = rows.sort(ORDER[S.sort] || ORDER.hot);
    const what = wide ? '' : '熱門';
    saleDom.count.textContent = lack.length
      ? `正在讀取其餘的特價，先列出最熱銷的 ${int(rows.length)} 款…`
      : rows.length === shown.length ? `${c.name}${what}特價 ${int(rows.length)} 款` : `${c.name}${what}特價 ${int(shown.length)} 款，符合條件 ${int(rows.length)} 款`;
    if (!rows.length) {
      const more = !wide && c.all > c.n;
      saleDom.list.replaceChildren(lack.length ? '' : h('li', { class: 'state' },
        shown.length ? [h('b', null, '沒有符合條件的遊戲'), more ? '試著放寬篩選條件，或把「熱門」改成「全部」。' : '試著放寬篩選條件，或清空搜尋文字。']
          : [h('b', null, `${c.name}目前沒有可顯示的特價`), '這一波特價可能剛結束，下次更新後就會換新。']));
      return;
    }
    saleDom.list.replaceChildren(...viewRows.slice(0, S.limit).map((r) => card(r, c)));
  }
  function growList() {
    if (S.tab !== 'sale' || !saleDom || S.limit >= viewRows.length) return;
    const c = country(S.cc);
    const next = viewRows.slice(S.limit, S.limit + 40);
    S.limit += next.length;
    saleDom.list.append(...next.map((r) => card(r, c)));
  }
  const bigPrice = (twd, isTw) => (twd < 0.5 ? h('span', { class: 'nt', text: '免費' }) : h('span', { class: 'nt' }, h('small', null, isTw ? 'NT$' : '約 NT$'), nt(twd)));

  // 清單上的一張卡片。right＝右邊那一塊（價格或在線人數），head、tail＝標籤前面、後面要接的東西
  function listCard(r, right, head, tail) {
    const mark = markOf(r.id);
    return h('li', { class: 'card' },
      h('button', { type: 'button', class: 'card-main', onclick: () => openGame(r.id, r) },
        thumb(r.id, isAdult(r.f, mark) ? null : r.i, r.n),
        h('span', { class: 'info' }, h('span', { class: 'title', text: r.n }), reviewLine(r.q, r.r)),
        h('span', { class: 'price' }, right),
        h('span', { class: 'foot' }, head, zhTag(r.f), partyTag(r.f), markTags(mark), deckTag(r.f), tail)),
      starBtn(r.id, 'star'), nopeBtn(r.id, r.n, 'nope', r.f), mark.r ? h('p', { class: 'hint say' }, h('b', null, '站長：'), mark.r) : null);
  }
  // 追加內容沒有自己的遊戲頁，點了直接到 Steam
  const dlcCard = (g) => h('li', { class: 'card' },
    extLink(steamUrl(g.id), 'card-main dlc',
      thumb(g.id, isAdult(g.f, markOf(g.pid)) ? null : g.i, g.n),
      h('span', { class: 'info' }, h('span', { class: 'title', text: g.n }), g.pn ? h('span', { class: 'need', text: `要先有《${g.pn}》` }) : null),
      h('span', { class: 'price' }, h('span', { class: 'nt', text: '免費' }), h('span', { class: 'local' }, h('s', null, `NT$${nt(g.o)}`))),
      h('span', { class: 'foot' }, whenTag(g.t), h('span', { class: 'more-link', text: '到 Steam 領 ↗' }))));
  const whenTag = (end) => {
    const { text, soon } = endText(end);
    return text ? h('span', { class: 'when' + (soon ? ' soon' : ''), text }) : null;
  };
  function card(r, c) {
    const isTw = c.cur === 'TWD';
    return listCard(r,
      [bigPrice(toTwd(r.s, c), isTw), h('span', { class: 'local' }, isTw ? null : money(r.s, c.cur) + ' ', h('s', null, money(r.o, c.cur)))],
      [h('span', { class: 'tag pct', text: `−${r.c}%` }), lowTag(r.low)],
      whenTag(r.t));
  }

  // ───────── 關注排行 ─────────
  // 名次由 rank.json 提供（每天記下官方商店的人氣順序，見 scripts/lib/rank.mjs）；要不要顯示、排第幾，篩選完才在這裡算
  const SPANS = { d: ['今日', '', '前一天', 1], w: ['本週', '本週是最近 7 天的平均。', '再前面 7 天', 7], m: ['本月', '本月是最近 30 天的平均。', '再前面 30 天', 30] };
  const BOARD_SIZE = 50;
  let boardDom = null;
  const boardOn = () => S.board && !!S.meta.rank;
  const loadRank = () => once(S, 'rankJob', async () => (S.rankData = await getJson('rank.json')));
  const switcher = () => (!S.meta.rank ? '' : h('div', { class: 'modes', role: 'group', 'aria-label': '特價頁要看什麼' },
    [[true, '關注排行'], [false, '全部特價']].map(([v, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(boardOn() === v), onclick: () => { if (boardOn() === v) return; S.board = v; renderSale(); window.scrollTo(0, 0); } }, label))));
  function renderBoard() {
    if (observer) observer.disconnect();
    saleDom = null;
    const seg = (label, prop, list) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, list.map(([v, text]) =>
      h('button', { type: 'button', 'aria-pressed': String(S[prop] === v), onclick: (ev) => { S[prop] = v; store.set(prop, v); [...ev.currentTarget.parentNode.children].forEach((b) => b.setAttribute('aria-pressed', String(b === ev.currentTarget))); paintBoard(); } }, text)));
    boardDom = { count: h('p', { class: 'count', 'aria-live': 'polite' }), list: h('ul', { class: 'list' }), note: h('p', { class: 'board-note' }) };
    $('#view').replaceChildren(switcher(), h('div', { class: 'filters' },
      seg('哪一段時間', 'span', Object.entries(SPANS).map(([v, x]) => [v, x[0]])), seg('列哪些遊戲', 'scope', [['sale', '特價中'], ['all', '全部遊戲']]), adultToggle(paintBoard)),
      boardDom.count, boardDom.list, boardDom.note, footNote());
    paintBoard();
  }
  async function paintBoard() {
    const dom = boardDom;
    if (!S.rankData) {
      dom.count.textContent = '正在讀取排行…';
      try {
        await loadRank();
      } catch {
        if (dom !== boardDom || S.tab !== 'sale' || !boardOn()) return;
        dom.count.textContent = '';
        return dom.list.replaceChildren(h('li', { class: 'state' }, h('b', null, '讀不到排行'), '請檢查網路後再試一次。'));
      }
      if (dom !== boardDom || S.tab !== 'sale' || !boardOn()) return; // 讀取途中已經切到別處
    }
    const { G, day } = S.rankData;
    const [name, what, before, len] = SPANS[S.span];
    const { now, prev, days } = S.rankData[S.span];
    const sale = S.scope === 'sale';
    const ok = (id) => G[id] && boardShows(id, G[id], sale);
    const nameOf = (id) => normQ(G[id][0]) || id;
    // 同名的（例如 Switch 版和 Switch 2 版）只列名次高的那個，後面的遞補
    const pick = (ids) => {
      const seen = new Set();
      return ids.filter((id) => ok(id) && !seen.has(nameOf(id)) && seen.add(nameOf(id))).slice(0, BOARD_SIZE);
    };
    const top = pick(now);
    const was = prev && new Map(pick(prev).map((id, i) => [nameOf(id), i]));
    dom.count.textContent = `${name}排行（${md(Date.parse(day + 'T12:00'))}）・${sale ? '特價中' : '全部遊戲'}前 ${top.length} 名`;
    dom.list.replaceChildren(...(top.length ? top.map((id, i) => {
      const li = boardCard(id, G[id], sale, !was ? null : move(was.has(nameOf(id)) ? was.get(nameOf(id)) - i : null));
      li.prepend(h('span', { class: 'pos' + (i < 3 ? ' top3' : ''), 'aria-label': `第 ${i + 1} 名`, text: String(i + 1) }));
      return li;
    }) : [h('li', { class: 'state' }, h('b', null, '排行裡沒有符合的遊戲'), '等下一次更新就會有新的排行。')]));
    dom.note.replaceChildren(what,
      days < len ? `目前累積 ${days} 天${days === 1 ? '，所以跟今日一樣' : ''}。` : '',
      was ? `升降是跟${before}比。` : `${len === 1 ? '明天' : `滿 ${len} 天後`}開始標出升降。`,
      h('br'), '名次依 Steam 臺灣區的熱銷順序計算，不是銷售數字，也不是本站的收藏數。不列免費遊戲，免費的請看底下的「免費」。');
  }
  // 升降：正的是上升幾名、負的是下降幾名、0 沒變、null 是上一期不在前 50 名
  const move = (n) => (n === null ? h('span', { class: 'move new', text: '新進榜' })
    : n === 0 ? h('span', { class: 'move', 'aria-label': '名次沒變', text: '—' })
      : h('span', { class: 'move ' + (n > 0 ? 'up' : 'down'), 'aria-label': `${n > 0 ? '上升' : '下降'} ${Math.abs(n)} 名`, text: `${n > 0 ? '▲' : '▼'}${Math.abs(n)}` }));
  const boardRow = (id, [n, r, q, f, i, s, o, c, t, low = 0]) => ({ id: Number(id), n, e: '', r, q, f, i, s, o, c, t, low }); // 最後一欄：史低標籤，有才有
  const boardShows = (id, g, sale) => {
    const r = boardRow(id, g);
    return visible(r) && (!S.hideAdult || !isAdult(r.f, markOf(r.id))) && r.s >= 0 && (!sale || (r.c > 0 && live(r.t)));
  };
  function boardCard(id, g, sale, moved) {
    const r = boardRow(id, g);
    const cut = r.c > 0 && live(r.t);
    return listCard(r,
      [bigPrice(cut ? r.s : r.o, true), cut ? h('span', { class: 'local' }, h('s', null, `NT$${nt(r.o)}`)) : null],
      [moved, cut ? h('span', { class: 'tag pct', text: `−${r.c}%` }) : null, cut ? lowTag(r.low) : null],
      cut ? whenTag(r.t) : null);
  }

  // ───────── 免費遊戲 ─────────
  // 推薦＝檔案裡排好的順序（玩的人多，而且好評率達標），站長推薦的再往前放
  const FSORTS = [['rec', '推薦'], ['play', '最多人玩'], ['rate', '評價最好'], ['rel', '最新上市']];
  const FORDER = {
    rec: (a, b) => (markOf(b.id).r !== undefined) - (markOf(a.id).r !== undefined) || a.ord - b.ord,
    play: (a, b) => b.pl - a.pl || a.ord - b.ord,
    rate: ORDER.rate,
    rel: ORDER.rel,
  };
  const loadFree = () => once(S, 'free', async () => {
    const d = await getJson('free.json');
    return (S.free = { gift: d.gift, soon: d.soon || [], week: d.week, dlc: d.dlc || [], list: d.id.map((id, i) => ({ id, n: d.n[i], r: d.r[i], q: d.q[i], f: d.f[i], d: d.d[i], i: d.i[i], pl: d.pl[i], ord: i })) });
  });
  // 開發者說哪天要改成付費（YYYY-MM-DD，沒寫清楚就是空的）。各地時差最多差一天多，所以過了兩天才當作已經收費
  const paidDay = (w) => (w ? `${Number(w.slice(5, 7))}/${Number(w.slice(8, 10))}` : '');
  const stillFree = (w) => !w || Date.parse(w) + 2 * 86400000 > Date.now();
  // 現在看得到的限時免費：gift＝領了就是你的，soon＝快改成付費，week＝免費週末（只能玩到截止），dlc＝限時送的追加內容
  function giftsNow() {
    const ok = (id, f) => visible({ id, f }) && (!S.hideAdult || !isAdult(f, markOf(id)));
    const d = S.free && S.free.list ? S.free : { gift: [], soon: [], week: [], dlc: [] };
    return {
      gift: d.gift.filter((g) => live(g.t) && ok(g.id, g.f)), soon: d.soon.filter((g) => stillFree(g.w) && ok(g.id, g.f)),
      week: d.week.filter((g) => live(g.t) && ok(g.id, g.f)), dlc: d.dlc.filter((g) => live(g.t) && ok(g.pid, g.f)),
    };
  }
  // 有還沒看過的限時免費遊戲時，底下的「免費」亮紅點；打開「限時免費」就算看過了（追加內容不算，免得常常亮）
  const giftKeys = () => { const g = giftsNow(); return ['gift', 'soon', 'week'].flatMap((k) => g[k].map((x) => k[0] + x.id)); };
  function refreshGiftDot() {
    const seen = new Set(idList(store.get('giftSeen', [])));
    $('#giftDot').hidden = giftKeys().every((k) => seen.has(k));
  }
  let freeDom = null;
  function renderFree() {
    const view = $('#view');
    const say = (title, text) => view.replaceChildren(h('p', { class: 'state' }, title ? h('b', null, title) : null, text));
    if (!S.meta.free) return say('還沒有免費遊戲的資料', '下一次更新完成後就會出現。');
    if (!S.free || !S.free.list) {
      say('', '正在讀取免費遊戲…');
      loadFree().then(() => S.tab === 'free' && renderFree(), () => S.tab === 'free' && say('讀不到免費遊戲的清單', '請檢查網路後再試一次。'));
      return;
    }
    // 最上面兩個按鈕：一次只看一種
    const num = h('b', { class: 'num' });
    const btns = [[false, '一直免費'], [true, '限時免費']].map(([v, label]) => h('button', { type: 'button', onclick: () => { S.gift = v; draw(); } }, label, v ? [' ', num] : null));
    const body = h('div');
    const draw = () => {
      btns.forEach((b, k) => b.setAttribute('aria-pressed', String(S.gift === !!k)));
      freeDom = { num, list: h('ul', { class: 'list free-list' }), count: h('p', { class: 'count', 'aria-live': 'polite' }), gifts: h('div', { class: 'gifts' }) };
      const sort = h('select', { class: 'select', id: 'freeSort', 'aria-label': '排序方式', onchange: (ev) => { S.fsort = ev.target.value; store.set('fsort', S.fsort); updateFree(); } },
        FSORTS.map(([v, label]) => h('option', { value: v, selected: S.fsort === v }, label)));
      body.replaceChildren(...(S.gift ? [freeDom.gifts] : [h('div', { class: 'filters' }, sort, tagToggles(updateFree), adultToggle(updateFree)), freeDom.count, freeDom.list]));
      updateFree();
    };
    view.replaceChildren(h('div', { class: 'seg free-seg', role: 'group', 'aria-label': '看哪一種免費遊戲' }, btns), body);
    draw();
  }
  function updateFree() {
    if (!freeDom || S.tab !== 'free') return;
    const { gift, soon, week, dlc } = giftsNow();
    const n = gift.length + soon.length + week.length + dlc.length;
    freeDom.num.textContent = n || '';
    if (S.gift) store.set('giftSeen', giftKeys());
    refreshGiftDot();
    if (S.gift) {
      const part = (title, text, cards) => (cards.length ? [h('h2', null, title), h('p', null, text), h('ul', { class: 'list' }, cards)] : []);
      freeDom.gifts.replaceChildren(...(n ? [
        ...part('領了就是你的', '平常要錢，現在 0 元。截止前到 Steam 領取，之後就一直是你的。', gift.map((g) => card({ ...g, s: 0, c: 100 }, country(S.meta.home)))),
        ...part('快改成付費', '現在免費，開發者說之後會收費。先加進 Steam 收藏庫，收費之後還是你的。', soon.map((g) => listCard(g, [h('span', { class: 'nt', text: '免費' }), h('span', { class: 'local', text: g.w ? `${paidDay(g.w)} 起收費` : '之後會收費' })]))),
        ...part('免費週末', '這幾天可以免費玩，時間到了要買才能繼續。', week.map((g) => listCard(g, [h('span', { class: 'nt', text: '免費玩' }), h('span', { class: 'local', text: `現價 NT$${nt(g.s)}` })], null, whenTag(g.t)))),
        ...part('限時送的追加內容', '平常要錢的角色包、擴充包，現在 0 元，領了就是你的。要先有那款遊戲才用得到。', dlc.map(dlcCard)),
      ] : [h('div', { class: 'state' }, h('b', null, '現在沒有限時免費的遊戲'), '平常要錢、暫時免費的遊戲會放在這裡。有新的時候，底下的「免費」會出現紅點。')]));
      return;
    }
    const good = S.meta.free.good;
    const rec = !FORDER[S.fsort] || S.fsort === 'rec';
    const shown = S.free.list.filter((r) => visible(r) && (!rec || r.q >= good || markOf(r.id).r !== undefined));
    const rows = shown.filter(passes).sort(rec ? FORDER.rec : FORDER[S.fsort]);
    freeDom.count.textContent = `${rec ? '玩的人多、評價也好' : '一直免費'}的熱門遊戲 ${int(shown.length)} 款${rows.length === shown.length ? '' : `，符合條件 ${int(rows.length)} 款`}。在線人數是 ${md(Date.parse(S.meta.updated))} ${clock(Date.parse(S.meta.updated))} 更新時的。`;
    freeDom.list.replaceChildren(...(rows.length
      ? rows.map((r) => listCard(r, [h('span', { class: 'nt', text: many(r.pl) }), h('span', { class: 'local', text: '人在玩' })]))
      : [h('li', { class: 'state' }, h('b', null, '沒有符合條件的遊戲'), '試著放寬篩選條件。')]));
  }

  // ───────── 遊戲頁面（價格／語言／評論／資訊／畫面） ─────────
  // 點進一款遊戲後蓋在清單上面的一整頁。網址會變成 #g/編號，所以手機的返回手勢會回到清單，也可以把網址存起來直接開。
  // 左上角的返回、看圖的叉叉都是自己把畫面收起來，不要改成叫瀏覽器「上一頁」（history.back）：
  // iPhone 把網頁從背景叫回來之後，瀏覽器有時不理「上一頁」，等它的話就會卡在遊戲頁出不去。
  const GTABS = [['price', '價格'], ['lang', '語言'], ['review', '評論'], ['info', '資訊'], ['shots', '畫面']];
  let game = null; // 目前開著的遊戲
  let lastFocus = null;

  const routeOf = () => {
    const m = location.hash.match(/^#g\/(\d+)(?:\/([pv])(\d+))?$/);
    return m ? { id: Number(m[1]), kind: m[2] || '', at: Number(m[3] || 0) } : null;
  };
  // 瀏覽器的上一頁紀錄：打開遊戲頁疊一層、放大看圖再疊一層，手機的返回手勢才會一層一層退。
  // 自己收起畫面時只改網址，那一層留給下一次用，所以最多兩層。layer＝現在在第幾層
  const layerNow = () => (history.state && history.state.layer) || 0;
  let layer = layerNow();
  // 改網址。want＝至少要在第幾層，不到的話往上疊一層
  function setHash(hash, want = 0) {
    try {
      const at = layerNow();
      if (want > at) {
        if (!history.state) history.replaceState({ layer: 0 }, ''); // 底下那一頁也記上層數，退回來的時候才認得
        history.pushState({ layer: at + 1 }, '', hash);
      } else history.replaceState(history.state, '', hash);
    } catch {
      /* 有些環境不能改網址，功能照常 */
    }
    layer = layerNow();
  }
  const listHash = () => '#' + (S.tab === 'free' && S.gift ? 'gift' : S.tab); // 清單現在的網址
  // 網址變了（手機的返回手勢、從通知點進來、手動改網址）之後，讓畫面跟上
  function syncRoute() {
    const back = history.state && layerNow() < layer; // 往回退了一層（通知或手動改的網址沒有記層數，不算）
    layer = layerNow();
    const r = routeOf();
    if (r && back) {
      // 退到的那一層可能是早就關掉的遊戲，所以不看網址：只收起最上面的，再把網址改成跟畫面一樣
      if (!$('#viewer').hidden) hideViewer();
      else if (game) hideGame();
      return setHash(game ? '#g/' + game.id : listHash());
    }
    if (r) {
      if (!game || game.id !== r.id) showGame(r.id, null);
      if (r.kind) showViewer(r.kind, r.at);
      else hideViewer();
      return;
    }
    hideViewer();
    if (game) hideGame();
    const t = location.hash.slice(1);
    if (t === 'gift' ? !(S.tab === 'free' && S.gift) : RENDER[t] && t !== S.tab) go(t, false);
  }
  function openGame(id, row) {
    lastFocus = document.activeElement;
    setHash('#g/' + id, 1);
    showGame(id, row);
  }
  function closeGame() {
    hideGame();
    setHash(listHash());
  }
  function hideGame() {
    game = null;
    $('#game').hidden = true;
    document.body.style.overflow = '';
    if (lastFocus && lastFocus.isConnected && lastFocus.focus) lastFocus.focus();
    lastFocus = null;
  }

  // 返回、關閉用的按鈕：手指一放開就動作，不等瀏覽器補上「點擊」。iPhone 主畫面的網頁有時會漏掉那一下，看起來就像按了沒反應
  function quickBtn(props, act, icon) {
    const btn = h('button', { type: 'button', ...props, onclick: act }, icon);
    btn.addEventListener('touchend', (ev) => {
      const { clientX: x, clientY: y } = ev.changedTouches[0];
      const r = btn.getBoundingClientRect();
      if (!ev.cancelable || ev.touches.length || x < r.left || x > r.right || y < r.top || y > r.bottom) return; // 正在捲動，或手指滑開了
      ev.preventDefault(); // 不要再補點擊，不然畫面收起來之後會點到底下的東西
      act();
    });
    return btn;
  }

  // keep＝同一頁重畫，停在原來的位置；'admin'＝管理員剛在這一頁改了標記，管理區保持打開
  async function showGame(id, row, tab, keep) {
    const keepTop = keep ? $('#game').scrollTop : 0;
    const keepId = keep && document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.set : '';
    const me = (game = { id, entry: null, info: undefined, tab: tab || 'price' });
    const body = $('#gameBody');
    const backBtn = quickBtn({ class: 'icon-btn', 'aria-label': '返回' }, closeGame, svg(BACK));
    const name0 = (row && row.n) || '';
    const top = (t, full) => h('header', { class: 'gtop' }, backBtn, h('p', { class: 'gtop-title', text: t }), h('div', { class: 'gtop-actions' }, full ? [starBtn(id, 'icon-btn'), nopeBtn(id, t, 'icon-btn nope-btn', me.entry.f)] : null));
    const wait = (msg) => body.replaceChildren(top(name0, false), h('section', { class: 'ghead' }, h('h2', { id: 'gameTitle', text: name0 || `編號 ${id}` })), msg);
    if (!keep) {
      wait(h('p', { class: 'state', text: '正在讀取這款遊戲的資料…' }));
      $('#game').hidden = false;
      $('#game').scrollTop = 0;
      document.body.style.overflow = 'hidden';
      backBtn.focus();
    }

    let entry;
    try {
      entry = await getEntry(id);
    } catch {
      entry = undefined;
    }
    if (game !== me) return; // 讀取途中已經關掉或換了一款
    if (!entry) {
      wait(h('div', { class: 'state' }, h('b', null, entry === null ? '找不到這款遊戲的資料' : '讀不到這款遊戲的資料'), entry === null ? '可能已經下架，或還沒收錄。' : '請檢查網路後再試一次。', h('p', null, extLink(steamUrl(id), 'btn-link', '到 Steam 商店看 ↗'))));
      return;
    }
    const admin = canAdmin();
    const mark = markOf(id);
    const gone = S.banIds.has(id) || banned(entry.f, mark);
    if (gone && !admin) { // 直接開網址也一樣看不到（管理員還是能打開，才有辦法恢復）
      body.replaceChildren(top('', false), h('div', { class: 'state' }, h('b', { id: 'gameTitle' }, '這款遊戲沒有開放顯示'), '可以按左上角返回，看其他遊戲。'));
      return;
    }
    me.entry = entry;
    me.rows = priceRows(entry);
    const here = me.rows.find((x) => x.c.cc === S.meta.home);
    const hl = here && here.sale && entry.w ? entry.w[2] : 0; // entry.w＝[這一波特價之前的最低價, 那一天, 標籤]，只有臺灣區
    const chips = [
      here && here.sale ? h('span', { class: 'tag pct', text: `−${here.pct}%` }) : null, lowTag(hl),
      zhTag(entry.f), partyTag(entry.f), ...markTags(mark), deckTag(entry.f),
      entry.f & F.EARLY ? h('span', { class: 'tag', title: '還在開發中的搶先體驗版', text: '搶先體驗' }) : null, entry.f & F.VR ? h('span', { class: 'tag', text: '僅限 VR' }) : null,
    ].filter(Boolean);
    const when = here ? endText(here.end) : null;
    const buy = here
      ? h('div', { class: 'gbuy' },
        h('div', null, h('span', { class: 'gbuy-label', text: '臺灣' }), bigPrice(here.twd, true), here.sale ? h('s', { text: `NT$${nt(here.reg)}` }) : null,
          h('span', { class: 'when' + (when.soon ? ' soon' : ''), text: here.sale ? when.text : '目前沒有特價' }),
          entry.fw && live(entry.fw) ? h('span', { class: 'gbuy-trial', text: `免費週末：可以免費玩到 ${md(entry.fw * 1000)} ${clock(entry.fw * 1000)}` }) : null),
        extLink(steamUrl(id), 'btn-buy', '到 Steam 看 ↗'))
      : h('div', { class: 'gbuy' },
        entry.f & F.FREE ? h('div', null, h('span', { class: 'gbuy-label', text: '臺灣' }), bigPrice(0, true), entry.pl ? h('span', { class: 'when', text: manyOf(entry.pl, '人在玩') }) : null,
          entry.sp && stillFree(entry.sp[0]) ? h('span', { class: 'gbuy-trial', text: `${entry.sp[0] ? `${paidDay(entry.sp[0])} 起收費` : '之後會收費'}，先領就是你的` }) : null)
          : h('div', null, h('span', { class: 'gbuy-label', text: '臺灣沒有販售' })),
        extLink(steamUrl(id), 'btn-buy', '到 Steam 看 ↗'));
    const panel = h('div', { class: 'gpanel', role: 'tabpanel', id: 'gpanel', tabindex: '0' });
    me.panel = panel;
    const tabs = h('div', { class: 'gtabs', role: 'tablist', 'aria-label': '遊戲資料' },
      GTABS.map(([t, label]) => h('button', { type: 'button', role: 'tab', id: 'gtab-' + t, 'data-gtab': t, 'aria-controls': 'gpanel', 'aria-selected': String(t === me.tab), tabindex: t === me.tab ? '0' : '-1', onclick: () => pickGameTab(t) }, label)));
    tabs.addEventListener('keydown', (ev) => {
      const i = GTABS.findIndex(([t]) => t === me.tab);
      const next = ev.key === 'ArrowRight' ? i + 1 : ev.key === 'ArrowLeft' ? i - 1 : -1;
      if (next < 0 || next >= GTABS.length) return;
      ev.preventDefault();
      pickGameTab(GTABS[next][0]);
      tabs.querySelector('[aria-selected="true"]').focus();
    });
    const notes = h('div', { class: 'gmark' },
      gone ? h('p', { class: 'gone' }, h('b', null, '其他人看不到這款遊戲'), mark.h ? '你把它隱藏了，在下面可以恢復。' : S.banIds.has(id) ? '它的廠商在「廠商黑名單」上，到「管理員設定」可以拿掉。' : '它是成人向，而成人向目前是關掉的。') : null,
      mark.r ? h('p', { class: 'gsay' }, h('b', null, '站長推薦：'), mark.r) : null);
    // 管理員在這一頁改了標記之後，重畫這一頁與底下的清單
    const redo = () => {
      if (game !== me) return;
      showGame(id, entry, me.tab, 'admin');
      redrawList();
      refreshDots();
    };
    body.replaceChildren(top(entry.n, true),
      h('section', { class: 'ghead' }, banner(id, isAdult(entry.f, mark) ? null : entry.h, entry.n),
        h('div', { class: 'ghead-text' }, h('h2', { id: 'gameTitle', text: entry.n }), entry.e ? h('p', { class: 'alt', text: entry.e }) : null, reviewLine(entry.q, entry.r), chips.length ? h('p', { class: 'chips' }, chips) : null),
        buy),
      notes, admin ? gameAdmin(entry, redo, keep === 'admin') : '', tabs, panel);
    if (keep) {
      $('#game').scrollTop = keepTop;
      const el = keepId && body.querySelector(`[data-set="${keepId}"]`);
      if (el) el.focus({ preventScroll: true });
    } else backBtn.focus();
    renderGameTab();
    // 語言、資訊、畫面要另外讀一個小檔；讀到之後，如果正停在那幾個分頁就重畫
    let info;
    try {
      info = await getInfo(id);
    } catch {
      info = false; // 讀取失敗（null 則是「沒有這款的資料」）
    }
    if (game !== me) return;
    me.info = info;
    if (me.tab !== 'price' && me.tab !== 'review') renderGameTab();
    const r = routeOf();
    if (r && r.kind && r.id === id) showViewer(r.kind, r.at); // 直接開「某一張截圖」的網址時，等資料到了再顯示
  }
  function pickGameTab(t) {
    if (!game || !game.panel) return;
    game.tab = t;
    document.querySelectorAll('.gtabs [role="tab"]').forEach((b) => {
      const on = b.dataset.gtab === t;
      b.setAttribute('aria-selected', String(on));
      b.setAttribute('tabindex', on ? '0' : '-1');
    });
    renderGameTab();
  }
  function renderGameTab() {
    const g = game;
    if (!g || !g.panel) return;
    g.panel.setAttribute('aria-labelledby', 'gtab-' + g.tab);
    const needInfo = g.tab === 'lang' || g.tab === 'info' || g.tab === 'shots';
    if (needInfo && g.info === undefined) return g.panel.replaceChildren(h('p', { class: 'state', text: '正在讀取…' }));
    const make = { price: pricePanel, lang: langPanel, review: reviewPanel, info: infoPanel, shots: shotsPanel }[g.tab];
    g.panel.replaceChildren(...[].concat(make(g)).filter(Boolean));
  }
  const note = (title, text, href, label) => h('div', { class: 'gnote' }, h('p', null, h('b', null, title), text), href ? extLink(href, 'btn-link', label) : null);
  const noInfo = (g, what) => note(g.info === false ? '讀不到這款遊戲的詳細資料' : `這款遊戲還沒有${what}資料`, g.info === false ? '請檢查網路後再試一次。' : '新上架的遊戲要等下一次更新才會補上。', steamUrl(g.id), '到 Steam 商店看 ↗');

  // ── 價格：臺灣的最低紀錄，以及各地區由便宜排到貴（可以選要列哪些國家，pick.js）──
  let PICK = null;
  // 免費遊戲沒有價格好比，改成說明要不要另外花錢、有多少人在玩
  function freePanel(g) {
    const t = Date.parse(S.meta.updated);
    const [when, news] = g.entry.sp || [];
    const soon = g.entry.sp && stillFree(when);
    return h('section', { class: 'lowbox free' },
      soon ? h('p', null, h('b', null, '快改成付費'), `，開發者${news ? '公告' : '在商店頁'}說${when ? ` ${paidDay(when)} 起要` : '之後會'}收費。現在到 Steam 加進收藏庫，收費之後還是你的。`) : null,
      soon && news ? h('p', { class: 'links' }, extLink(newsUrl(news), 'more-link', '看開發者的公告 ↗')) : null,
      h('p', null, h('b', null, '免費遊玩'), g.entry.f & F.IAP ? '，不用買就能玩。有遊戲內購買，有些東西要另外花錢。' : '，不用買就能玩。Steam 上沒有標示遊戲內購買。'),
      g.entry.pl ? h('p', null, h('b', null, int(g.entry.pl)), ' 人在玩', h('span', { class: 'muted', text: `（${md(t)} ${clock(t)} 更新時）` })) : null, // 查不到人數就不寫
      h('p', { class: 'links' }, extLink(`https://steamdb.info/app/${g.id}/charts/`, 'more-link', 'SteamDB 看人數變化 ↗')));
  }
  function pricePanel(g) {
    if (g.entry.f & F.FREE) return freePanel(g);
    const m = S.meta;
    const w = g.entry.w; // [這一波特價之前的最低價, 那一天, 標籤]；開始記錄時就在特價的沒有這一項
    const here = g.rows.find((x) => x.c.cc === m.home);
    const was = () => [h('b', null, w[0] > 0 ? `NT$${nt(w[0])}` : '免費'), `（${ymd(w[1])}）`];
    const hl = here && here.sale && w && siteOn('low') ? w[2] : 0;
    const line = !here ? null
      : !here.sale ? (w && w[0] < here.reg ? ['紀錄以來最低：', was()] : null)
        : !w ? '開始記錄時就在特價，沒有之前的價格可以比。'
          : hl === 2 ? [lowTag(2), ' 比之前的最低價 ', was(), ' 還便宜。']
            : hl === 1 ? [lowTag(1), ' 跟之前的最低價一樣：', was(), '。']
              : w[0] < here.now ? ['這次特價之前到過 ', was(), '，比現在便宜。']
                : w[0] >= here.reg ? '紀錄裡之前沒有特價過。' : null;
    const past = [
      line ? h('p', null, line) : null,
      h('p', { class: 'muted' }, `這裡從 ${sinceText()} 開始記錄${siteOn('low') ? '；新史低、平史低是跟這次特價之前的最低價比' : ''}。更早的歷史低價可以看：`),
      h('p', { class: 'links' }, extLink(`https://steamdb.info/app/${g.id}/`, 'more-link', 'SteamDB ↗'), extLink(`https://isthereanydeal.com/steam/app/${g.id}/`, 'more-link', 'IsThereAnyDeal ↗')),
    ];
    const draw = (rows) => h('ol', { class: 'rows' }, rows.map((x, i) =>
      h('li', { class: 'row' + (x === rows.find((r) => r.now > 0) ? ' best' : '') + (x.c.cc === m.home ? ' here' : '') },
        h('span', { class: 'rank', text: String(i + 1) }),
        h('span', { class: 'where' }, h('span', { class: 'cc', text: x.c.tag || x.c.cc }), x.c.name),
        bigPrice(x.twd, x.c.cur === 'TWD'),
        h('span', { class: 'detail' },
          x.sale ? [h('span', null, money(x.now, x.c.cur), ' ', h('s', null, money(x.reg, x.c.cur))), h('span', { class: 'pct', text: `−${x.pct}%` }), x.end ? h('span', null, `至 ${md(x.end * 1000)}`) : null] : h('span', null, money(x.reg, x.c.cur), '（原價）')))));
    const [pickBtn, pickPanel, list] = PICK.view(g.rows, draw);
    return [
      h('section', { class: 'lowbox' }, past),
      h('section', { class: 'gsec' },
        h('div', { class: 'pickhead' }, h('h3', null, '各地區的 Steam 價格（僅供參考）'), pickBtn),
        pickPanel,
        h('p', { class: 'warnbox' }, 'Steam 不能跨區購買：條款禁止用 VPN 等方式假裝在別的國家，換地區要用當地的付款方式，而且三個月只能換一次。'),
        list),
      h('div', { class: 'gfoot' },
        h('p', null, `共 ${g.rows.length} 個地區有販售。台幣金額依 ${m.ratesDate || ''} 匯率換算，未含海外手續費。`),
        m.countries.some((c) => c.stale) ? h('p', null, `${m.countries.filter((c) => c.stale).map((c) => c.name).join('、')}這次沒更新到，顯示的是上一次的價格。`) : null),
    ];
  }

  // ── 語言：介面、語音、字幕 ──
  function langPanel(g) {
    const L = g.info && g.info.L;
    if (!L) return noInfo(g, '語言');
    const all = X.LANGS.map((name, i) => ({ i, name, ui: X.hasBit(L[0], i), voice: X.hasBit(L[1], i), sub: X.hasBit(L[2], i) })).filter((x) => x.ui || x.voice || x.sub);
    const first = [7, 6, 0, 10]; // 繁中、簡中、英文、日文排前面
    all.sort((a, b) => (first.indexOf(a.i) + 1 || 99) - (first.indexOf(b.i) + 1 || 99) || a.i - b.i);
    const tc = all.find((x) => x.i === 7);
    const sc = all.find((x) => x.i === 6);
    const parts = (x) => [x.ui && '介面', x.voice && '語音', x.sub && '字幕'].filter(Boolean).join('、');
    const verdict = tc ? h('div', { class: 'verdict yes' }, h('b', null, '有繁體中文'), h('span', null, parts(tc) + (!tc.voice && sc && sc.voice ? '。另外有標在簡體中文的中文語音' : '')))
      : sc ? h('div', { class: 'verdict' }, h('b', null, '只有簡體中文'), h('span', null, parts(sc)))
        : h('div', { class: 'verdict no' }, h('b', null, '沒有中文'), h('span', null, '玩家有時會自製中文化，可以到「評論」分頁的巴哈姆特連結找找看。'));
    const mark = (on, what) => h('td', null, on ? [svg(CHECK), h('span', { class: 'sr', text: '有' + what })] : h('span', { class: 'sr', text: '沒有' + what }));
    return [verdict,
      h('table', { class: 'langtab' },
        h('thead', null, h('tr', null, ['語言', '介面', '語音', '字幕'].map((t) => h('th', { scope: 'col', text: t })))),
        h('tbody', null, all.map((x) => h('tr', { class: x.i === 7 || x.i === 6 ? 'zh' : null }, h('th', { scope: 'row', text: x.name }), mark(x.ui, '介面'), mark(x.voice, '語音'), mark(x.sub, '字幕'))))),
      h('div', { class: 'gfoot' }, L[3] ? h('p', null, `另外還支援 ${L[3]} 種較少見的語言。`) : null, h('p', null, '依遊戲廠商在 Steam 商店頁填寫的內容。')),
    ];
  }

  // ── 評論：Steam 好評率、玩家標籤、外部評價 ──
  function rateBlock(label, q, n) {
    const x = X.rating(q, n);
    const bar = h('span', { class: 'bar ' + x.kind, 'aria-hidden': 'true' }, h('i'));
    bar.firstChild.style.width = `${n ? q : 0}%`;
    return h('div', { class: 'rblock' }, h('span', { class: 'rlabel', text: label }), h('b', { class: 'rate ' + x.kind, text: x.text }), bar, h('span', { class: 'rnum', text: n ? `${q}% 好評・${int(n)} 則` : '—' }));
  }
  let tagStore; // undefined＝還沒判斷；null＝沒有設定資料庫，不顯示這一區
  // 同一個瀏覽器裡已經是任天堂版 SSShop 的管理員：直接沿用那個身分，不用再登記一次（管理員名單是兩個網站共用的）
  function borrowAdmin() {
    if (store.get('tagAdmin', false)) return;
    try {
      const esb = (k) => JSON.parse(localStorage.getItem('esb.' + k));
      const user = esb('tagUser');
      if (esb('tagAdmin') !== true || !user || !user.uid || !user.refresh || store.get('notAdmin', '') === user.uid) return;
      store.set('tagUser', user);
      store.set('tagAdmin', true);
    } catch {
      /* 讀不到就照一般的方式登記 */
    }
  }
  function playerTags() {
    if (tagStore === undefined) {
      borrowAdmin();
      const T = window.SSTags;
      const cfg = window.SSSHOP_CONFIG || {};
      tagStore = !T ? null : S.meta.sample ? T.demo() : cfg.apiKey && cfg.projectId ? T.firebase({ ...cfg, store }) : null;
    }
    return tagStore;
  }
  const TAG_ERR = {
    bad: () => `標籤要有字，而且最多 ${window.SSTags.MAX_CHARS} 個字。`,
    full: () => `這款遊戲你已經留了 ${window.SSTags.MAX_MINE} 個標籤，先按掉一個再加。`,
    quota: () => '今天的免費用量用完了，明天再試。',
    net: () => '連不上，請檢查網路後再試一次。',
  };
  const tagErr = (e) => (TAG_ERR[e && e.kind] || (() => '標籤沒有存成功，請稍後再試一次。'))();
  function tagSection(g) {
    const T = playerTags();
    if (!T || !siteOn('tags')) return null;
    const { MAX_CHARS, MAX_MINE } = window.SSTags;
    const codes = [tagCode(g.id)];
    const chips = h('ul', { class: 'ptags' });
    const say = h('p', { class: 'ptag-say', role: 'status' });
    let busy = false;
    const act = async (job, done) => {
      if (busy) return false;
      busy = true;
      say.textContent = '';
      box.classList.add('busy');
      try {
        draw(await job());
        if (done) say.textContent = done;
        return true;
      } catch (e) {
        say.textContent = tagErr(e);
        return false;
      } finally {
        busy = false;
        box.classList.remove('busy');
      }
    };
    const draw = (all) => {
      const list = all.filter((x) => !blocked(x.t));
      chips.replaceChildren(...(list.length ? list.slice(0, 60).map((x) => h('li', null,
        h('button', { type: 'button', class: 'ptag', 'aria-pressed': String(x.mine), title: x.mine ? '你留的，再按一次收回' : '我也覺得，加一票', 'aria-label': `${x.t}，${x.n} 人${x.mine ? '，包含你，按一下收回' : '，按一下加一票'}`,
          onclick: () => act(() => (x.mine ? T.remove(codes, x.t) : T.add(codes, x.t))) }, x.t, h('b', { text: String(x.n) })),
        T.isAdmin() ? h('button', { type: 'button', class: 'ptag-del', 'aria-label': `刪除所有人留的「${x.t}」`, title: '管理者：刪除所有人留的這個標籤', onclick: () => act(() => T.purge(codes, x.t), `已刪除「${x.t}」`) }, svg(CLOSE)) : null))
        : [h('li', { class: 'muted', text: '還沒有人留下標籤，來當第一個。' })]));
    };
    const input = h('input', { type: 'text', id: 'ptagInput', maxlength: String(MAX_CHARS), placeholder: '例如：適合新手', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': `自訂標籤，最多 ${MAX_CHARS} 個字` });
    const form = h('form', { class: 'ptag-form', hidden: true, onsubmit: async (ev) => {
      ev.preventDefault();
      if (blocked(input.value)) {
        say.textContent = '這個標籤不能用，換個說法試試。';
        return input.focus();
      }
      if (await act(() => T.add(codes, input.value), '已留下標籤')) {
        input.value = '';
        open(false);
      } else input.focus();
    } }, input, h('button', { type: 'submit', class: 'ptag-ok' }, '留下'), h('button', { type: 'button', class: 'ptag-no', onclick: () => { say.textContent = ''; open(false); } }, '取消'));
    const addBtn = h('button', { type: 'button', class: 'ptag-add', 'aria-expanded': 'false', onclick: () => open(true) }, '＋ 新增標籤');
    const open = (on) => {
      form.hidden = !on;
      addBtn.hidden = on;
      addBtn.setAttribute('aria-expanded', String(on));
      (on ? input : addBtn).focus();
    };
    const box = h('section', { class: 'gsec ptag-box' }, h('h3', null, '玩家標籤'), chips, addBtn, form, say,
      h('p', { class: 'ptag-hint', text: T.demo ? '這是預覽，標籤是範例，不會存下來。正式版的標籤所有人都看得到。' : `所有人都看得到，不會顯示是誰留的，請不要寫姓名、電話。最多 ${MAX_CHARS} 個字、一款遊戲最多留 ${MAX_MINE} 個；點別人的標籤可以加一票，點自己的可以收回。` }));
    chips.replaceChildren(h('li', { class: 'muted', text: '正在讀取標籤…' }));
    T.list(codes).then(draw).catch((e) => {
      chips.replaceChildren(h('li', { class: 'muted', text: e && e.kind === 'quota' ? TAG_ERR.quota() : '讀不到標籤，請檢查網路後再試一次。' }));
    });
    return box;
  }
  function reviewPanel(g) {
    const { n, e, q, r, l } = g.entry;
    const enc = encodeURIComponent;
    const latin = e || n;
    const link = (href, name, desc, term) => extLink(href, 'rev', h('b', null, name, h('i', { 'aria-hidden': 'true' }, '↗')), h('span', null, desc), term ? h('small', null, `搜尋：${term}`) : null);
    return [
      h('section', { class: 'gsec' }, h('h3', null, 'Steam 玩家評論'),
        h('div', { class: 'rbox' }, rateBlock('全部語言', q, r), rateBlock('繁體中文', l ? l[1] : 0, l ? l[0] : 0)),
        extLink(`https://steamcommunity.com/app/${g.id}/reviews/?browsefilter=toprated&filterLanguage=tchinese`, 'btn-link', '到 Steam 看繁體中文評論 ↗')),
      tagSection(g),
      h('section', { class: 'gsec' }, h('h3', null, '外部評價'),
        h('div', { class: 'revs' },
          link(`https://www.google.com/search?q=${enc(n + ' site:gamer.com.tw')}`, '巴哈姆特', '中文玩家的討論、心得與攻略（用 Google 找巴哈姆特站內的文章）', n),
          link(`https://www.metacritic.com/search/${enc(latin)}/?category=13`, 'Metacritic', '媒體評分與玩家評分（英文）', latin),
          link(`https://www.youtube.com/results?search_query=${enc(n + ' 評價')}`, 'YouTube', '實機畫面與評測影片', n + ' 評價'))),
      h('div', { class: 'gfoot' }, h('p', null, '外部網站的內容與本工具無關。')),
    ];
  }

  // ── 資訊 ──
  const DECK_TEXT = ['還沒測試', '不支援', '可玩（部分操作可能不便）', '已驗證，可以順暢遊玩'];
  const MACHINE_TEXT = ['', '不支援', '可玩', '已驗證'];
  function infoPanel(g) {
    const d = g.info;
    if (!d) return noInfo(g, '詳細');
    const f = g.entry.f;
    const cats = new Set(d.c || []);
    const pick = (list) => list.filter((x) => cats.has(x)).map((x) => X.CATS[x]);
    const row = (k, v) => (v && v.length !== 0 ? h('div', { class: 'kv' }, h('dt', null, k), h('dd', null, v)) : null);
    const tags = h('span', { class: 'gtags' });
    if (d.t) getTags().then((names) => tags.replaceChildren(...d.t.filter((x) => names[x]).map((x) => h('span', { class: 'tag', text: names[x] }))));
    const feats = pick(X.FEAT_CATS);
    return [
      d.s ? h('section', { class: 'gdesc' }, h('p', { text: d.s }), extLink(steamUrl(g.id), 'more-link', '到 Steam 看完整介紹 ↗')) : null,
      h('dl', { class: 'kvs' },
        row('上市日期', g.entry.d ? ymd(g.entry.d) + (d.o && Math.abs(d.o - g.entry.d) > 1 ? `（最早 ${ymd(d.o)}）` : '') + (f & F.EARLY ? '，目前是搶先體驗版' : '') : ''),
        row('開發商', (d.v || []).join('、')),
        row('發行商', (d.p || []).join('、')),
        row('Steam 標籤', d.t ? tags : ''),
        row('遊玩人數', pick(X.PLAY_CATS).join('、')),
        row('手把', pick(X.PAD_CATS).join('、')),
        row('平台', ['Windows', f & F.MAC ? 'macOS' : '', f & F.LINUX ? 'Linux' : ''].filter(Boolean).join('、')),
        row('Steam Deck', DECK_TEXT[deckOf(f)]),
        row('Steam 主機', MACHINE_TEXT[d.k || 0]),
        row('功能', feats.length ? h('ul', { class: 'feats' }, feats.map((x) => h('li', { text: x }))) : ''),
        row('臺灣分級', d.g && d.g[0] === 13 ? [X.CSRR[d.g[1]] || d.g[1], d.g.length > 2 ? `：${d.g.slice(2).join('、')}` : ''].join('') : ''),
        row('內容提醒', (d.z || []).map((x) => X.WARN[x]).filter(Boolean).join('、'))),
      h('div', { class: 'gfoot' }, h('p', null, '資料來源：Steam 商店。電腦配備需求請到 Steam 商店頁看。')),
    ];
  }

  // ── 畫面：預告片與截圖 ──
  function shotsPanel(g) {
    const d = g.info;
    if (!d) return noInfo(g, '畫面');
    if (isAdult(g.entry.f, markOf(g.id))) return note('這款遊戲的畫面要到 Steam 看', '它標示為成人內容，在 Steam 要先確認年齡才看得到，所以這裡不顯示畫面。', steamUrl(g.id), '到 Steam 商店看 ↗');
    const shots = d.x || [];
    const videos = d.y || [];
    if (!shots.length && !videos.length) return note('這裡沒有可以顯示的畫面', d.m ? `Steam 把這款遊戲的 ${d.m} 張截圖都標為內容較成熟，請到商店頁看。` : '廠商沒有在商店頁放截圖或預告片。', steamUrl(g.id), '到 Steam 商店看 ↗');
    const pic = (s, i) => {
      const urls = X.shotUrls(g.id, s, false);
      const img = h('img', { alt: `遊戲畫面 ${i + 1}`, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
      const btn = h('button', { type: 'button', class: 'shot', 'aria-label': `放大第 ${i + 1} 張畫面`, onclick: () => openViewer('p', i) }, img);
      let k = 0;
      img.addEventListener('load', () => img.classList.add('ok'));
      img.addEventListener('error', () => (++k < urls.length ? (img.src = urls[k]) : btn.remove()));
      img.src = urls[0];
      return btn;
    };
    return [
      videos.length
        ? h('section', { class: 'gsec' }, h('h3', null, '預告片'),
          h('div', { class: 'videos' }, videos.map((v, i) => {
            const t = X.trailer(g.id, v);
            return h('button', { type: 'button', class: 'video', 'aria-label': `播放預告片 ${i + 1}`, onclick: () => openViewer('v', i) }, t.poster ? h('img', { src: t.poster, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null, svg(PLAYICON, 'play'));
          })))
        : null,
      shots.length ? h('section', { class: 'gsec' }, h('h3', null, `遊戲畫面（${shots.length} 張）`), h('div', { class: 'shots' }, shots.map(pic))) : null,
      h('div', { class: 'gfoot' }, shots.length ? h('p', null, '點圖片可以放大') : null, d.m ? h('p', null, `另外有 ${d.m} 張 Steam 標為內容較成熟的截圖，這裡沒有放。`) : null),
    ];
  }

  // 放大檢視：截圖可以左右滑，預告片直接播放。用返回手勢或按叉叉回到遊戲頁
  let viewerStep = null; // 放大檢視開著時：換上一張（-1）或下一張（1），給方向鍵用
  function openViewer(kind, i) {
    if (!game) return;
    setHash(`#g/${game.id}/${kind}${i}`, 2);
    showViewer(kind, i);
  }
  function closeViewer() {
    if ($('#viewer').hidden) return;
    hideViewer();
    if (game) setHash('#g/' + game.id);
  }
  function hideViewer() {
    const v = $('#viewer');
    if (v.hidden) return;
    v.hidden = true;
    v.replaceChildren();
    viewerStep = null;
  }
  function showViewer(kind, i) {
    const g = game;
    const list = (g && g.info && !isAdult(g.entry.f, markOf(g.id)) && (kind === 'v' ? g.info.y : g.info.x)) || [];
    const v = $('#viewer');
    if (!list.length) return hideViewer(); // 資料還沒讀到（例如直接開這個網址）就先不顯示
    const n = list.length;
    let cur = Math.min(Math.max(0, i), n - 1);
    const stage = h('div', { class: 'vstage', onclick: (ev) => { if (ev.target === stage) closeViewer(); } });
    const count = h('p', { class: 'vcount', 'aria-live': 'polite' });
    const video = (k) => {
      const t = X.trailer(g.id, list[k]);
      const el = h('video', { controls: true, autoplay: true, playsinline: true, poster: t.poster || null });
      const clip = () => { // 這個瀏覽器不支援完整預告片的格式，改播短片段
        el.src = t.clip;
        el.loop = true;
        count.replaceChildren('這個瀏覽器只能播短片段，', extLink(steamUrl(g.id), 'more-link', '到 Steam 看完整預告片 ↗'));
      };
      if (el.canPlayType('application/vnd.apple.mpegurl')) {
        el.addEventListener('error', clip, { once: true });
        el.src = t.hls;
      } else clip();
      return el;
    };
    const show = (k) => {
      cur = (k + n) % n;
      count.textContent = `${cur + 1} / ${n}`;
      if (kind === 'v') stage.replaceChildren(video(cur));
      else {
        const urls = X.shotUrls(g.id, list[cur], true);
        const img = h('img', { alt: `遊戲畫面 ${cur + 1}`, referrerpolicy: 'no-referrer', src: urls[0] });
        img.addEventListener('error', () => { img.src = urls[1]; }, { once: true });
        stage.replaceChildren(img);
      }
      setHash(`#g/${g.id}/${kind}${cur}`);
    };
    const nav = (cls, label, step) => (n > 1 ? h('button', { type: 'button', class: 'vnav ' + cls, 'aria-label': label, onclick: () => show(cur + step) }, svg(BACK)) : '');
    const close = quickBtn({ class: 'vclose', 'aria-label': '關閉' }, closeViewer, svg(CLOSE));
    let x0 = null;
    stage.addEventListener('touchstart', (ev) => { x0 = ev.touches.length === 1 ? ev.touches[0].clientX : null; }, { passive: true });
    stage.addEventListener('touchend', (ev) => {
      if (x0 === null || kind === 'v') return;
      const dx = ev.changedTouches[0].clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 45) show(cur + (dx < 0 ? 1 : -1));
    }, { passive: true });
    v.replaceChildren(stage, nav('prev', '上一個', -1), nav('next', '下一個', 1), close, count);
    v.hidden = false;
    show(cur);
    close.focus();
    viewerStep = (d) => show(cur + d);
  }

  // ───────── 搜尋比價 ─────────
  const loadSearch = (k) => once(S.search, k, async () => {
    const d = await getJson(`search/${k}.json`);
    d.k = d.id.map((_, i) => normQ(`${d.n[i]} ${d.e[i] || ''} ${d.a[i] || ''}`));
    return (S.search[k] = d);
  });
  // 收藏與搜尋結果共用的一列
  function resultRow({ id, n, e, r, q, f, img, now, reg, pct, end, low = 0 }) { // low＝史低標籤，收藏頁才有（搜尋的資料沒有這一項）
    const on = pct > 0 && live(end);
    const mark = markOf(id);
    return h('div', { class: 'card' },
      h('button', { type: 'button', class: 'card-main' + (img === undefined ? ' plain' : ''), onclick: () => openGame(id, { n }) },
        img === undefined ? null : thumb(id, isAdult(f, mark) ? null : img, n),
        h('span', { class: 'info' }, h('span', { class: 'title', text: n }), e ? h('span', { class: 'sub', text: e }) : null, reviewLine(q, r)),
        h('span', { class: 'price' }, now < 0 ? h('span', { class: 'local', text: '臺灣沒有販售' }) : [bigPrice(on ? now : reg, true), on ? h('span', { class: 'local' }, h('s', null, `NT$${nt(reg)}`)) : null]),
        h('span', { class: 'foot' }, on ? h('span', { class: 'tag pct', text: `−${pct}%` }) : null, on ? lowTag(low) : null, zhTag(f), partyTag(f), markTags(mark), deckTag(f), on ? h('span', { class: 'when' + (endText(end).soon ? ' soon' : ''), text: endText(end).text }) : now < 0 || f & F.FREE ? null : h('span', { class: 'when', text: '目前沒有特價' }))),
      starBtn(id, 'star'));
  }
  async function renderSearch() {
    const view = $('#view');
    const m = S.meta;
    const out = h('div', { class: 'rowlist' });
    const count = h('p', { class: 'count', 'aria-live': 'polite' });
    const input = h('input', { type: 'search', id: 'searchAll', placeholder: '輸入遊戲名稱（中文、英文、日文都可以）', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': '搜尋所有遊戲', value: S.sq,
      oninput: (ev) => { S.sq = ev.target.value; run(); } });
    view.replaceChildren(h('div', { class: 'filters' }, h('div', { class: 'field' }, input)), count, out);
    // 評論少的遊戲另外放一個大檔，要用到才下載
    const moreBtn = () => (!m.search.b || (S.search.b && S.search.b.k) ? null : h('div', { class: 'more-box' },
      h('button', { type: 'button', class: 'more', onclick: async (ev) => {
        ev.currentTarget.disabled = true;
        ev.currentTarget.textContent = '下載中…';
        try {
          await loadSearch('b');
        } catch {
          toast('讀不到清單，請檢查網路後再試一次。');
        }
        if (S.tab === 'search') run();
      } }, `連評論少於 ${m.hotReviews} 則的 ${int(m.search.b)} 款也一起找`)));
    function run() {
      const q = normQ(S.sq);
      const packs = ['a', 'b'].map((k) => S.search[k]).filter((d) => d && d.k);
      if (!packs.length) return;
      const total = packs.reduce((a, d) => a + d.id.length, 0);
      if (q.length < 2) {
        count.textContent = `可以搜尋 ${int(total)} 款遊戲，沒在特價的也查得到。`;
        out.replaceChildren(h('p', { class: 'state' }, '輸入兩個字以上開始搜尋，點遊戲就能看各地區的價格。'));
        return;
      }
      const hits = [];
      for (const d of packs) {
        for (let i = 0; i < d.id.length && hits.length < 80; i++) {
          if (!d.k[i].includes(q) || nopeIds.has(d.id[i]) || S.banIds.has(d.id[i])) continue;
          const m = markOf(d.id[i]);
          if (banned(d.f[i], m) || (S.hideAdult && isAdult(d.f[i], m))) continue;
          hits.push({ id: d.id[i], n: d.n[i], e: d.e[i] || '', r: d.r[i], q: d.q[i], f: d.f[i], now: d.s[i], reg: d.o[i] || d.s[i], pct: d.c[i], end: d.t[i], exact: d.k[i].startsWith(q) });
        }
      }
      hits.sort((a, b) => b.exact - a.exact); // 開頭就符合的排前面，其餘維持熱門程度
      count.textContent = hits.length >= 80 ? '符合的遊戲很多，先顯示 80 款，可以再多打幾個字。' : `找到 ${hits.length} 款`;
      out.replaceChildren(...(hits.length ? hits.map(resultRow) : [h('p', { class: 'state' }, h('b', null, '找不到符合的遊戲'), '換個寫法試試，例如改用英文原名。')]), moreBtn() || '');
    }
    if (!(S.search.a && S.search.a.k)) {
      count.textContent = '正在讀取遊戲清單…';
      try {
        await loadSearch('a');
      } catch {
        count.textContent = '';
        out.replaceChildren(h('p', { class: 'state' }, h('b', null, '讀不到遊戲清單'), '請檢查網路後再試一次。'));
        return;
      }
    }
    if (S.tab === 'search') run();
  }

  // ───────── 收藏 ─────────
  function nopeSection() {
    const list = S.nopes.filter((x) => !S.banIds.has(x.id) && !banned(x.x ? F.ADULT : 0, markOf(x.id)));
    if (!list.length) return '';
    return h('section', { class: 'nopes' },
      h('h2', null, `不喜歡的遊戲（${list.length} 款，已不再顯示）`),
      h('ul', null, list.reverse().map((x) =>
        h('li', null, h('span', { text: x.t || `編號 ${x.id}` }), h('button', { type: 'button', class: 'toggle', onclick: () => { removeNope(x.id); renderFav(); } }, '恢復顯示')))));
  }
  async function renderFav() {
    const view = $('#view');
    const ids = [...S.favs].filter((id) => !nopeIds.has(id));
    const empty = () => view.replaceChildren(PUSH ? PUSH.box() : '', h('p', { class: 'state' }, h('b', null, '還沒有收藏的遊戲'), '在清單或遊戲頁面按星號就會收進這裡，之後打開就能看到它們有沒有特價。'), nopeSection());
    if (!ids.length) return empty();
    view.replaceChildren(h('p', { class: 'state', text: '正在整理收藏的遊戲…' }));
    const all = await Promise.all(ids.map(async (id) => ({ id, e: await getEntry(id).catch(() => undefined) })));
    if (S.tab !== 'fav') return;
    const list = all.filter((x) => !S.banIds.has(x.id) && (!x.e || !banned(x.e.f, markOf(x.id))));
    if (!list.length) return empty();
    for (const x of list) x.home = x.e ? homeRow(x.e) : null;
    const pct = (x) => (x.home && x.home.pct) || 0;
    list.sort((a, b) => pct(b) - pct(a) || (b.e ? b.e.r : -1) - (a.e ? a.e.r : -1));
    const n = list.filter((x) => pct(x)).length;
    view.replaceChildren(
      h('p', { class: 'count', text: `收藏 ${list.length} 款，${n ? `其中 ${n} 款臺灣區正在特價` : '目前都沒有特價'}` }),
      PUSH ? PUSH.box() : '',
      h('div', { class: 'rowlist' }, list.map(({ id, e, home }) => {
        if (!e) return h('div', { class: 'card' }, h('div', { class: 'result' }, h('span', { class: 'title', text: `編號 ${id} 目前沒有資料` }), h('span', { class: 'meta', text: '可能已下架，或暫時讀不到。按右邊星號可以移除。' })), starBtn(id, 'star'));
        return resultRow({ id, n: e.n, e: e.e || '', r: e.r, q: e.q, f: e.f, img: e.i, now: home ? home.now : e.f & F.FREE ? 0 : -1, reg: home ? home.reg : 0, pct: home ? home.pct : 0, low: home && e.w ? e.w[2] : 0, end: home ? home.end : 0 });
      })),
      nopeSection());
  }

  // ───────── 說明 ─────────
  function tagAbout() {
    return h('section', null, h('h2', null, '玩家標籤'),
      h('ul', null,
        h('li', null, '在遊戲頁面的「評論」分頁可以自己打字留標籤，所有打開這個網頁的人都看得到，但不會顯示是誰留的。'),
        h('li', null, '不用註冊。第一次留標籤時會自動產生一個匿名代碼存在這台裝置裡，用來讓你收回自己的標籤；清除瀏覽器資料後就收不回了。'),
        h('li', null, '請不要留下姓名、電話等個人資料。不當的標籤會由管理員刪除。')));
  }

  // ───────── 管理員設定 ─────────
  // 只有資料庫的管理員名單裡有這台裝置代碼的人看得到內容，也只有他們改得動（由資料庫的安全規則把關，不是靠畫面藏起來）。
  // 還沒登記的裝置：網址後面加 #admin，或連點左上角的標題五下，會看到這台裝置的代碼。
  const canAdmin = () => {
    const T = playerTags();
    return !!(T && T.getSite && T.isAdmin());
  };
  // 「說明」和「管理員設定」兩個分頁只給管理員看
  const showAdminTabs = () => {
    for (const id of ['#aboutTab', '#adminTab']) $(id).hidden = !canAdmin();
  };
  async function renderAdmin() {
    const view = $('#view');
    const T = playerTags();
    if (!T || !T.getSite) return view.replaceChildren(h('p', { class: 'state' }, h('b', null, '這裡沒有管理功能'), '預覽版不會連到資料庫。'));
    view.replaceChildren(h('p', { class: 'state', text: '正在確認這台裝置…' }));
    let me;
    try {
      me = await T.checkAdmin();
      if (me.admin) await loadSite();
      else store.set('notAdmin', me.uid);
    } catch (e) {
      if (S.tab !== 'admin') return;
      return view.replaceChildren(h('p', { class: 'state' }, h('b', null, '現在沒辦法確認'), tagErr(e)), h('p', { class: 'center' }, h('button', { type: 'button', class: 'toggle', onclick: renderAdmin }, '再試一次')));
    }
    showAdminTabs();
    if (S.tab !== 'admin') return;
    if (!me.admin) {
      return view.replaceChildren(h('div', { class: 'prose' }, h('section', null, h('h2', null, '管理員設定'),
        h('p', null, '這台裝置還不是管理員。請網站主人在已經是管理員的裝置上，打開「管理員設定」最下面的「管理員裝置」，貼上這串代碼：'),
        h('p', { class: 'dev-code' }, h('code', { text: me.uid }), h('button', { type: 'button', class: 'toggle', onclick: async (ev) => {
          const b = ev.currentTarget;
          try {
            await navigator.clipboard.writeText(me.uid);
            b.textContent = '已複製';
          } catch {
            b.textContent = '請長按代碼複製';
          }
        } }, '複製代碼')),
        h('p', { class: 'muted' }, '這個代碼只用來認這台裝置的這個瀏覽器，不是密碼。清除瀏覽資料後會換一個。'),
        h('p', null, h('button', { type: 'button', class: 'toggle', onclick: renderAdmin }, '加好了，重新確認')))));
    }
    drawAdmin(view, T);
  }
  const saveErr = (e) => (e && e.kind === 'denied' ? '這台裝置沒有管理員權限，沒有改到。' : e && (e.kind === 'quota' || e.kind === 'net') ? `沒有改到。${tagErr(e)}` : '沒有存成功，請稍後再試一次。');
  const switchRow = (id, name, desc, on, onclick) =>
    h('li', null, h('button', { type: 'button', class: 'set', role: 'switch', 'data-set': id, 'aria-checked': String(on), onclick },
      h('span', { class: 'set-text' }, h('b', { text: name }), [].concat(desc).filter(Boolean).map((t) => h('span', { text: t }))), h('i', { class: 'sw', 'aria-hidden': 'true' })));
  // 一個可收合的設定區塊，自己有一行儲存結果；save(要改的內容, 成功時的話) 成功會回傳 true
  function adminGroup(T, title, open, build) {
    const say = h('p', { class: 'set-say', role: 'status' });
    let busy = false;
    const run = async (job, done) => {
      if (busy) return false;
      busy = true;
      say.textContent = '儲存中…';
      try {
        await job();
        say.textContent = done;
        return true;
      } catch (e) {
        say.textContent = saveErr(e);
        return false;
      } finally {
        busy = false;
      }
    };
    const save = (patch, done) => run(async () => {
      await T.setSite(patch);
      useSite({ ...S.site, ...patch }, S.marks);
      showNotice();
    }, done);
    const body = h('div', { class: 'set-body' });
    build(body, { save, run, say });
    return h('details', { class: 'set-group', open }, h('summary', null, title), body, say);
  }
  function drawAdmin(view, T) {
    const LATER = '其他人下次打開網站就會生效。';
    const switches = adminGroup(T, '標籤開關', true, (body, { save }) => {
      body.append(h('ul', { class: 'sets' }, SITE_TAGS.map(([id, name, desc, more]) => switchRow(id, name, [desc, more], siteOn(id), async (ev) => {
        const btn = ev.currentTarget;
        const off = siteOn(id) ? [...S.site.off, id] : S.site.off.filter((x) => x !== id);
        btn.setAttribute('aria-checked', String(!off.includes(id)));
        if (await save({ off }, `已儲存：「${name}」${off.includes(id) ? '已關掉' : '已打開'}。${LATER}`)) refreshDots();
        else btn.setAttribute('aria-checked', String(siteOn(id)));
      }))));
    });

    const notice = adminGroup(T, '網站公告', false, (body, { save, say }) => {
      const text = h('input', { type: 'text', id: 'noticeText', maxlength: '80', placeholder: '例如：冬季特賣到 1/5', autocomplete: 'off', value: S.site.notice.text });
      const until = h('input', { type: 'date', id: 'noticeUntil', value: S.site.notice.until });
      body.append(h('p', { class: 'muted', text: '顯示在網站最上面，最多 80 個字。看過的人可以按叉叉關掉。' }),
        h('label', { class: 'fld' }, h('span', null, '公告內容'), text), h('label', { class: 'fld' }, h('span', null, '顯示到哪一天（可以不填）'), until),
        h('p', { class: 'btns' },
          h('button', { type: 'button', class: 'ptag-ok', onclick: () => {
            const t = text.value.trim();
            if (!t) return (say.textContent = '先打公告的內容。');
            store.set('noticeSeen', '');
            save({ notice: { text: t, until: until.value } }, `公告已放上去${until.value ? `，顯示到 ${until.value.slice(5).split('-').map(Number).join('/')}` : ''}。${LATER}`);
          } }, '放上公告'),
          h('button', { type: 'button', class: 'toggle', onclick: async () => {
            if (await save({ notice: { text: '', until: '' } }, '公告已拿掉。')) text.value = until.value = '';
          } }, '拿掉公告')));
    });

    // 可以一個一個加、一個一個刪的清單（擋字、分類標籤共用）
    const listEditor = (body, { id, hint, placeholder, max, items, add, remove }) => {
      const ul = h('ul', { class: 'words' });
      const input = h('input', { type: 'text', id, maxlength: String(max), placeholder, autocomplete: 'off', enterkeyhint: 'done', 'aria-label': placeholder });
      const draw = () => ul.replaceChildren(...(items().length ? items().map((x) => h('li', null, h('span', { text: x.label }), h('button', { type: 'button', class: 'ptag-del', 'aria-label': `刪除「${x.label}」`, onclick: async () => { if (await remove(x)) draw(); } }, svg(CLOSE))))
        : [h('li', { class: 'muted', text: '還沒有。' })]));
      draw();
      body.append(h('p', { class: 'muted', text: hint }), ul,
        h('form', { class: 'ptag-form', onsubmit: async (ev) => { ev.preventDefault(); if (await add(input.value.trim())) { input.value = ''; draw(); } input.focus(); } }, input, h('button', { type: 'submit', class: 'ptag-ok' }, '新增')));
    };
    const cats = adminGroup(T, '分類標籤', false, (body, { save, say }) => listEditor(body, {
      id: 'catName', placeholder: '例如：雙人同樂', max: 8,
      hint: '自己新增標籤（最多 12 種、每個 8 個字），再到遊戲頁的「管理這款遊戲」套上去。套到遊戲上之後，「特價」頁就會多一個篩選按鈕。',
      items: () => S.site.cats.map((c) => ({ ...c, label: c.name })),
      add: (name) => {
        if (!name) return (say.textContent = '先打標籤的名稱。', false);
        if (S.site.cats.some((c) => c.name === name)) return (say.textContent = '已經有這個標籤了。', false);
        if (S.site.cats.length >= 12) return (say.textContent = '最多 12 種，先刪掉一個再加。', false);
        return save({ cats: [...S.site.cats, { id: 'c' + Date.now().toString(36), name }] }, `已新增「${name}」。到遊戲頁就能套用。`);
      },
      remove: (x) => save({ cats: S.site.cats.filter((c) => c.id !== x.id) }, `已刪除「${x.name}」，原本套用的遊戲也不再顯示它。`),
    }));
    const words = adminGroup(T, '玩家標籤擋字清單', false, (body, { save, say }) => listEditor(body, {
      id: 'blockWord', placeholder: '不想看到的字', max: 12,
      hint: '玩家標籤只要含有這些字，就不會顯示，也留不上去。不分大小寫。清單本身懂程式的人查得到，請不要放個人資料。',
      items: () => S.site.block.map((w) => ({ w, label: w })),
      add: (w) => {
        if (!normQ(w)) return (say.textContent = '先打要擋的字。', false);
        if (S.site.block.includes(w)) return (say.textContent = '已經在清單裡了。', false);
        if (S.site.block.length >= 100) return (say.textContent = '最多 100 個，先刪掉一些再加。', false);
        return save({ block: [...S.site.block, w] }, `已加入「${w}」。${LATER}`);
      },
      remove: (x) => save({ block: S.site.block.filter((y) => y !== x.w) }, `已拿掉「${x.w}」。`),
    }));

    const first = adminGroup(T, '「全部特價」的預設地區和排序', false, (body, { save }) => {
      const cc = h('select', { class: 'select', id: 'startCc' }, S.meta.countries.map((c) => h('option', { value: c.cc, selected: c.cc === (S.site.start.cc || S.meta.home) }, c.name)));
      const sort = h('select', { class: 'select', id: 'startSort' }, SORTS.map(([v, label]) => h('option', { value: v, selected: v === (S.site.start.sort || 'hot') }, label)));
      const keep = () => save({ start: { cc: cc.value, sort: sort.value } }, `已儲存：第一次來的人打開「全部特價」，會先看到${country(cc.value).name}，依「${SORTS.find(([v]) => v === sort.value)[1]}」排序。`);
      cc.addEventListener('change', keep);
      sort.addEventListener('change', keep);
      body.append(h('p', { class: 'muted', text: '只影響還沒有自己選過地區或排序的人；選過的人照他自己的。打開網站先看到的是「關注排行」，不受這裡影響。' }),
        h('label', { class: 'fld' }, h('span', null, '先看哪個地區'), cc), h('label', { class: 'fld' }, h('span', null, '怎麼排序'), sort));
    });

    const marks = adminGroup(T, '標記過的遊戲', false, (body, { run }) => {
      const draw = () => {
        const list = Object.entries(S.marks).map(([code, m]) => ({ code, id: codeToId(code), m })).filter((x) => x.id && x.m && typeof x.m === 'object')
          .sort((a, b) => (b.m.h ? 1 : 0) - (a.m.h ? 1 : 0) || String(a.m.n).localeCompare(String(b.m.n), 'zh-Hant'));
        body.replaceChildren(h('p', { class: 'muted', text: '按名稱會打開那款遊戲，按叉叉會把它的標記全部拿掉。要標新的遊戲，打開遊戲頁就會看到「管理這款遊戲」。' }),
          h('ul', { class: 'tag-recent' }, list.length ? list.map(({ code, id, m }) => {
            const name = m.n || `編號 ${id}`;
            const c = strs(m.c, 12);
            const what = [m.h ? '已隱藏' : '', m.a === 1 ? '成人向' : m.a === 0 ? '不是成人向' : '', typeof m.r === 'string' ? '推薦' : '', ...S.site.cats.filter((x) => c.includes(x.id)).map((x) => x.name)].filter(Boolean).join('、');
            return h('li', null, h('button', { type: 'button', class: 'mark-open', onclick: () => openGame(id, { n: m.n || '' }) }, h('b', { text: name }), h('span', { text: what })),
              h('button', { type: 'button', class: 'ptag-del', 'aria-label': `拿掉「${name}」的標記`, onclick: async () => {
                if (await run(async () => { await T.setGames({ [code]: null }); const next = { ...S.marks }; delete next[code]; useSite(S.site, next); }, `已拿掉「${name}」的標記。`)) draw();
              } }, svg(CLOSE)));
          }) : h('li', { class: 'muted', text: '還沒有。' })));
      };
      draw();
    });

    // 廠商黑名單：按名稱展開看有哪些遊戲，按叉叉拿掉；打名稱找廠商，按「加入」
    const makers = adminGroup(T, '廠商黑名單', false, (body, { run, say }) => {
      const ul = h('ul', { class: 'tag-recent makers' });
      const hits = h('ul', { class: 'tag-recent maker-hits' });
      const input = h('input', { type: 'search', id: 'makerName', placeholder: '例如：17Studio', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search' });
      let names = null; // [名稱, 代號, 幾款]，由多到少
      const set = async (code, on, done) => {
        const ok = await run(async () => {
          await T.setGames({ ['mk_' + code]: on ? { v: 1 } : null });
          const next = { ...S.marks };
          if (on) next['mk_' + code] = { v: 1 };
          else delete next['mk_' + code];
          useSite(S.site, next);
          await loadBans();
        }, done);
        if (!ok) return;
        refreshDots();
        draw();
        find();
      };
      const draw = async () => {
        const codes = banCodes();
        if (!codes.length) return ul.replaceChildren(h('li', { class: 'muted', text: '還沒有。' }));
        const got = await Promise.all(codes.map((c) => loadMaker(c).catch(() => undefined)));
        ul.replaceChildren(...codes.map((c, i) => {
          const x = got[i];
          const name = x ? x.m : `代號 ${c}`;
          const games = h('ul', { hidden: true });
          const open = h('button', { type: 'button', class: 'mark-open', 'aria-expanded': 'false', onclick: () => {
            if (!x) return;
            if (!games.firstChild) games.append(...x.k.map((id, j) => [id, x.n[j]]).sort((a, b) => a[1].localeCompare(b[1], 'zh-Hant', { numeric: true })).map(([id, t]) => h('li', null, h('button', { type: 'button', text: t, onclick: () => openGame(id, { n: t }) }))));
            games.hidden = !games.hidden;
            open.setAttribute('aria-expanded', String(!games.hidden));
          } }, h('b', { text: name }), h('span', { text: x ? `${int(x.k.length)} 款，按這裡看有哪些` : x === null ? '目前沒有它的遊戲' : '現在讀不到它的遊戲' }));
          return h('li', null, open, h('button', { type: 'button', class: 'ptag-del', 'aria-label': `拿掉「${name}」`, onclick: () => set(c, false, `已拿掉「${name}」，它的遊戲會恢復顯示。`) }, svg(CLOSE)), games);
        }));
      };
      const find = async () => {
        const q = normQ(input.value);
        if (!q) return hits.replaceChildren();
        if (!names) {
          hits.replaceChildren(h('li', { class: 'muted', text: '正在讀取廠商名單…' }));
          try {
            names = (await getJson('makers.json')).map((x) => [...x, normQ(x[0])]);
          } catch {
            return hits.replaceChildren(h('li', { class: 'muted', text: '讀不到廠商名單，請檢查網路後再試一次。' }));
          }
          return find();
        }
        const on = banCodes();
        const found = names.filter((x) => x[3].includes(q)).sort((a, b) => (b[3] === q) - (a[3] === q)).slice(0, 8);
        hits.replaceChildren(...(found.length ? found.map(([name, code, n]) => h('li', null, h('b', { text: name }), h('span', { text: `${int(n)} 款` }),
          on.includes(code) ? h('span', { class: 'muted', text: '已在名單上' })
            : h('button', { type: 'button', class: 'toggle', 'aria-label': `把「${name}」加入黑名單`, onclick: () => (on.length >= 100 ? (say.textContent = '最多 100 家，先拿掉一些再加。') : set(code, true, `已加入「${name}」，它的 ${int(n)} 款遊戲都不再顯示。${LATER}`)) }, '加入')))
          : [h('li', { class: 'muted', text: '找不到這家廠商。名稱要跟遊戲頁「資訊」分頁寫的一樣。' })]));
      };
      input.addEventListener('input', find);
      body.append(h('p', { class: 'muted', text: '名單上的廠商，所有遊戲都不顯示：清單、搜尋、收藏、通知都沒有，之後出的新遊戲也會自動隱藏。' }), ul,
        h('label', { class: 'fld' }, h('span', null, '找廠商'), input), hits,
        h('p', { class: 'muted', text: '這份名單只有管理員看得到。網站的資料是公開的，懂程式的人仍可能推算出來。' }));
      if (S.meta.mk) draw();
      else body.replaceChildren(h('p', { class: 'muted', text: '廠商資料還沒準備好，等下一次資料更新就能用。' }));
    });

    const recent = adminGroup(T, '最近留下的玩家標籤', false, (body, { run }) => {
      body.replaceChildren(h('p', { class: 'muted', text: '正在讀取…' }));
      (async () => {
        try {
          const docs = (await T.recent('est')).map((d) => ({ ...d, id: codeToId(d.g) })).filter((d) => d.id);
          const names = await Promise.all(docs.map((d) => getEntry(d.id).catch(() => null)));
          body.replaceChildren(...(docs.length ? [h('p', { class: 'muted', text: '按右邊的叉叉，會把這款遊戲上所有人留的這個標籤刪掉。' }),
            h('ul', { class: 'tag-recent' }, docs.flatMap((d, i) => d.t.map((t) => {
              const li = h('li', null, h('b', { text: t }), h('span', { text: (blocked(t) ? '（已被擋字清單擋下）' : '') + (names[i] ? names[i].n : `編號 ${d.id}`) }),
                h('button', { type: 'button', class: 'ptag-del', 'aria-label': `刪除「${t}」`, onclick: async () => { if (await run(() => T.purge([d.g], t), `已刪除「${t}」。`)) li.remove(); } }, svg(CLOSE)));
              return li;
            })))] : [h('p', { class: 'muted', text: '還沒有人留下標籤。' })]));
        } catch (e) {
          body.replaceChildren(h('p', { class: 'muted', text: tagErr(e) }));
        }
      })();
    });

    // 管理員名單兩個網站共用。新裝置打開這一頁會看到一串代碼，貼到這裡就能加進來
    const devices = adminGroup(T, '管理員裝置', false, (body, { run, say }) => {
      let list = [];
      const ul = h('ul', { class: 'tag-recent devs' }, h('li', { class: 'muted', text: '正在讀取…' }));
      const code = h('input', { type: 'text', id: 'devCode', placeholder: '貼上代碼', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
      const name = h('input', { type: 'text', id: 'devName', maxlength: '20', placeholder: '例如：我的 iPad', autocomplete: 'off', enterkeyhint: 'done' });
      const label = (d) => d.note || '沒有取名的裝置';
      const load = async () => {
        list = (await T.admins()).sort((a, b) => b.me - a.me || String(a.at).localeCompare(String(b.at)));
        ul.replaceChildren(...list.map((d) => h('li', null, h('b', { text: label(d) }), h('span', { text: d.me ? '就是這一台' : `代碼 ${d.uid.slice(0, 6)}…` }),
          d.me ? null : h('button', { type: 'button', class: 'dev-del', 'aria-label': `移除「${label(d)}」`, onclick: async (ev) => {
            const b = ev.currentTarget;
            if (b.textContent !== '確定移除') return void (b.textContent = '確定移除'); // 再按一次才真的移除
            if (await run(() => T.removeAdmin(d.uid), `已移除「${label(d)}」，它不再是管理員。`)) load().catch(() => {});
          } }, '移除'))));
      };
      body.append(h('p', { class: 'muted', text: '這份名單 SSShop 和 SSShop PC 共用，名單上的裝置在兩個網站都能當管理員。' }), ul,
        h('p', { class: 'set-cap' }, '加一台新的'),
        h('p', { class: 'muted', text: '在新裝置上打開 SSShop PC，連點左上角的標題五下，按「複製代碼」，再貼到這裡。從主畫面圖示開的和用瀏覽器開的算不同裝置，要各加一次。' }),
        h('form', { class: 'dev-form', onsubmit: async (ev) => {
          ev.preventDefault();
          const uid = (code.value.match(/[A-Za-z0-9]{20,40}/) || [])[0];
          const note = name.value.trim();
          if (!uid) return void (say.textContent = '代碼不對。請在新裝置上按「複製代碼」，再貼到這裡。');
          if (list.some((d) => d.uid === uid)) return void (say.textContent = '這台裝置已經在名單裡了。');
          if (!note) return void (say.textContent = '替這台裝置取個名字，之後才認得出是哪一台。');
          if (await run(() => T.addAdmin(uid, note), `已加入「${note}」。回到那台裝置按「重新確認」就能使用。`)) {
            code.value = name.value = '';
            load().catch(() => {});
          }
        } }, h('label', { class: 'fld' }, h('span', null, '代碼'), code), h('label', { class: 'fld' }, h('span', null, '名稱'), name), h('button', { type: 'submit', class: 'ptag-ok' }, '加入管理員')));
      load().catch((e) => ul.replaceChildren(h('li', { class: 'muted', text: e && (e.kind === 'net' || e.kind === 'quota') ? tagErr(e) : '現在讀不到名單，請稍後再試一次。' })));
    });
    view.replaceChildren(h('div', { class: 'prose admin' }, h('section', null, h('h2', null, '管理員設定'), h('p', { class: 'muted' }, '這裡改的是所有人看到的內容，按了就會儲存。只影響 SSShop PC，不會動到任天堂版的 SSShop。')),
      switches, notice, marks, makers, cats, first, words, recent, devices));
  }

  // ── 遊戲頁的「管理這款遊戲」：只有管理員看得到 ──
  // 把這款遊戲的標記改成新的內容，全部清空就整筆拿掉
  async function saveMark(T, entry, change) {
    const code = tagCode(entry.id);
    const m = { ...markOf(entry.id) };
    m.c = S.site.cats.map((c) => c.id).filter((id) => m.c.includes(id)); // 已經刪掉的分類順便清掉
    change(m);
    const rec = { n: entry.n.slice(0, 80) };
    if (m.a === 0 || m.a === 1) rec.a = m.a;
    if (m.h) rec.h = 1;
    if (typeof m.r === 'string') rec.r = m.r;
    if (m.c.length) rec.c = m.c;
    const full = Object.keys(rec).length > 1;
    if (!full && !S.marks[code]) return;
    await T.setGames({ [code]: full ? rec : null });
    const next = { ...S.marks };
    if (full) next[code] = rec;
    else delete next[code];
    useSite(S.site, next);
  }
  let gameSay = ''; // 儲存後整頁重畫，結果的那行字留到重畫之後顯示
  function gameAdmin(entry, redo, open) {
    const T = playerTags();
    const m = markOf(entry.id);
    const bySteam = !!(entry.f & F.ADULT);
    const say = h('p', { class: 'set-say', role: 'status', text: open ? gameSay : '' });
    let busy = false;
    const save = async (change, done) => {
      if (busy) return;
      busy = true;
      say.textContent = '儲存中…';
      try {
        await saveMark(T, entry, change);
        gameSay = done;
        redo();
      } catch (e) {
        say.textContent = saveErr(e);
      } finally {
        busy = false;
      }
    };
    const adult = isAdult(entry.f, m);
    const rec = m.r !== undefined;
    const note = h('input', { type: 'text', id: 'recNote', 'data-set': 'note', maxlength: '40', placeholder: '一句短評（可以不寫）', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': '推薦的短評，最多 40 個字', value: m.r || '' });
    return h('details', { class: 'gadmin', open: !!open || store.get('gadminOpen', false), ontoggle: (ev) => store.set('gadminOpen', ev.currentTarget.open) }, h('summary', null, '管理這款遊戲', h('small', null, '只有你看得到')),
      h('ul', { class: 'sets' },
        switchRow('adult', '成人向', m.a === undefined ? (bySteam ? 'Steam 標示為成人內容。誤判的話可以關掉。' : 'Steam 沒有標示為成人內容。漏掉的話可以打開。') : '這是你手動標的。', adult, () =>
          save((x) => { x.a = !adult === bySteam ? undefined : adult ? 0 : 1; }, adult ? '已改成「不是成人向」。' : '已標成「成人向」。')),
        switchRow('hide', '對所有人隱藏', '清單、搜尋、收藏都不出現，直接開網址也看不到。', !!m.h, () => save((x) => { x.h = m.h ? undefined : 1; }, m.h ? '已恢復顯示。' : '已對所有人隱藏。')),
        switchRow('rec', '站長推薦', '遊戲會標「推薦」。「特價」頁可以只看推薦的；免費遊戲會排在「免費」頁最前面。', rec, () => save((x) => { x.r = rec ? undefined : note.value.trim(); }, rec ? '已取消推薦。' : '已標成推薦。'))),
      rec ? h('form', { class: 'ptag-form', onsubmit: (ev) => { ev.preventDefault(); save((x) => { x.r = note.value.trim(); }, note.value.trim() ? '短評已儲存。' : '短評已拿掉。'); } }, note, h('button', { type: 'submit', class: 'ptag-ok' }, '儲存短評')) : null,
      h('p', { class: 'set-cap' }, '分類標籤'),
      S.site.cats.length
        ? h('div', { class: 'cat-pick' }, S.site.cats.map((c) => {
          const on = m.c.includes(c.id);
          return h('button', { type: 'button', class: 'toggle', 'data-set': 'cat-' + c.id, 'aria-pressed': String(on), onclick: () => save((x) => { x.c = on ? x.c.filter((id) => id !== c.id) : [...x.c, c.id]; }, on ? `已拿掉「${c.name}」。` : `已套上「${c.name}」。`) }, c.name);
        }))
        : h('p', { class: 'muted', text: '還沒有分類標籤。到「管理員設定」的「分類標籤」新增，就能在這裡套用。' }),
      say);
  }

  function renderAbout() {
    const m = S.meta;
    $('#view').replaceChildren(h('div', { class: 'prose' },
      h('section', null, h('h2', null, '這是什麼'),
        h('p', null, '查看 Steam 的特價，並對照各地區的價格。' + UNOFFICIAL + '任天堂遊戲請看 ', extLink('https://jadequarry.github.io/eshop-sale/', 'more-link', 'SSShop ↗'), '。')),
      h('section', null, h('h2', null, '怎麼用'),
        h('ul', null,
          !m.rank ? null : h('li', null, '「關注排行」：打開網站就會先看到，列出人氣前 50 名，分今日、本週、本月，並標出名次升降。名次依 Steam 臺灣區的熱銷順序計算，每天更新；也可以改看全部遊戲（包含沒特價的）。本來就免費的遊戲不列進排行，要看請到「免費」頁。'),
          h('li', null, `${m.rank ? '「全部特價」：在「特價」頁最上面切換，' : '「特價」：'}預設只列熱門的（評論 ${m.hotReviews} 則以上，或正在熱銷），切到「全部」會連冷門的一起列。可依熱銷、折扣、價格、評價、截止時間排序。`),
          m.free ? h('li', null, `「免費」：先列出「一直免費」的熱門遊戲。「推薦」是玩的人多、好評又有 ${m.free.good}% 以上的，也可以改看最多人玩、評價最好、最新上市。`) : null,
          m.free ? h('li', null, '「免費」最上面可以換成「限時免費」：平常要錢、現在 0 元的遊戲，開發者說快要改成付費的，還有「免費週末」和限時送的追加內容。有新的遊戲時，底下的「免費」會出現紅點，看過就消失。') : null,
          h('li', null, '點任何一款遊戲：「價格」是臺灣現價、最低紀錄與各地區對照；「語言」分介面、語音、字幕；「評論」是 Steam 好評率' + (siteOn('tags') ? '、玩家標籤' : '') + '與外部評價；「資訊」是廠商、標籤、Steam Deck 等；「畫面」是預告片與截圖。'),
          h('li', null, '遊戲頁的價格清單上方有「選擇國家」，可以只列出你想看的國家。選好的只存在這台裝置。'),
          h('li', null, '「搜尋比價」：沒在特價的遊戲也查得到。'),
          h('li', null, '星號：收藏想買的遊戲，之後在「收藏」看有沒有特價。只存在這台裝置的瀏覽器裡' + (PUSH ? '，開啟通知的話例外' : '') + '。'),
          h('li', null, '圓圈加斜線：不喜歡這款遊戲，之後在特價、搜尋、收藏都不再出現；到「收藏」頁最下面可以恢復。同樣只存在這台裝置。'),
          siteOn('adult') ? h('li', null, '「隱藏成人向」：預設開啟，依 Steam 官方的成人內容標示與站長的標記判斷。') : null,
          h('li', null, '想像 app 一樣開啟：iPhone、iPad 用 Safari 開這個網頁，按「分享」再選「加入主畫面」。'))),
      !PUSH ? null : h('section', null, h('h2', null, '特價通知'),
        h('ul', null,
          h('li', null, '在「收藏」頁最上面按「開啟通知」。收藏的遊戲在臺灣區開始特價時，會跳出遊戲名稱、折扣、價格和截止時間，點了就打開那款遊戲。有新的限時免費遊戲也會通知，追加內容不會。'),
          h('li', null, 'iPhone、iPad 要先把這個網頁加入主畫面，再從那個圖示打開來按。每台裝置要各自開啟。'),
          h('li', null, '網站更新完就會檢查，晚上 10 點到早上 8 點半不發，等早上再通知。每款遊戲每一波特價只通知一次，同時超過三款就合成一則。是新史低、平史低的，通知標題會寫出來。'),
          h('li', null, '開啟後，這台裝置的收藏清單和通知位址會加密存到資料庫，只有發通知的程式解得開。按「關閉」就會刪掉。'))),
      h('section', null, h('h2', null, '標籤的意思'),
        h('ul', null,
          !siteOn('zh') ? null : h('li', null, h('span', { class: 'tag zh', text: '繁中' }), ' 有繁體中文。　', h('span', { class: 'tag zh maybe', text: '簡中' }), ' 只有簡體中文。'),
          !siteOn('party') ? null : h('li', null, partyTag(F.PARTY), ' Steam 玩家把它標為派對遊戲。'),
          !siteOn('deck') ? null : h('li', null, h('span', { class: 'tag', text: 'Deck' }), ' Steam Deck 已驗證或可玩。'),
          S.hasRec ? h('li', null, h('span', { class: 'tag rec', text: '推薦' }), ' 站長推薦的遊戲，有些會附一句短評。') : null,
          S.liveCats.length ? h('li', null, S.liveCats.flatMap((c) => [h('span', { class: 'tag cat', text: c.name }), ' ']), '這是站長自己分的類。') : null,
          !siteOn('low') ? null : h('li', null, lowTag(2), ' ', lowTag(1), ` 跟 ${sinceText()} 開始記錄以來、這次特價之前的最低價比：更便宜是新史低，一樣是平史低。之前沒有特價紀錄可以比的不會標，所以剛開始記錄的這段時間會比較少。更早的歷史低價請看遊戲頁面裡的 SteamDB 連結。`))),
      h('section', null, h('h2', null, '為什麼別的地區比較便宜卻不能買'),
        h('p', null, 'Steam 依你所在的國家定價。條款禁止用 VPN 等方式假裝在別的國家，違反可能被停用帳號；真的搬家才能換地區，要用當地發行的付款方式結帳，而且三個月只能換一次。所以各地區價格只當參考。')),
      playerTags() && !playerTags().demo && siteOn('tags') ? tagAbout() : null,
      h('section', null, h('h2', null, '資料狀態'),
        h('p', { class: 'muted' }, `更新時間 ${new Date(m.updated).toLocaleString('zh-TW', { hour12: false })}，一天更新三次。匯率日期 ${m.ratesDate || '—'}，收錄 ${int(m.games)} 款遊戲。`),
        h('table', { class: 'status' },
          h('thead', null, h('tr', null, ['地區', '熱門特價', '全部特價', '幣別'].map((t) => h('th', null, t)))),
          h('tbody', null, m.countries.map((c) => h('tr', null, h('td', null, `${c.name} ${c.tag || c.cc}`), h('td', { class: c.ok ? null : 'bad' }, c.ok ? int(c.n) : '還沒有資料'), h('td', null, c.ok ? int(c.all) : ''), h('td', null, c.stale ? `${c.cur}（上次的）` : c.cur))))),
        m.notes.length ? h('ul', { class: 'muted' }, m.notes.map((w) => h('li', null, w))) : null),
      h('section', null, h('h2', null, '要留意的地方'),
        h('ul', null,
          h('li', null, '台幣金額是用匯率換算的參考值，沒有算海外交易手續費。臺灣區是 Steam 的實際台幣定價，不用換算。'),
          h('li', null, '價格是遊戲本身單買的價格。有時買組合包更便宜，可以到 Steam 商店頁往下找。'),
          h('li', null, '只收錄遊戲本體，沒有軟體；追加內容只在限時免費時列出來。' + (m.free ? `免費遊戲只收最熱門的 ${m.free.n} 款。` : '')),
          m.free ? h('li', null, '免費遊戲的在線人數是更新當下查的，不是即時的。') : null,
          m.free ? h('li', null, '「快改成付費」是從開發者的公告和商店頁介紹自動找的，日期以他們說的為準，偶爾會漏掉或判斷錯。') : null,
          h('li', null, '價格一天更新三次，大約在凌晨 2 點、早上 10 點、傍晚 6 點過後，真正更新的時間寫在最上面。剛開始的特價，要等下一次更新才看得到。限時免費每半小時另外查一次，有變動就先更新。')))));
  }

  // ───────── 分頁切換與啟動 ─────────
  const RENDER = { sale: renderSale, free: renderFree, search: renderSearch, fav: renderFav, about: renderAbout, admin: renderAdmin };
  function go(tab, push) {
    const gift = tab === 'gift'; // 網址是 #gift（從通知點進來的）：直接看「限時免費」
    if (gift) tab = 'free';
    if (!RENDER[tab] || (tab === 'about' && !canAdmin())) tab = 'sale'; // 「說明」只給管理員看，其他人直接開網址也會回到特價
    S.tab = tab;
    document.querySelectorAll('.tabs button').forEach((b) => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    if (push && location.hash.slice(1) !== tab) setHash('#' + tab);
    window.scrollTo(0, 0);
    saleDom = freeDom = null;
    S.gift = gift; // 從底下按「免費」進來，都從「一直免費」開始
    RENDER[tab]();
  }
  function showUpdated() {
    const t = Date.parse(S.meta.updated);
    const hrs = (Date.now() - t) / 3600000;
    const ago = hrs < 1 ? '不到 1 小時前' : hrs < 48 ? `${Math.floor(hrs)} 小時前` : `${Math.floor(hrs / 24)} 天前`;
    $('#updated').replaceChildren(`${md(t)} ${clock(t)} 更新`, h('span', { class: 'ago', text: `（${ago}）` }));
    const el = $('#banner');
    if (S.meta.sample) el.textContent = '預覽版：畫面上是範例資料，價格不一定正確。';
    else if (hrs > 60) el.textContent = '資料已經超過兩天沒有更新，價格可能不是最新的。';
    else return;
    el.hidden = false;
  }
  // 網頁一直開著沒關（例如加到主畫面的）：切回來時更新「幾小時前」；超過十分鐘就看有沒有新一批資料，有的話整頁重新載入
  let dataAt = Date.now();
  async function checkFresh() {
    showUpdated();
    if (Date.now() - dataAt < 600000) return;
    dataAt = Date.now();
    const busy = () => S.tab === 'admin' || !$('#viewer').hidden || /^(INPUT|SELECT)$/.test((document.activeElement || {}).tagName); // 正在打字、看圖或改設定就先不打擾
    try {
      const m = await getJson('meta.json');
      if ((m.built || m.updated) !== (S.meta.built || S.meta.updated) && !busy()) location.reload();
    } catch {
      /* 沒網路就沿用手上的資料 */
    }
  }

  async function start() {
    document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab, true)));
    document.addEventListener('keydown', (ev) => {
      if (viewerStep && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && ev.target.tagName !== 'VIDEO') return viewerStep(ev.key === 'ArrowLeft' ? -1 : 1);
      if (ev.key !== 'Escape') return;
      if (!$('#viewer').hidden) closeViewer();
      else if (game) closeGame();
    });
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    try {
      S.meta = await getJson('meta.json');
    } catch {
      $('#updated').textContent = '';
      $('#view').replaceChildren(h('p', { class: 'state' }, h('b', null, '還沒有資料'), '第一次資料更新完成後就會出現。如果一直看到這個訊息，請到 GitHub 的 Actions 頁面看更新有沒有成功。'));
      return;
    }
    if (!country(S.cc) || !country(S.cc).ok) S.cc = S.meta.home;
    showUpdated();
    showAdminTabs();
    showNotice();
    PICK = SSPick.create({ store, h, countries: S.meta.countries });
    const T = playerTags();
    if (T && T.putPush && SSSHOP_CONFIG.push) PUSH = SSPush.create({ site: 'pc', name: 'SSShop PC', what: '收藏的遊戲開始特價，或有新的限時免費遊戲', keys: SSSHOP_CONFIG.push, store, db: T, h, favs: () => [...S.favs].filter((id) => !nopeIds.has(id)) });
    // 全站設定：第一次來的人先等一下設定（最多 2 秒，同時先讀排行）再顯示；來過的人先照上次的顯示，讀到新設定有變再重畫
    const fresh = store.get('site', null) === null;
    const site = loadSite();
    if (fresh) {
      (boardOn() ? loadRank() : loadSale(S.cc, 0)).catch(() => {});
      await Promise.race([site, new Promise((r) => setTimeout(r, 2000))]);
      showNotice();
    }
    // 沒有自己選過地區或排序的人，「全部特價」先照管理員設定的
    const first = S.site.start;
    if (store.get('cc', null) === null && first.cc && country(first.cc) && country(first.cc).ok) S.cc = first.cc;
    if (store.get('sort', null) === null && SORTS.some(([v]) => v === first.sort)) S.sort = first.sort;
    let ready = false;
    site.then((changed) => { if (changed && ready) redrawAll(); });
    go(location.hash.slice(1) || 'sale', false);
    if (routeOf()) syncRoute(); // 直接開某一款遊戲的網址
    refreshDots();
    if (S.meta.free && S.meta.free.gifts + S.meta.free.weeks + (S.meta.free.soon || 0) > 0) loadFree().then(refreshGiftDot, () => {}); // 有限時免費才先讀，好亮紅點
    ready = true;
    if (PUSH) PUSH.start();
    // 網頁一直開著沒關（例如加到主畫面的）：切回來時，超過三分鐘就重讀一次設定
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      checkFresh();
      if (Date.now() - siteAt > 180000) loadSite().then((changed) => { if (changed) redrawAll(); });
    });
    // 連點左上角的標題五下：打開管理員設定（加到主畫面後沒有網址列可以打 #admin）
    let taps = [];
    $('.brand').addEventListener('click', () => {
      taps = [...taps.filter((t) => Date.now() - t < 3000), Date.now()];
      if (taps.length >= 5) {
        taps = [];
        go('admin', true);
      }
    });
  }
  start();
})();
