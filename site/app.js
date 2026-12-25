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
    zh: false, party: false, deck: false, low: false, q: '', sq: '', swide: false, hideAdult: store.get('hideAdult', true),
    favs: new Set(idList(store.get('fav', [])).filter(Number.isInteger)),
    nopes: idList(store.get('nope', [])).filter((x) => x && Number.isInteger(x.id)),
    meta: null, on: [], sale: {}, cmp: {}, info: {}, search: {}, tags: null, limit: 40,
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
  const normQ = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\-–—:：・·!！?？'’"“”()（）~～™®©]+/g, '');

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
    const low = new Set(s.l);
    const first = S.meta.on.slice(0, k).reduce((a, x) => a + x, 0);
    let j = 0;
    return (S.sale[cc][k] = s.x.map((d, i) => {
      j += d;
      return { id: b.id[j], n: b.n[j], e: b.e[j] || '', a: b.a[j] || '', r: b.r[j], q: b.q[j], f: b.f[j], d: b.d[j], i: b.i[j], s: s.s[i] / c.div, o: s.o[i] / c.div, c: s.c[i], t: s.E[s.t[i]], g: s.g ? s.g[i] : 0, low: low.has(i), ord: first + j };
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
  // 標為不喜歡：馬上從畫面拿掉，並給一個「復原」的機會
  function dislike(id, title) {
    const wasFav = S.favs.delete(id);
    if (wasFav) store.set('fav', [...S.favs]);
    if (!nopeIds.has(id)) S.nopes.push({ id, t: title });
    saveNope();
    const redraw = () => (S.tab === 'sale' && saleDom ? updateList(false) : RENDER[S.tab]());
    redraw();
    refreshFavDot();
    toast(`已隱藏「${title}」，之後不再顯示`, '復原', () => {
      removeNope(id);
      if (wasFav) toggleFav(id);
      redraw();
    });
  }
  const nopeBtn = (id, title, cls) =>
    h('button', { type: 'button', class: cls, title: '不喜歡，不再顯示這款遊戲', 'aria-label': `不喜歡「${title}」，不再顯示`, onclick: (ev) => { ev.stopPropagation(); if (cls.includes('icon-btn')) closeGame(); dislike(id, title); } }, svg(NOPE));

  function toggleFav(id) {
    if (S.favs.has(id)) S.favs.delete(id);
    else S.favs.add(id);
    store.set('fav', [...S.favs]);
    const on = S.favs.has(id);
    document.querySelectorAll(`[data-fav="${id}"]`).forEach((b) => {
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', on ? '取消收藏' : '加入收藏');
    });
    refreshFavDot();
  }
  const starBtn = (id, cls) =>
    h('button', { type: 'button', class: cls, 'data-fav': id, 'aria-pressed': String(S.favs.has(id)), 'aria-label': S.favs.has(id) ? '取消收藏' : '加入收藏', onclick: (ev) => { ev.stopPropagation(); toggleFav(id); } }, svg(STAR));
  // 台灣區現在的價格（收藏與紅點用）
  const homeRow = (entry) => priceRows(entry).find((x) => x.c.cc === S.meta.home);
  async function refreshFavDot() {
    const dot = $('#favDot');
    if (!S.favs.size) return void (dot.hidden = true);
    const list = await Promise.all([...S.favs].map((id) => getEntry(id).catch(() => null)));
    dot.hidden = !list.some((e) => e && (homeRow(e) || {}).sale);
  }

  // ───────── 標籤小方塊 ─────────
  const partyTag = () => h('span', { class: 'tag party', title: '玩家標為派對遊戲', text: '派對' });
  const zhTag = (f) => (f & F.TC ? h('span', { class: 'tag zh', title: '有繁體中文', text: '繁中' }) : f & F.SC ? h('span', { class: 'tag zh maybe', title: '有簡體中文，沒有繁體', text: '簡中' }) : null);
  const deckTag = (f) => (deckOf(f) >= 2 ? h('span', { class: 'tag', title: deckOf(f) === 3 ? 'Steam Deck 已驗證' : 'Steam Deck 可玩', text: 'Deck' }) : null);
  const lowTag = () => h('span', { class: 'tag low', title: '目前是開始追蹤以來的最低價', text: '史低' });
  function reviewLine(q, r) {
    const x = X.rating(q, r);
    return h('span', { class: 'rate ' + x.kind }, h('b', { text: x.text }), r >= 10 ? ` ${q}%・${many(r)}${r < 1e4 ? ' ' : ''}則` : '');
  }

  // ───────── 特價清單 ─────────
  const SORTS = [['hot', '最熱銷'], ['pct', '折扣最多'], ['price', '價格最低'], ['rate', '評價最好'], ['end', '即將結束'], ['new', '最新特價'], ['rel', '最新上市'], ['name', '依名稱']];
  let saleDom = null;
  let observer = null;

  function renderSale() {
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
    const toggle = (prop, label, title, keep) =>
      h('button', { type: 'button', class: 'toggle', title, 'aria-pressed': String(S[prop]), onclick: (ev) => { S[prop] = !S[prop]; if (keep) store.set(prop, S[prop]); ev.currentTarget.setAttribute('aria-pressed', String(S[prop])); updateList(true); } }, label);
    const input = h('input', { type: 'search', id: 'saleFilter', placeholder: '在特價裡找遊戲', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': '在特價裡找遊戲', value: S.q,
      oninput: (ev) => { S.q = ev.target.value; updateList(true); } });
    const filters = h('div', { class: 'filters' }, seg, sort,
      toggle('zh', '有中文', '只看有繁體或簡體中文的遊戲'), toggle('party', '派對', '只看玩家標為派對遊戲的'), toggle('deck', 'Steam Deck', '只看 Steam Deck 已驗證或可玩的遊戲'),
      m.histOk ? toggle('low', '史低', '只看目前是追蹤以來最低價的遊戲') : null,
      toggle('hideAdult', '隱藏成人向', '依 Steam 官方的成人內容標示判斷', true),
      h('div', { class: 'field' }, input));
    const bulk = m.bulk && live(m.bulk.end) && S.cc === m.home
      ? h('p', { class: 'bulk' }, h('b', null, '大特賣進行中'), `多數特價到 ${md(m.bulk.end * 1000)} ${clock(m.bulk.end * 1000)} 為止`) : null;
    const count = h('p', { class: 'count', 'aria-live': 'polite' });
    const list = h('ul', { class: 'list' });
    const sentinel = h('div', { class: 'sentinel' });
    saleDom = { regions, count, list };
    view.replaceChildren(regions, filters, ...(bulk ? [bulk] : []), count, list, sentinel);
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
  let viewRows = [];
  function updateList(reset) {
    if (!saleDom || S.tab !== 'sale') return;
    const cc = S.cc;
    const c = country(cc);
    if (reset) S.limit = 40;
    // 需要哪幾段：熱門＝第 0、1 段；全部再加第 2 段。先到的先顯示，其餘在背景讀，讀到了再重畫一次
    const need = S.wide ? [0, 1, 2] : [0, 1];
    const got = S.sale[cc] || [];
    const ready = need.filter((k) => Array.isArray(got[k]));
    const lack = need.filter((k) => !Array.isArray(got[k]));
    if (lack.length) {
      const again = () => S.cc === cc && S.tab === 'sale' && updateList(false);
      loadSale(cc, lack[0]).then(again).catch(() => {
        if (S.cc !== cc || S.tab !== 'sale') return;
        saleDom.count.textContent = '';
        if (!ready.length) saleDom.list.replaceChildren(h('li', { class: 'state' }, h('b', null, '讀不到這個地區的資料'), '請檢查網路後再試一次。'));
        else saleDom.count.textContent = '其餘的特價讀不到，請檢查網路後重新整理。';
      });
    }
    if (!ready.length) {
      saleDom.count.textContent = `正在讀取${c.name}的特價清單…`;
      saleDom.list.replaceChildren();
      return;
    }
    const q = normQ(S.q);
    const shown = ready.flatMap((k) => got[k]).filter((r) => live(r.t) && !nopeIds.has(r.id));
    const rows = shown.filter((r) => (!S.hideAdult || !(r.f & F.ADULT)) && (!S.zh || r.f & (F.TC | F.SC)) && (!S.party || r.f & F.PARTY) && (!S.deck || deckOf(r.f) >= 2) && (!S.low || r.low)
      && (!q || (r.k ||= normQ(r.n + ' ' + r.e + ' ' + r.a)).includes(q)));
    viewRows = rows.sort(ORDER[S.sort] || ORDER.hot);
    const what = S.wide ? '' : '熱門';
    saleDom.count.textContent = lack.length
      ? `正在讀取其餘的特價，先列出最熱銷的 ${int(rows.length)} 款…`
      : rows.length === shown.length ? `${c.name}${what}特價 ${int(rows.length)} 款` : `${c.name}${what}特價 ${int(shown.length)} 款，符合條件 ${int(rows.length)} 款`;
    if (!rows.length) {
      const more = !S.wide && c.all > c.n;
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

  function card(r, c) {
    const when = endText(r.t);
    const isTw = c.cur === 'TWD';
    return h('li', { class: 'card' },
      h('button', { type: 'button', class: 'card-main', onclick: () => openGame(r.id, r) },
        thumb(r.id, r.i, r.n),
        h('span', { class: 'info' }, h('span', { class: 'title', text: r.n }), reviewLine(r.q, r.r)),
        h('span', { class: 'price' }, bigPrice(toTwd(r.s, c), isTw), h('span', { class: 'local' }, isTw ? null : money(r.s, c.cur) + ' ', h('s', null, money(r.o, c.cur)))),
        h('span', { class: 'foot' },
          h('span', { class: 'tag pct', text: `−${r.c}%` }), r.low ? lowTag() : null, zhTag(r.f), r.f & F.PARTY ? partyTag() : null, deckTag(r.f),
          when.text ? h('span', { class: 'when' + (when.soon ? ' soon' : ''), text: when.text }) : null)),
      starBtn(r.id, 'star'), nopeBtn(r.id, r.n, 'nope'));
  }

  // ───────── 遊戲頁面（價格／語言／評論／資訊／畫面） ─────────
  // 點進一款遊戲後蓋在清單上面的一整頁。網址會變成 #g/編號，所以手機的「返回」會回到清單，也可以把網址存起來直接開。
  const GTABS = [['price', '價格'], ['lang', '語言'], ['review', '評論'], ['info', '資訊'], ['shots', '畫面']];
  let game = null; // 目前開著的遊戲
  let lastFocus = null;
  const steamUrl = (id) => `https://store.steampowered.com/app/${id}/?l=tchinese`;

  const routeOf = () => {
    const m = location.hash.match(/^#g\/(\d+)(?:\/([pv])(\d+))?$/);
    return m ? { id: Number(m[1]), kind: m[2] || '', at: Number(m[3] || 0) } : null;
  };
  const setHash = (hash, push) => {
    try {
      history[push ? 'pushState' : 'replaceState'](null, '', hash);
      return true;
    } catch {
      return false; // 有些環境不能改網址，功能照常
    }
  };
  // 網址變了（按返回、手動改網址）之後，讓畫面跟上
  function syncRoute() {
    const r = routeOf();
    if (r) {
      if (!game || game.id !== r.id) showGame(r.id, null, false);
      if (r.kind) showViewer(r.kind, r.at);
      else hideViewer();
      return;
    }
    hideViewer();
    if (game) hideGame();
    const t = location.hash.slice(1);
    if (RENDER[t] && t !== S.tab) go(t, false);
  }
  function openGame(id, row) {
    lastFocus = document.activeElement;
    showGame(id, row, setHash('#g/' + id, true));
  }
  function closeGame() {
    if (!game) return;
    if (game.pushed) return history.back(); // 回到清單（會觸發 syncRoute 收起這一頁）
    setHash('#' + S.tab, false);
    hideGame();
  }
  function hideGame() {
    game = null;
    $('#game').hidden = true;
    document.body.style.overflow = '';
    if (lastFocus && lastFocus.isConnected && lastFocus.focus) lastFocus.focus();
    lastFocus = null;
  }

  async function showGame(id, row, pushed) {
    const me = (game = { id, pushed, entry: null, info: undefined, tab: 'price' });
    const body = $('#gameBody');
    const backBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': '返回', onclick: closeGame }, svg(BACK));
    const name0 = (row && row.n) || '';
    const top = (t, full) => h('header', { class: 'gtop' }, backBtn, h('p', { class: 'gtop-title', text: t }), h('div', { class: 'gtop-actions' }, full ? [starBtn(id, 'icon-btn'), nopeBtn(id, t, 'icon-btn nope-btn')] : null));
    const wait = (msg) => body.replaceChildren(top(name0, false), h('section', { class: 'ghead' }, h('h2', { id: 'gameTitle', text: name0 || `編號 ${id}` })), msg);
    wait(h('p', { class: 'state', text: '正在讀取這款遊戲的資料…' }));
    $('#game').hidden = false;
    $('#game').scrollTop = 0;
    document.body.style.overflow = 'hidden';
    backBtn.focus();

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
    me.entry = entry;
    me.rows = priceRows(entry);
    const here = me.rows.find((x) => x.c.cc === S.meta.home);
    const isLow = S.meta.histOk && here && here.sale && entry.w && here.now <= entry.w[0];
    const chips = [
      here && here.sale ? h('span', { class: 'tag pct', text: `−${here.pct}%` }) : null, isLow ? lowTag() : null,
      zhTag(entry.f), entry.f & F.PARTY ? partyTag() : null, deckTag(entry.f),
      entry.f & F.EARLY ? h('span', { class: 'tag', title: '還在開發中的搶先體驗版', text: '搶先體驗' }) : null, entry.f & F.VR ? h('span', { class: 'tag', text: '僅限 VR' }) : null,
    ].filter(Boolean);
    const when = here ? endText(here.end) : null;
    const buy = here
      ? h('div', { class: 'gbuy' },
        h('div', null, h('span', { class: 'gbuy-label', text: '台灣區' }), bigPrice(here.twd, true), here.sale ? h('s', { text: `NT$${nt(here.reg)}` }) : null,
          h('span', { class: 'when' + (when.soon ? ' soon' : ''), text: here.sale ? when.text : '目前沒有特價' })),
        extLink(steamUrl(id), 'btn-buy', '到 Steam 看 ↗'))
      : h('div', { class: 'gbuy' }, h('div', null, h('span', { class: 'gbuy-label', text: '台灣區沒有販售' })), extLink(steamUrl(id), 'btn-buy', '到 Steam 看 ↗'));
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
    body.replaceChildren(top(entry.n, true),
      h('section', { class: 'ghead' }, banner(id, entry.f & F.ADULT ? null : entry.h, entry.n),
        h('div', { class: 'ghead-text' }, h('h2', { id: 'gameTitle', text: entry.n }), entry.e ? h('p', { class: 'alt', text: entry.e }) : null, reviewLine(entry.q, entry.r), chips.length ? h('p', { class: 'chips' }, chips) : null),
        buy),
      tabs, panel);
    backBtn.focus();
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

  // ── 價格：台灣的最低紀錄，以及各地區由便宜排到貴 ──
  function pricePanel(g) {
    const m = S.meta;
    const w = g.entry.w;
    const here = g.rows.find((x) => x.c.cc === m.home);
    const cheapest = g.rows.find((x) => x.now > 0);
    const past = [
      here && w ? h('p', null, '追蹤以來最低：', h('b', null, w[0] > 0 ? `NT$${nt(w[0])}` : '免費'), here.now <= w[0] ? '，就是現在這個價格' : `（${ymd(w[1])}）`) : null,
      h('p', { class: 'muted' }, `這裡從 ${m.since.replace(/-/g, '/')} 開始記錄，更早的歷史低價可以看：`),
      h('p', { class: 'links' }, extLink(`https://steamdb.info/app/${g.id}/`, 'more-link', 'SteamDB ↗'), extLink(`https://isthereanydeal.com/steam/app/${g.id}/`, 'more-link', 'IsThereAnyDeal ↗')),
    ];
    const list = h('ol', { class: 'rows' }, g.rows.map((x, i) =>
      h('li', { class: 'row' + (x === cheapest ? ' best' : '') + (x.c.cc === m.home ? ' here' : '') },
        h('span', { class: 'rank', text: String(i + 1) }),
        h('span', { class: 'where' }, h('span', { class: 'cc', text: x.c.tag || x.c.cc }), x.c.name),
        bigPrice(x.twd, x.c.cur === 'TWD'),
        h('span', { class: 'detail' },
          x.sale ? [h('span', null, money(x.now, x.c.cur), ' ', h('s', null, money(x.reg, x.c.cur))), h('span', { class: 'pct', text: `−${x.pct}%` }), x.end ? h('span', null, `至 ${md(x.end * 1000)}`) : null] : h('span', null, money(x.reg, x.c.cur), '（原價）')))));
    return [
      h('section', { class: 'lowbox' }, past),
      h('section', { class: 'gsec' },
        h('h3', null, '各地區的 Steam 價格（僅供參考）'),
        h('p', { class: 'warnbox' }, 'Steam 不能跨區購買：條款禁止用 VPN 等方式假裝在別的國家，換地區要用當地的付款方式，而且三個月只能換一次。'),
        list),
      h('div', { class: 'gfoot' },
        h('p', null, `列出 ${g.rows.length} 個地區。台幣金額依 ${m.ratesDate || ''} 匯率換算，未含海外手續費。`),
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
  function playerTags() {
    if (tagStore === undefined) {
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
  // 跟任天堂版共用同一個資料庫，所以代碼前面加「est」區隔（任天堂版的代碼不會有這種開頭）
  const tagCode = (id) => 'est' + id.toString(36);
  const codeToId = (code) => (/^est[0-9a-z]+$/.test(code) ? parseInt(code.slice(3), 36) : 0);
  function tagSection(g) {
    const T = playerTags();
    if (!T) return null;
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
    const draw = (list) => {
      chips.replaceChildren(...(list.length ? list.slice(0, 60).map((x) => h('li', null,
        h('button', { type: 'button', class: 'ptag', 'aria-pressed': String(x.mine), title: x.mine ? '你留的，再按一次收回' : '我也覺得，加一票', 'aria-label': `${x.t}，${x.n} 人${x.mine ? '，包含你，按一下收回' : '，按一下加一票'}`,
          onclick: () => act(() => (x.mine ? T.remove(codes, x.t) : T.add(codes, x.t))) }, x.t, h('b', { text: String(x.n) })),
        T.isAdmin() ? h('button', { type: 'button', class: 'ptag-del', 'aria-label': `刪除所有人留的「${x.t}」`, title: '管理者：刪除所有人留的這個標籤', onclick: () => act(() => T.purge(codes, x.t), `已刪除「${x.t}」`) }, svg(CLOSE)) : null))
        : [h('li', { class: 'muted', text: '還沒有人留下標籤，來當第一個。' })]));
    };
    const input = h('input', { type: 'text', id: 'ptagInput', maxlength: String(MAX_CHARS), placeholder: '例如：適合新手', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': `自訂標籤，最多 ${MAX_CHARS} 個字` });
    const form = h('form', { class: 'ptag-form', hidden: true, onsubmit: async (ev) => {
      ev.preventDefault();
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
      h('p', { class: 'ptag-hint', text: T.demo ? '這是預覽，標籤是範例，不會存下來。正式版的標籤所有人都看得到。' : `所有人都看得到，不會顯示是誰留的。最多 ${MAX_CHARS} 個字、一款遊戲最多留 ${MAX_MINE} 個；點別人的標籤可以加一票，點自己的可以收回。` }));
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
        row('台灣分級', d.g && d.g[0] === 13 ? [X.CSRR[d.g[1]] || d.g[1], d.g.length > 2 ? `：${d.g.slice(2).join('、')}` : ''].join('') : ''),
        row('內容提醒', (d.z || []).map((x) => X.WARN[x]).filter(Boolean).join('、'))),
      h('div', { class: 'gfoot' }, h('p', null, '資料來源：Steam 商店。電腦配備需求請到 Steam 商店頁看。')),
    ];
  }

  // ── 畫面：預告片與截圖 ──
  function shotsPanel(g) {
    const d = g.info;
    if (!d) return noInfo(g, '畫面');
    if (g.entry.f & F.ADULT) return note('這款遊戲的畫面要到 Steam 看', 'Steam 把它標示為成人內容，要先確認年齡才看得到，所以這裡不顯示畫面。', steamUrl(g.id), '到 Steam 商店看 ↗');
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

  // 放大檢視：截圖可以左右滑，預告片直接播放。按返回或關閉回到遊戲頁
  let viewerPushed = false;
  function openViewer(kind, i) {
    if (!game) return;
    viewerPushed = setHash(`#g/${game.id}/${kind}${i}`, true);
    showViewer(kind, i);
  }
  function closeViewer() {
    if ($('#viewer').hidden) return;
    if (viewerPushed) {
      viewerPushed = false;
      return history.back();
    }
    if (game) setHash('#g/' + game.id, false);
    hideViewer();
  }
  function hideViewer() {
    const v = $('#viewer');
    if (v.hidden) return;
    v.hidden = true;
    v.replaceChildren();
    viewerPushed = false;
  }
  function showViewer(kind, i) {
    const g = game;
    const list = (g && g.info && !(g.entry.f & F.ADULT) && (kind === 'v' ? g.info.y : g.info.x)) || [];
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
      setHash(`#g/${g.id}/${kind}${cur}`, false);
    };
    const nav = (cls, label, step) => (n > 1 ? h('button', { type: 'button', class: 'vnav ' + cls, 'aria-label': label, onclick: () => show(cur + step) }, svg(BACK)) : '');
    const close = h('button', { type: 'button', class: 'vclose', 'aria-label': '關閉', onclick: closeViewer }, svg(CLOSE));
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
    v.onkeydown = (ev) => {
      if (ev.target.tagName === 'VIDEO') return;
      if (ev.key === 'ArrowLeft') show(cur - 1);
      else if (ev.key === 'ArrowRight') show(cur + 1);
    };
  }

  // ───────── 搜尋比價 ─────────
  const loadSearch = (k) => once(S.search, k, async () => {
    const d = await getJson(`search/${k}.json`);
    d.k = d.id.map((_, i) => normQ(`${d.n[i]} ${d.e[i] || ''} ${d.a[i] || ''}`));
    return (S.search[k] = d);
  });
  // 收藏與搜尋結果共用的一列
  function resultRow({ id, n, e, r, q, f, img, now, reg, pct, end }) {
    const on = pct > 0 && live(end);
    return h('div', { class: 'card' },
      h('button', { type: 'button', class: 'card-main' + (img === undefined ? ' plain' : ''), onclick: () => openGame(id, { n }) },
        img === undefined ? null : thumb(id, img, n),
        h('span', { class: 'info' }, h('span', { class: 'title', text: n }), e ? h('span', { class: 'sub', text: e }) : null, reviewLine(q, r)),
        h('span', { class: 'price' }, now < 0 ? h('span', { class: 'local', text: '台灣沒有販售' }) : [bigPrice(on ? now : reg, true), on ? h('span', { class: 'local' }, h('s', null, `NT$${nt(reg)}`)) : null]),
        h('span', { class: 'foot' }, on ? h('span', { class: 'tag pct', text: `−${pct}%` }) : null, zhTag(f), f & F.PARTY ? partyTag() : null, deckTag(f), on ? h('span', { class: 'when' + (endText(end).soon ? ' soon' : ''), text: endText(end).text }) : now < 0 ? null : h('span', { class: 'when', text: '目前沒有特價' }))),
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
          if (!d.k[i].includes(q) || nopeIds.has(d.id[i]) || (S.hideAdult && d.f[i] & F.ADULT)) continue;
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
    if (!S.nopes.length) return '';
    return h('section', { class: 'nopes' },
      h('h2', null, `不喜歡的遊戲（${S.nopes.length} 款，已不再顯示）`),
      h('ul', null, S.nopes.slice().reverse().map((x) =>
        h('li', null, h('span', { text: x.t || `編號 ${x.id}` }), h('button', { type: 'button', class: 'toggle', onclick: () => { removeNope(x.id); renderFav(); } }, '恢復顯示')))));
  }
  async function renderFav() {
    const view = $('#view');
    const ids = [...S.favs].filter((id) => !nopeIds.has(id));
    if (!ids.length) {
      view.replaceChildren(h('p', { class: 'state' }, h('b', null, '還沒有收藏的遊戲'), '在清單或遊戲頁面按星號就會收進這裡，之後打開就能看到它們有沒有特價。'), nopeSection());
      return;
    }
    view.replaceChildren(h('p', { class: 'state', text: '正在整理收藏的遊戲…' }));
    const list = await Promise.all(ids.map(async (id) => ({ id, e: await getEntry(id).catch(() => undefined) })));
    if (S.tab !== 'fav') return;
    for (const x of list) x.home = x.e ? homeRow(x.e) : null;
    const pct = (x) => (x.home && x.home.pct) || 0;
    list.sort((a, b) => pct(b) - pct(a) || (b.e ? b.e.r : -1) - (a.e ? a.e.r : -1));
    const n = list.filter((x) => pct(x)).length;
    view.replaceChildren(
      h('p', { class: 'count', text: `收藏 ${list.length} 款，${n ? `其中 ${n} 款台灣區正在特價` : '目前都沒有特價'}` }),
      h('div', { class: 'rowlist' }, list.map(({ id, e, home }) => {
        if (!e) return h('div', { class: 'card' }, h('div', { class: 'result' }, h('span', { class: 'title', text: `編號 ${id} 目前沒有資料` }), h('span', { class: 'meta', text: '可能已下架，或暫時讀不到。按右邊星號可以移除。' })), starBtn(id, 'star'));
        return resultRow({ id, n: e.n, e: e.e || '', r: e.r, q: e.q, f: e.f, img: e.i, now: home ? home.now : -1, reg: home ? home.reg : 0, pct: home ? home.pct : 0, end: home ? home.end : 0 });
      })),
      nopeSection());
  }

  // ───────── 說明 ─────────
  function tagAbout(T) {
    const area = h('div', { class: 'tag-admin' });
    const showRecent = async () => {
      const docs = (await T.recent()).map((d) => ({ ...d, id: codeToId(d.g) })).filter((d) => d.id); // 只列 Steam 版的
      const names = await Promise.all(docs.map((d) => getEntry(d.id).catch(() => null)));
      area.replaceChildren(h('p', { class: 'muted', text: docs.length ? '你是管理者。下面是最近留下的標籤，按右邊的叉叉會把這款遊戲上所有人留的這個標籤刪掉。' : '你是管理者。最近沒有人留下標籤。' }),
        h('ul', { class: 'tag-recent' }, docs.flatMap((d, i) => d.t.map((t) => {
          const li = h('li', null, h('b', { text: t }), h('span', { text: names[i] ? names[i].n : `編號 ${d.id}` }),
            h('button', { type: 'button', class: 'ptag-del', 'aria-label': `刪除「${t}」`, onclick: () => T.purge([d.g], t).then(() => li.remove(), (err) => toast(tagErr(err))) }, svg(CLOSE)));
          return li;
        }))));
    };
    const check = async () => {
      area.replaceChildren(h('p', { class: 'muted', text: '確認中…' }));
      try {
        const { uid, admin } = await T.checkAdmin();
        if (admin) return await showRecent();
        area.replaceChildren(h('p', { class: 'muted' }, '這台裝置的代碼：', h('code', { text: uid }), '。這個代碼加進資料庫的 admins 之後，再按一次就會出現管理功能。'));
      } catch (e) {
        area.replaceChildren(h('p', { class: 'muted', text: tagErr(e) }));
      }
    };
    return h('section', null, h('h2', null, '玩家標籤'),
      h('ul', null,
        h('li', null, '在遊戲頁面的「評論」分頁可以自己打字留標籤，所有打開這個網頁的人都看得到，但不會顯示是誰留的。'),
        h('li', null, '不用註冊。第一次留標籤時會自動產生一個匿名代碼存在這台裝置裡，用來讓你收回自己的標籤；清除瀏覽器資料後就收不回了。'),
        h('li', null, '請不要留下姓名、電話等個人資料。不當的標籤會由管理者刪除。')),
      h('details', { class: 'admin-box' }, h('summary', null, '管理標籤（網站主人用）'), h('button', { type: 'button', class: 'toggle', onclick: check }, '確認管理者身分'), area));
  }
  function renderAbout() {
    const m = S.meta;
    $('#view').replaceChildren(h('div', { class: 'prose' },
      h('section', null, h('h2', null, '這是什麼'),
        h('p', null, '查看 Steam 的特價，並對照各地區的價格。這是個人使用的非官方工具，與 Valve 和 Steam 無關，價格一律以 Steam 商店實際顯示為準。任天堂遊戲請看 ', extLink('https://jadequarry.github.io/eshop-sale/', 'more-link', 'SSShop ↗'), '。')),
      h('section', null, h('h2', null, '怎麼用'),
        h('ul', null,
          h('li', null, `「特價」：預設只列熱門的（評論 ${m.hotReviews} 則以上，或正在熱銷），切到「全部」會連冷門的一起列。可依熱銷、折扣、價格、評價、截止時間排序。`),
          h('li', null, '點任何一款遊戲：「價格」是台灣現價、最低紀錄與各地區對照；「語言」分介面、語音、字幕；「評論」是 Steam 好評率、玩家標籤與外部評價；「資訊」是廠商、標籤、Steam Deck 等；「畫面」是預告片與截圖。'),
          h('li', null, '「搜尋比價」：沒在特價的遊戲也查得到。'),
          h('li', null, '星號：收藏想買的遊戲，之後在「收藏」看有沒有特價。只存在這台裝置的瀏覽器裡。'),
          h('li', null, '圓圈加斜線：不喜歡這款遊戲，之後在特價、搜尋、收藏都不再出現；到「收藏」頁最下面可以恢復。同樣只存在這台裝置。'),
          h('li', null, '「隱藏成人向」：預設開啟，依 Steam 官方的成人內容標示判斷。'),
          h('li', null, '想像 app 一樣開啟：iPhone、iPad 用 Safari 開這個網頁，按「分享」再選「加入主畫面」。'))),
      h('section', null, h('h2', null, '標籤的意思'),
        h('ul', null,
          h('li', null, h('span', { class: 'tag zh', text: '繁中' }), ' 有繁體中文。　', h('span', { class: 'tag zh maybe', text: '簡中' }), ' 只有簡體中文。'),
          h('li', null, partyTag(), ' Steam 玩家把它標為派對遊戲。'),
          h('li', null, h('span', { class: 'tag', text: 'Deck' }), ' Steam Deck 已驗證或可玩。'),
          h('li', null, lowTag(), ` 目前是 ${m.since.replace(/-/g, '/')} 開始追蹤以來的最低價${m.histOk ? '' : `，追蹤滿 ${m.histMinDays} 天後才會出現`}。更早的歷史低價請看遊戲頁面裡的 SteamDB 連結。`))),
      h('section', null, h('h2', null, '為什麼別的地區比較便宜卻不能買'),
        h('p', null, 'Steam 依你所在的國家定價。條款禁止用 VPN 等方式假裝在別的國家，違反可能被停用帳號；真的搬家才能換地區，要用當地發行的付款方式結帳，而且三個月只能換一次。所以各地區價格只當參考。')),
      playerTags() && !playerTags().demo ? tagAbout(playerTags()) : null,
      h('section', null, h('h2', null, '資料狀態'),
        h('p', { class: 'muted' }, `更新時間 ${new Date(m.updated).toLocaleString('zh-TW', { hour12: false })}，每天凌晨與下午各更新一次。匯率日期 ${m.ratesDate || '—'}，收錄 ${int(m.games)} 款遊戲。`),
        h('table', { class: 'status' },
          h('thead', null, h('tr', null, ['地區', '熱門特價', '全部特價', '幣別'].map((t) => h('th', null, t)))),
          h('tbody', null, m.countries.map((c) => h('tr', null, h('td', null, `${c.name} ${c.tag || c.cc}`), h('td', { class: c.ok ? null : 'bad' }, c.ok ? int(c.n) : '還沒有資料'), h('td', null, c.ok ? int(c.all) : ''), h('td', null, c.stale ? `${c.cur}（上次的）` : c.cur))))),
        m.notes.length ? h('ul', { class: 'muted' }, m.notes.map((w) => h('li', null, w))) : null),
      h('section', null, h('h2', null, '要留意的地方'),
        h('ul', null,
          h('li', null, '台幣金額是用匯率換算的參考值，沒有算海外交易手續費。台灣區是 Steam 的實際台幣定價，不用換算。'),
          h('li', null, '價格是遊戲本身單買的價格。有時買組合包更便宜，可以到 Steam 商店頁往下找。'),
          h('li', null, '只收錄遊戲本體，沒有追加內容、軟體和免費遊戲。'),
          h('li', null, '特價開始與結束的當下，這裡可能會晚幾個小時更新。')))));
  }

  // ───────── 分頁切換與啟動 ─────────
  const RENDER = { sale: renderSale, search: renderSearch, fav: renderFav, about: renderAbout };
  function go(tab, push) {
    if (!RENDER[tab]) tab = 'sale';
    S.tab = tab;
    document.querySelectorAll('.tabs button').forEach((b) => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    if (push && location.hash.slice(1) !== tab) setHash('#' + tab, false);
    window.scrollTo(0, 0);
    saleDom = null;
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
  async function start() {
    document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab, true)));
    document.addEventListener('keydown', (ev) => {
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
    if (!S.meta.histOk) S.low = false;
    showUpdated();
    go(location.hash.slice(1) || 'sale', false);
    if (routeOf()) syncRoute(); // 直接開某一款遊戲的網址
    refreshFavDot();
  }
  start();
})();
