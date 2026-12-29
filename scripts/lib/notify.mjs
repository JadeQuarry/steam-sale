// 收藏特價通知：讀出誰開了通知、收藏了什麼，跟兩個網站現在的特價比對，把新開始的特價發到手機。
// 每款遊戲每一波特價只通知一次：發過就留一個記號，特價結束才擦掉。SSShop PC 另外還會通知新的限時免費遊戲。
// 執行紀錄和狀態檔都是公開的，所以只能寫數量；記號要用 markOf() 打亂，看不出是誰、哪一款遊戲。
import '../../site/tags.js';
import { markOf, okHost, open, send } from './push.mjs';
import { makerShard } from './makers.mjs';

const HOME = 'https://jadequarry.github.io';
const MAX_EACH = 3; // 一次開始特價的超過幾款，就合成一則
const MAX_FAVS = 300; // 一台裝置最多看幾款，跟 site/push.js 一樣
const PAGE = 300; // 一次讀幾筆登記（資料庫規則的上限）
const SOON = { r: 20, q: 70 }; // 「快改成付費」的多半很冷門，評論滿幾則、好評幾 % 以上才通知
const DAY = 86400;

// ───────── 文字 ─────────
const TW = 8 * 3600; // 臺灣時間
const money = (v) => 'NT$' + Math.round(v).toLocaleString('en-US');
const short = (s, n) => ([...s].length > n ? [...s].slice(0, n - 1).join('') + '…' : s);
// 特價多半在凌晨結束，只寫日期會讓人以為還有一整天，所以連時間一起寫
function clock(sec) {
  const d = new Date((sec + TW) * 1000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${d.toISOString().slice(11, 16)}`;
}
const until = (end) => (end ? `，${clock(end)} 截止` : '');

// ───────── 兩個網站的資料 ─────────
// look(收藏的編號) 回傳 { key, name, link, rows: 各地區的價格，由便宜排到貴 }；沒有資料或被隱藏就回傳 null
// rows 的 m 是用來做記號的名字（同一個地區的同一個商品永遠一樣），cc 是地區代碼，sale＝正在特價，
// hl＝史低標籤（網站資料算好的：1 平史低、2 新史低；管理員關掉「史低」就一律 0）
const saleText = (pct) => (pct >= 100 ? '限時免費' : `−${pct}%`);
const LOW_TEXT = { 1: '・平史低', 2: '・新史低' };
const isAdult = (m, guess) => m.a === 1 || (m.a !== 0 && guess);

const PC = {
  id: 'pc', name: 'SSShop PC', url: `${HOME}/steam-sale/`, docs: ['pcsite', 'pcgames'],
  okFav: (x) => Number.isSafeInteger(x) && x > 0,
  shard: (id, n) => Math.floor(id / 10) % n,
  open({ meta, shards, site, marks, bans, live }) {
    const k = meta.countries.findIndex((c) => c.cc === meta.home);
    if (k < 0) throw new Error('資料裡沒有臺灣區');
    const { div } = meta.countries[k];
    return (id) => {
      const s = shards.get(PC.shard(id, meta.shards));
      const e = s.G[id];
      const m = marks['est' + id.toString(36).padStart(2, '0')] || {};
      if (!e || m.h || bans.has(id) || (site.off.includes('adult') && isAdult(m, !!(e.f & 64)))) return null;
      const p = e.p[k];
      const end = p && p.length > 1 ? s.E[p[3]] || 0 : 0;
      const hl = !site.off.includes('low') && Array.isArray(e.w) ? e.w[2] || 0 : 0; // e.w＝[之前最低, 哪一天, 標籤]，只有臺灣區
      const rows = p && p.length > 1 && live(end) ? [{ m: String(id), cc: meta.home, sale: true, pct: p[2], now: p[0] / div, reg: p[1] / div, twd: p[0] / div, end, hl }] : [];
      return { key: id, name: e.n, link: `#g/${id}`, rows };
    };
  },
  say: (d) => (d.pct >= 100 || !d.now ? `現在領取就是你的（原價 ${money(d.reg)}）` : `${money(d.now)}（原價 ${money(d.reg)}）`) + until(d.end),
  // 限時免費的遊戲（追加內容不通知）。成人向的不管網站有沒有開放都不通知，免得出現在鎖定畫面上
  free: 'free.json',
  gifts({ free, marks, bans, live }) {
    const ok = (g) => { const m = marks['est' + g.id.toString(36).padStart(2, '0')] || {}; return !m.h && !bans.has(g.id) && !isAdult(m, !!(g.f & 64)); };
    const day = (w) => `${Number(w.slice(5, 7))}/${Number(w.slice(8, 10))}`;
    return [
      ...(free.gift || []).filter((g) => live(g.t)).map((g) => ({ g, kind: '限時免費', text: `現在領取就是你的（原價 ${money(g.o)}）${until(g.t)}`, end: g.t })),
      ...(free.soon || []).filter((g) => g.r >= SOON.r && g.q >= SOON.q).map((g) => ({ g, kind: '快改成付費', text: `${g.w ? `${day(g.w)} 起要收費` : '開發者說之後會收費'}，現在領了就一直是你的。`, end: 0 })),
      ...(free.week || []).filter((g) => live(g.t)).map((g) => ({ g, kind: '免費週末', text: `可以免費玩到 ${clock(g.t)}，之後要買才能繼續。`, end: g.t })),
    ].filter((x) => ok(x.g)).map(({ g, kind, text, end }) => ({ m: `${kind}:${g.id}`, id: g.id, name: g.n, kind, text, end, link: `#g/${g.id}` }));
  },
};

