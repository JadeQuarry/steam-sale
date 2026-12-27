// 向 Steam 要資料，並整理成自己的格式。
// 用的是 Steam 商店網頁自己在用的公開查詢介面，不需要登入或金鑰。
import { URLS } from './config.mjs';
import { chunk, pool } from './http.mjs';
import { packAsset, packShot, packTrailer } from './pack.mjs';

// ───────── 要哪些欄位 ─────────
// 不帶 data_request 只回編號；帶空的 {} 會有名稱與價格；其餘欄位要一項一項指定
export const DATA_PRICE = {};
export const DATA_OPTIONS = { include_all_purchase_options: true }; // 每一種買法：單買、豪華版、各種組合包
export const DATA_BASE = {
  include_assets: true, include_release: true, include_platforms: true, include_reviews: true,
  include_supported_languages: true, include_tag_count: 12,
};
export const DATA_FULL = { ...DATA_BASE, include_basic_info: true, include_screenshots: true, include_trailers: true, include_ratings: true };

export const SORT_ID = 2; // 依編號排：翻頁途中順序不會變，最不容易漏
export const SORT_TOP = 12; // 依該地區的熱銷排行

// free：false 只要付費的、true 只要免費的、null 都要；type：games 遊戲、dlc 追加內容；cut：折扣至少幾 %
export function queryUrl({ cc, lang = 'english', start = 0, count = 1000, sort = SORT_ID, discounted = false, free = false, type = 'games', cut = 0, data }) {
  const q = {
    query: {
      start, count, sort,
      filters: {
        released_only: true,
        type_filters: { [`include_${type}`]: true },
        ...(cut ? { price_filters: { min_discount_percent: cut } } : free === null ? {} : { price_filters: free ? { only_free_items: true } : { exclude_free_items: true, ...(discounted ? { min_discount_percent: 1 } : {}) } }),
      },
    },
    context: { language: lang, country_code: cc },
    ...(data ? { data_request: data } : {}),
  };
  return `${URLS.query}?input_json=${encodeURIComponent(JSON.stringify(q))}`;
}
export function itemsUrl({ cc, lang = 'english', ids, data }) {
  const q = { ids: ids.map((appid) => ({ appid })), context: { language: lang, country_code: cc }, data_request: data || {} };
  return `${URLS.items}?input_json=${encodeURIComponent(JSON.stringify(q))}`;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 抓一頁。Steam 忙的時候偶爾會回一個空的結果，等一下再試
async function page(http, opts, sleep) {
  for (let i = 0; i < 3; i++) {
    const r = await http.getJson(queryUrl(opts));
    const res = r.ok && r.json && r.json.response;
    if (res && res.metadata && res.metadata.total_matching_records !== undefined) return res;
    if (r.blocked || (r.status >= 400 && r.status < 500)) return null;
    await sleep(2000 * (i + 1));
  }
  return null;
}

// 把符合條件的遊戲從頭到尾翻一遍，每款呼叫一次 onItem（同一款只給一次）。
// 回傳 { ok, total, got, failed, complete }；complete＝確定沒有漏，才可以拿來判斷「哪些遊戲不在特價了」
export async function crawl(http, { size = 1000, step = 990, lines = 4, expired = () => false, sleep = wait, onItem, ...opts }) {
  const seen = new Set();
  const take = (res) => {
    for (const it of res.store_items || []) {
      if (!it || !it.appid || (it.success !== undefined && it.success !== 1) || seen.has(it.appid)) continue;
      seen.add(it.appid);
      onItem(it);
    }
  };
  const first = await page(http, { ...opts, start: 0, count: size }, sleep);
  if (!first) return { ok: false, total: 0, got: 0, failed: 1, complete: false, seen };
  const total = first.metadata.total_matching_records || 0;
  take(first);
  const starts = [];
  for (let s = step; s < total; s += step) starts.push(s);
  let failed = 0;
  await pool(starts, lines, async (start) => {
    if (expired()) return void failed++;
    const res = await page(http, { ...opts, start, count: size }, sleep);
    if (res) take(res);
    else failed++;
  });
  return { ok: true, total, got: seen.size, failed, complete: failed === 0 && seen.size >= total * 0.95, seen };
}

// 熱銷排行：回傳編號。有給 onItem（連同 data）的話，順便把每一款的資料交出去
export async function topIds(http, { pages, size = 1000, sleep = wait, onItem, ...opts }) {
  const out = [];
  for (let i = 0; i < pages; i++) {
    const res = await page(http, { ...opts, sort: SORT_TOP, start: i * size, count: size }, sleep);
    if (!res) break;
    for (const x of res.ids || []) if (x && x.appid) out.push(x.appid);
    if (onItem) for (const it of res.store_items || []) if (it && it.appid) onItem(it);
    if ((i + 1) * size >= res.metadata.total_matching_records) break;
  }
  return out;
}

// 某一個地區的每週熱銷，照名次。from＝那一週的第一天（Unix 秒），不給的話是最近公布的一週
export async function weeklyTop(http, { cc, from }) {
  const q = { country_code: cc, context: { language: 'english', country_code: cc }, ...(from ? { start_date: from } : {}), page_start: 0, page_count: 100 };
  const r = await http.getJson(`${URLS.weekly}?input_json=${encodeURIComponent(JSON.stringify(q))}`);
  const x = r.ok && r.json && r.json.response;
  if (!x || !x.start_date || !Array.isArray(x.ranks)) return null;
  return { from: x.start_date, ids: x.ranks.slice().sort((a, b) => a.rank - b.rank).map((g) => g.appid).filter(Boolean) };
}

// 指定編號查遊戲（一次最多 100 款，再多網址會太長）
export async function getItems(http, { ids, size = 100, expired = () => false, onItem, ...opts }) {
  let failed = 0;
  await pool(chunk(ids, size), 3, async (part) => {
    if (expired()) return void (failed += part.length);
    const r = await http.getJson(itemsUrl({ ...opts, ids: part }));
    const list = r.ok && r.json && r.json.response && r.json.response.store_items;
    if (!list) return void (failed += part.length);
    for (const it of list) if (it && it.appid) onItem(it);
  });
  return { failed };
}

// ───────── 在線人數 ─────────
// 前一百名一次就能拿到；其他的一款一款查。回傳 編號 → 人數，查不到的不會出現在結果裡
export async function getTopPlayed(http) {
  const r = await http.getJson(URLS.topPlayed);
  const ranks = (r.ok && r.json && r.json.response && r.json.response.ranks) || [];
  return new Map(ranks.filter((x) => x && x.appid && x.concurrent_in_game >= 0).map((x) => [x.appid, x.concurrent_in_game]));
}
export async function getPlayers(http, ids, { expired = () => false } = {}) {
  const out = new Map();
  await pool(ids, 4, async (id) => {
    if (expired()) return;
    const r = await http.getJson(`${URLS.players}?appid=${id}`);
    const n = r.ok && r.json && r.json.response && r.json.response.player_count;
    if (Number.isInteger(n) && n >= 0) out.set(id, n);
  });
  return out;
}

// ───────── 價格 ─────────
// Steam 不論哪一種貨幣都放大 100 倍給整數（NT$1,163 → 116300）。回傳 null 代表這個地區買不到。
function parseOption(b) {
  if (!b || b.final_price_in_cents === undefined) return null;
  const p = Number(b.final_price_in_cents);
  if (!Number.isFinite(p) || p < 0) return null;
  const cuts = (b.active_discounts || []).filter((d) => Number(d.discount_amount) > 0);
  let c = Number(b.discount_pct) || 0;
  let o = c > 0 ? Number(b.original_price_in_cents) || p : p;
  if (!(c > 0) && cuts.length) {
    // 歐盟規定：現價沒有低於近 30 天最低價時，商店不能標示成「特價」，所以折扣欄位是空的，但時間到了一樣會漲回去。
    // 原價改用「現價＋折扣金額」算回來
    o = p + cuts.reduce((a, d) => a + Number(d.discount_amount), 0);
    c = Math.round((1 - p / o) * 100);
  }
  // 同時有好幾個折扣時，最早到期的那個一結束，價格就會變
  // 限時免費（送的）截止時間寫在另一個欄位
  const ends = [...(b.active_discounts || []).map((d) => d.discount_end_date), b.is_free_to_keep ? b.free_to_keep_ends : 0].map((x) => Number(x) || 0).filter((x) => x > 0);
  return { p, o: c > 0 && p < o ? o : p, c: c > 0 && p < o ? c : 0, e: c > 0 && ends.length ? Math.min(...ends) : 0, text: String(b.formatted_final_price || '') };
}

// 清單裡給的是「最划算的買法」，通常就是單買。但組合包更便宜時會變成組合包的價格，
// 這時標上 pack，要再用 DATA_OPTIONS 查一次，由 parseSingle 取出單買的價格
export function parsePrice(it) {
  const price = parseOption(it.best_purchase_option);
  return price && it.best_purchase_option.bundleid ? { ...price, pack: true } : price;
}
// 單買價＝第一個「不是組合包」的買法，跟 Steam 商店頁最上面那個購買按鈕一致（正在送的話，以送的那個為準）。
// 只跟著組合包賣的，才用組合包的價格
export function parseSingle(it) {
  const all = (it.purchase_options || []).filter((b) => b && b.packageid && (!b.package_group || b.package_group === 'default'));
  const one = all.find((b) => b.is_free_to_keep) || all[0];
  return parseOption(one || it.best_purchase_option);
}

// ───────── 清單要用的基本資料 ─────────
// f 是一個數字，用二進位的每一位記一個「有沒有」。網頁那邊（site/app.js 的 F）要用同一份對照。
export const F = {
  TC: 1, SC: 2, VOICE: 4, // 有繁中、有簡中、有中文語音
  DECK: 8, // 佔兩位：Steam Deck 相容性 0 未測試、1 不支援、2 可玩、3 已驗證
  PARTY: 32, ADULT: 64, LOCAL: 128, ONLINE: 256, SINGLE: 512, PAD: 1024, MAC: 2048, LINUX: 4096, EARLY: 8192, VR: 16384,
  NOTW: 32768, // 臺灣區沒有販售
  FREE: 65536, IAP: 131072, // 一直免費的遊戲、遊戲裡有付費項目
};
const PARTY_TAGS = new Set([7178, 7108]); // 派對遊戲、派對
// Steam 自己有標「成人限定內容」「頻繁出現裸露或色情內容」。另外有些只標了「部分裸露」，再看名稱判斷
const ADULT_RE = /hentai|\bsexy?\b|waifu|lewd|\bpant(y|ies)\b|uncensored|ecchi|oppai|erotic|naughty|seduc|strip (poker|tease)|\bboobs?\b|busty|\bnud(e|ity)\b|\bnsfw\b|kinky|succub|\bharem\b|\bmilf\b|成人|情色|色情|巨乳|爆乳|脫衣|裸體|魅魔|人妻|エッチ|えっち|おっぱい|18禁/i;

export function parseBase(it) {
  const a = it.assets || {};
  const rv = (it.reviews && it.reviews.summary_filtered) || {};
  const lv = (it.reviews && it.reviews.summary_language_specific) || {};
  const pf = it.platforms || {};
  const langs = new Map((it.supported_languages || []).map((l) => [l.elanguage, l]));
  const cats = new Set(Object.values(it.categories || {}).flat());
  const desc = new Set(it.content_descriptorids || []);
  const name = String(it.name || '').trim();
  let f = 0;
  if (langs.has(7)) f |= F.TC;
  if (langs.has(6)) f |= F.SC;
  if ((langs.get(7) || {}).full_audio || (langs.get(6) || {}).full_audio) f |= F.VOICE;
  f |= Math.min(3, pf.steam_deck_compat_category || 0) * F.DECK;
  if ((it.tagids || []).slice(0, 10).some((t) => PARTY_TAGS.has(t))) f |= F.PARTY;
  if (desc.has(3) || desc.has(4) || (desc.has(1) && ADULT_RE.test(name))) f |= F.ADULT;
  if (cats.has(24) || cats.has(37) || cats.has(39)) f |= F.LOCAL;
  if (cats.has(36) || cats.has(38) || cats.has(20)) f |= F.ONLINE;
  if (cats.has(2)) f |= F.SINGLE;
  if (cats.has(28)) f |= F.PAD;
  if (pf.mac) f |= F.MAC;
  if (pf.steamos_linux) f |= F.LINUX;
  if (it.is_early_access || (it.release && it.release.is_early_access)) f |= F.EARLY;
  if (cats.has(54)) f |= F.VR;
  if (cats.has(35)) f |= F.IAP;
  const rel = Number(it.release && it.release.steam_release_date) || 0;
  return {
    n: name,
    r: Number(rv.review_count) || 0, q: Number(rv.percent_positive) || 0, // 全部語言的評論數與好評率
    lr: Number(lv.review_count) || 0, lq: Number(lv.percent_positive) || 0, // 其中用繁體中文寫的
    f, d: rel > 0 ? Math.floor(rel / 86400) : 0,
    i: packAsset(a.small_capsule, 'capsule_231x87'), h: packAsset(a.header, 'header'),
  };
}

// ───────── 遊戲頁面要用的詳細資料 ─────────
export function parseDetail(it, { shots = 10, videos = 3, tags = 12 } = {}) {
  const b = it.basic_info || {};
  const sc = it.screenshots || {};
  const byOrder = (x, y) => (x.ordinal || 0) - (y.ordinal || 0);
  const names = (list) => (list || []).map((x) => String(x.name || '').trim()).filter(Boolean).slice(0, 4);
  // 語言：介面、語音、字幕各用一個數字記，第 n 位＝第 n 種語言
  const mask = [0, 0, 0];
  let more = 0;
  for (const l of it.supported_languages || []) {
    if (!(l.elanguage >= 0 && l.elanguage < 48)) {
      more++;
      continue;
    }
    const bit = 2 ** l.elanguage;
    if (l.supported) mask[0] += bit;
    if (l.full_audio) mask[1] += bit;
    if (l.subtitles) mask[2] += bit;
  }
  const rate = it.game_rating || {};
  const pf = it.platforms || {};
  const rel = it.release || {};
  const day = (s) => (Number(s) > 0 ? Math.floor(Number(s) / 86400) : 0);
  const out = {
    s: String(b.short_description || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim().slice(0, 600),
    v: names(b.developers), p: names(b.publishers),
    t: (it.tagids || []).slice(0, tags),
    c: Object.values(it.categories || {}).flat(),
    L: more ? [...mask, more] : mask,
    x: (sc.all_ages_screenshots || []).slice().sort(byOrder).slice(0, shots).map((s) => packShot(s.filename, it.appid)).filter(Boolean),
    m: (sc.mature_content_screenshots || []).length, // Steam 標為「內容較成熟」的截圖張數，這裡只記張數
    y: ((it.trailers && it.trailers.highlights) || []).filter((t) => t.all_ages !== false).map((t) => packTrailer(t, it.appid)).filter(Boolean).slice(0, videos),
    g: rate.rating ? [rate.agency || 0, String(rate.rating), ...(rate.descriptors || []).slice(0, 5)] : 0,
    k: pf.steam_machine_compat_category || 0,
    z: (it.content_descriptorids || []).filter((x) => x >= 1 && x <= 5), // 內容提醒：1 部分裸露、2 暴力、3 成人限定、4 頻繁裸露、5 一般成人內容
    o: day(rel.original_release_date) || day(rel.original_steam_release_date),
  };
  for (const k of Object.keys(out)) if (!out[k] || (Array.isArray(out[k]) && !out[k].length)) delete out[k];
  return out;
}

// 標籤的官方中文名稱：{ 編號: 名稱 }
export async function getTagNames(http) {
  const r = await http.getJson(URLS.tags);
  if (!r.ok || !Array.isArray(r.json)) return null;
  const out = {};
  for (const t of r.json) if (t && t.tagid && t.name) out[t.tagid] = String(t.name);
  return Object.keys(out).length > 100 ? out : null;
}