// 名稱像成人向的遊戲。跟 SSShop 的 site/app.js 用同一份，那邊改了這裡也要改
const ADULT_RE = /hentai|\bsexy?\b|waifu|bikini(?! bottom)|lewd|\bpant(y|ies)\b|uncensored|ecchi|oppai|erotic|naughty|seduc|strip (poker|tease)|\bboobs?\b|busty|\bnud(e|ity)\b|\bnaked\b|\bpin-?up|\bnsfw\b|kinky|\blust(ful)?\b|succub|\bharem\b|adults? only|\b18\+|\br-?18\b|(pretty|hot) girls|dirty little|成人|情色|色情|巨乳|爆乳|性感|脫衣|脱衣|裸體|裸体|全裸|工口|魅魔|エッチ|えっち|おっぱい|セクシー|お色気|サキュバス|アダルト|18禁/i;

const SW = {
  id: 'sw', name: 'SSShop', url: `${HOME}/eshop-sale/`, docs: ['site', 'games'], areas: true,
  okFav: (x) => typeof x === 'string' && /^[0-9a-z]{2,16}$/.test(x),
  shard: (key, n) => [...key].reduce((x, ch) => (x * 31 + ch.charCodeAt(0)) >>> 0, 0) % n,
  // 配對有變動時，舊代碼會指到新的那一筆，那一筆可能在另一個檔案
  moved: (key, shards, n) => ((shards.get(SW.shard(key, n)) || {})[key] || {}).r,
  open({ meta, shards, site, marks, bans, live }) {
    const byCode = new Map(); // 同一款遊戲在各地區的代碼都指到管理員的標記
    for (const [id, m] of Object.entries(marks)) for (const c of [id, ...(Array.isArray(m.k) ? m.k : [])]) byCode.set(c, { ...byCode.get(c), ...m, ...(m.h || (byCode.get(c) || {}).h ? { h: 1 } : {}) });
    return (fav) => {
      const codes = [fav];
      for (let to; codes.length < 4 && (to = SW.moved(codes.at(-1), shards, meta.shards)); ) codes.push(to);
      const key = codes.at(-1);
      const e = (shards.get(SW.shard(key, meta.shards)) || {})[key];
      if (!e || !e.c) return null;
      const m = codes.map((c) => byCode.get(c)).find(Boolean) || {};
      if (m.h || bans.has(key) || (site.off.includes('adult') && isAdult(m, ADULT_RE.test(e.n.filter(Boolean).join(' '))))) return null;
      const rows = [];
      for (const c of meta.countries) {
        const p = e.c[c.cc];
        const rate = meta.rates[c.cur];
        if (!p || !rate) continue;
        const [off, reg, cut, end] = p;
        const sale = cut > 0 && live(end);
        const eff = sale ? cut : reg;
        if (eff > 0) rows.push({ m: `${c.cc}:${off}`, cc: c.cc, c, sale, pct: sale ? Math.round((1 - cut / reg) * 100) : 0, twd: eff * rate, was: reg * rate, end: sale ? end : 0, hl: sale && !site.off.includes('low') ? p[6] || 0 : 0 });
      }
      rows.sort((a, b) => a.twd - b.twd);
      return { key, name: e.n.find(Boolean) || '', link: `#g/${encodeURIComponent(key)}`, rows };
    };
  },
  say(d, fresh, low) {
    const about = d.c.cur === 'TWD' ? ' ' : '約 ';
    return [
      `${d.c.name}${about}${money(d.twd)}（原價${about}${money(d.was)}）${until(d.end)}`,
      fresh.length > 1 ? `另外 ${fresh.length - 1} 區也開始特價` : '',
      low.twd < d.twd - 0.5 ? `目前最便宜的是${low.c.name}，${low.c.cur === 'TWD' ? '' : '約 '}${money(low.twd)}` : '',
    ].filter(Boolean).join('。');
  },
};
const SITES = [PC, SW];

// ───────── 讀資料 ─────────
export const reader = (f, wait) => async (url, body) => {
  for (let i = 0; ; i++) {
    let why;
    try {
      const r = await f(url, { signal: AbortSignal.timeout(30000), ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
      if (r.ok) return await r.json();
      why = 'HTTP ' + r.status;
    } catch (e) {
      why = e.name === 'TimeoutError' ? '等太久' : '連不上';
    }
    if (i >= 2) throw new Error(why);
    await new Promise((done) => setTimeout(done, wait * (i + 1)));
  }
};

// 資料庫裡的登記：{ id, d: 加密的內容, at }
export async function readList({ apiKey, projectId, db = 'https://firestore.googleapis.com' }, get) {
  const url = `${db}/v1/projects/${projectId}/databases/(default)/documents:runQuery?key=${apiKey}`;
  const out = [];
  for (let last = '', page = 0; page < 20; page++) {
    const rows = await get(url, { structuredQuery: { from: [{ collectionId: 'push' }], orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }], limit: PAGE, ...(last ? { startAt: { values: [{ referenceValue: last }], before: false } } : {}) } });
    const docs = rows.map((x) => x.document).filter(Boolean);
    for (const { name, fields: v } of docs) out.push({ id: name.split('/').pop(), d: (v.d && v.d.stringValue) || '', at: (v.at && v.at.timestampValue) || '' });
    if (docs.length < PAGE) return out;
    last = docs.at(-1).name;
  }
  return out;
}

// 選好的國家（SSShop 的「選擇國家」）；沒選就是 null，全部都看
function areaOf(c) {
  const list = (Array.isArray(c) ? c : []).filter((x) => typeof x === 'string' && /^[A-Z]{2}$/.test(x));
  return list.length ? new Set(list) : null;
}

// 解開並檢查；內容是別人的瀏覽器寫的，不合格式的都不理
function unpack(keys, { id, d, at }) {
  try {
    const site = SITES.find((x) => id.startsWith(x.id + '_'));
    const { s, f, k, u, c } = open(keys, id, d);
    if (!site || !okHost(s.endpoint) || typeof u !== 'string' || !u || !Array.isArray(f)) return null;
    return { site, at, u, sub: { endpoint: s.endpoint, p256dh: String(s.p256dh), auth: String(s.auth) }, favs: [...new Set(f.filter(site.okFav))].slice(0, MAX_FAVS), known: k && typeof k === 'object' ? k : {}, area: areaOf(c) };
  } catch {
    return null;
  }
}

async function readSite(site, list, { cfg, fetch: f, get, now }) {
  const file = (name) => get(`${site.url}data/${name}?t=${Math.floor(now / 1000)}`); // 後面的時間讓它不要給舊的
  const db = globalThis.SSTags.firebase({ apiKey: cfg.apiKey, projectId: cfg.projectId, store: { get: (k, x) => x, set() {} }, fetch: f, docs: site.docs });
  const [meta, conf, free] = await Promise.all([file('meta.json'), db.getSite(), site.free ? file(site.free) : null]);
  const shards = new Map();
  let want = new Set(list.flatMap((r) => r.favs));
  for (let step = 0; step < 4 && want.size; step++) {
    const need = [...new Set([...want].map((x) => site.shard(x, meta.shards)))].filter((n) => !shards.has(n));
    for (let i = 0; i < need.length; i += 8) await Promise.all(need.slice(i, i + 8).map(async (n) => shards.set(n, await file(`cmp/${n}.json`))));
    want = new Set(site.moved ? [...want].map((x) => site.moved(x, shards, meta.shards)).filter(Boolean) : []);
  }
  // 廠商黑名單：設定裡只有廠商代號，它有哪些遊戲要查資料檔
  const bans = new Set();
  if (meta.mk) {
    for (const code of Object.keys(conf.games).map((x) => (/^mk_([0-9a-z]{1,6})$/.exec(x) || [])[1]).filter(Boolean)) {
      const x = (await file(`mk/${makerShard(code, meta.mk)}.json`))[code];
      for (const id of x ? x.k : []) bans.add(id);
    }
  }
  const off = Array.isArray(conf.site.off) ? conf.site.off : [];
  const live = (end) => !end || end * 1000 > now;
  return { look: site.open({ meta, shards, site: { off }, marks: conf.games, bans, live }), gifts: free ? site.gifts({ free, marks: conf.games, bans, live }) : [] };
}

// ───────── 主程式 ─────────
// state＝上次留下的記號：{ 網站: { at: 上次檢查的時間, seen: 通知過的特價, subs: 認得的裝置 }, dead: 已經失效的位址 }
// 回傳新的記號；現在是半夜就回傳 null，什麼都不做
export async function run({ keys, cfg, state = {}, now = new Date(), force = false, fetch: f = fetch, log = console.log, wait = 3000 }) {
  const clock = new Date(+now + TW * 1000).toISOString().slice(11, 16);
  if (!force && (clock >= '22:00' || clock < '08:30')) {
    log(`臺灣時間 ${clock}，半夜不發通知，早上再檢查。`);
    return null;
  }
  const get = reader(f, wait);
  let docs;
  try {
    docs = await readList(cfg, get);
  } catch (e) {
    throw new Error(`讀不到登記名單：${e.message}`);
  }
  // 同一台裝置換過身分或重新登記，可能留下好幾筆，只看最新的
  const all = docs.map((x) => unpack(keys, x)).filter(Boolean).sort((a, b) => (a.at < b.at ? 1 : -1));
  const dup = new Set();
  const list = all.filter((r) => {
    const ids = [r.sub.endpoint, r.site.id + r.u];
    const fresh = !ids.some((x) => dup.has(x));
    for (const x of ids) dup.add(x);
    return fresh;
  });
  log(`登記 ${docs.length} 筆，有效 ${list.length} 台裝置${docs.length > all.length ? `，${docs.length - all.length} 筆看不懂` : ''}`);

  const wasDead = state.dead || {};
  const next = { dead: {} };
  const deadMark = (r) => markOf(keys, 'dead', r.sub.endpoint);
  for (const r of list) if (wasDead[deadMark(r)]) next.dead[deadMark(r)] = 1;

  for (const site of SITES) {
    const old = { at: 0, seen: {}, subs: {}, ...state[site.id] };
    const mine = list.filter((r) => r.site === site && !next.dead[deadMark(r)]);
    const found = new Map(); // 收藏的編號 → 現在的特價
    let gifts = []; // 現在有哪些限時免費
    try {
      if (mine.length) {
        const got = await readSite(site, mine, { cfg, fetch: f, get, now });
        const { look } = got;
        gifts = got.gifts;
        // 發之前先把每一款都查好：資料有問題就會停在這裡，不會發到一半才出錯、下次又重發
        for (const r of mine) for (const id of r.favs) if (!found.has(id)) found.set(id, look(id));
      }
    } catch (e) {
      log(`${site.name}：讀不到網站資料，這次跳過（${e.message}）`);
      next[site.id] = old; // 記號原封不動，下次才不會把舊的特價重報
      continue;
    }
    const cur = (next[site.id] = { at: Math.floor(now / 1000), seen: {}, subs: {} });
    const n = { ok: 0, gone: 0, retry: 0 };
    const notes = new Map(); // 沒送成功的原因 → 幾次
    for (const r of mine) await check(r, { site, old, cur, found, gifts, n, notes });
    log(`${site.name}：${mine.length} 台裝置開著通知，送出 ${n.ok} 則${n.retry ? `，${n.retry} 則沒送成功，下次再試` : ''}${n.gone ? `，${n.gone} 台已經失效` : ''}`);
    for (const [why, times] of notes) log(`　${why}（${times} 次）`);
  }
  return next;

  async function check(r, { site, old, cur, found, gifts, n, notes }) {
    const push = async (title, body, link, end) => {
      const ttl = Math.max(3600, Math.min(3 * DAY, end ? Math.floor(end - now / 1000) : 3 * DAY)); // 手機沒開機時最多幫忙留三天，特價結束就不用送了
      let res;
      for (let i = 0; i < 3; i++) { // 送不出去就當場再試；三次都不行才留到下次檢查
        if (i) await new Promise((done) => setTimeout(done, wait * 2 * i));
        res = await send(keys, r.sub, { web_push: 8030, notification: { title, body, lang: 'zh-Hant', navigate: site.url + link } }, { fetch: f, contact: PC.url, ttl, note: (x) => notes.set(x, (notes.get(x) || 0) + 1) });
        if (res !== 'retry') break;
      }
      n[res]++;
      if (res === 'gone') next.dead[deadMark(r)] = 1;
      return res === 'ok';
    };
    const mark = (d) => markOf(keys, 'seen', r.u, d.m);
    const keep = (deals) => { for (const d of deals) cur.seen[mark(d)] = 1; };

    const near = (d) => !site.areas || !r.area || r.area.has(d.cc); // 有選國家的話，只看選好的
    const games = new Map();
    for (const id of r.favs) {
      const x = found.get(id);
      if (!x || games.has(x.key)) continue;
      const sales = x.rows.filter((d) => d.sale);
      keep(sales.filter((d) => !near(d))); // 沒選的國家只做記號、不通知，之後改選才不會把早就開始的一次跳出來
      games.set(x.key, { ...x, deals: sales.filter(near), low: x.rows.find(near), known: Number(r.known[id]) > old.at }); // known＝上次檢查之後才加收藏、當時就在特價的：使用者自己看到了
    }

    const sub = markOf(keys, 'sub', r.u);
    if (!old.subs[sub]) {
      const all = [...games.values()];
      const on = all.filter((x) => x.deals.length).length;
      const body = !all.length ? '按星號收藏遊戲，開始特價時會在這裡通知你。'
        : on ? `收藏的 ${all.length} 款裡，現在有 ${on} 款正在特價。之後有遊戲開始特價，會在這裡通知你。`
          : `收藏的 ${all.length} 款現在都沒有特價，開始特價時會在這裡通知你。`;
      if (!(await push('特價通知已開啟', body + (gifts.length ? `現在有 ${gifts.length} 款限時免費，在「免費」頁最上面。` : ''), '#fav'))) return;
      cur.subs[sub] = 1;
      for (const x of all) keep(x.deals);
      keep(gifts);
      return;
    }
    cur.subs[sub] = 1;

    const news = [];
    for (const x of games.values()) {
      const seen = x.deals.filter((d) => old.seen[mark(d)]);
      const fresh = x.deals.filter((d) => !old.seen[mark(d)]);
      keep(seen);
      if (!fresh.length) continue;
      // 早就有別的地區在特價時，新開始的那一區要是目前最便宜的才值得再吵一次
      if (x.known || (seen.length && !fresh.includes(x.low))) keep(fresh);
      else news.push({ ...x, fresh, d: fresh.reduce((a, b) => (b.twd < a.twd ? b : a)) });
    }
    // 新的限時免費先講，收藏的特價後講（後送的在手機上排上面）。收藏的遊戲限時免費時，下面本來就會通知
    const free = gifts.filter((x) => !old.seen[mark(x)] && !(x.kind === '限時免費' && r.favs.includes(x.id)));
    keep(gifts.filter((x) => !free.includes(x)));
    if (free.length > MAX_EACH) {
      if (await push(`${free.length} 款新的限時免費`, free.slice(0, 4).map((x) => `${short(x.name, 24)} ${x.kind}`).join('、') + (free.length > 4 ? ' 等' : ''), '#gift', Math.max(...free.map((x) => x.end)))) keep(free);
    } else {
      for (const x of [...free].reverse()) {
        if (next.dead[deadMark(r)]) return;
        if (await push(`${short(x.name, 60)}　${x.kind}`, x.text, x.link, x.end)) keep([x]);
      }
    }
    if (next.dead[deadMark(r)]) return;

    news.sort((a, b) => b.d.pct - a.d.pct);
    if (news.length > MAX_EACH) {
      const names = news.slice(0, 4).map((x) => `${short(x.name, 24)} ${saleText(x.d.pct)}`).join('、');
      const ends = news.map((x) => x.d.end).filter(Boolean);
      if (await push(`收藏的 ${news.length} 款開始特價`, names + (news.length > 4 ? ' 等' : ''), '#fav', ends.length === news.length ? Math.max(...ends) : 0)) for (const x of news) keep(x.fresh);
      return;
    }
    // 折扣最大的最後送，手機上會排在最上面
    for (const x of news.reverse()) {
      if (next.dead[deadMark(r)]) return;
      if (await push(`${short(x.name, 60)}　${saleText(x.d.pct)}${LOW_TEXT[x.d.hl] || ''}`, site.say(x.d, x.fresh, x.low), x.link, x.d.end)) keep(x.fresh);
    }
  }
}
