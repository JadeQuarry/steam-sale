// 限時免費：平常要錢、現在 0 元的遊戲和追加內容，以及免費週末。
// 查一輪只要幾個請求，所以除了一天三次的完整更新，「定時檢查」每次也會來看有沒有變動（scripts/gifts.mjs）。
import { HOME } from './config.mjs';
import { crawl, topIds, getItems, parseBase, parsePrice, parseSingle, DATA_BASE, DATA_OPTIONS, DATA_PRICE } from './steam.mjs';

const CUT = 99; // 折扣門檻填 100 會被 Steam 當成沒填，所以填 99，再挑出真的 0 元的
const RANK_PAGES = 3; // 免費週末從熱銷排行前三千名裡找

// 正在送的遊戲與追加內容：{ games, dlc }，每一筆是 { id, g: 基本資料, price, parent: 本體的編號 }。查不到就回傳 null
export async function findGifts(http, opt = {}) {
  const out = {};
  for (const type of ['games', 'dlc']) {
    const list = (out[type] = []);
    const r = await crawl(http, {
      ...opt, cc: HOME, lang: 'tchinese', free: null, cut: CUT, type, data: { ...DATA_BASE, ...DATA_OPTIONS },
      onItem: (it) => {
        const price = parseSingle(it);
        if (it.name && it.visible !== false && price && price.p === 0 && price.o > 0) list.push({ id: it.appid, g: parseBase(it), price, parent: (it.related_items && it.related_items.parent_appid) || 0 });
      },
    });
    if (!r.ok || r.failed) return null;
  }
  return out;
}

// 免費週末：正在進行的記到 week（編號 → 截止時間）
export const weekSpotter = (week, nowSec) => ({ appid, free_weekend: w }) => {
  if (w && w.start_time <= nowSec && w.end_time > nowSec) week.set(appid, w.end_time);
};
// 翻熱銷排行找免費週末，回傳排行（編號）。known＝上次找到的：掉出排行的直接問，才不會時有時無
export async function findWeeks(http, { week, nowSec, known = [], size = 1000, sleep }) {
  const spot = weekSpotter(week, nowSec);
  const rank = await topIds(http, { cc: HOME, pages: RANK_PAGES, size, free: null, data: DATA_PRICE, onItem: spot, ...(sleep ? { sleep } : {}) });
  const rest = known.filter((id) => !week.has(id) && !rank.includes(id));
  if (rest.length) await getItems(http, { cc: HOME, ids: rest, data: DATA_PRICE, onItem: spot });
  return rank;
}

// 這些遊戲裡，哪些已經要錢了
export async function nowPaid(http, ids) {
  const paid = new Set();
  if (ids.length) await getItems(http, { cc: HOME, ids, data: DATA_PRICE, onItem: (it) => { if (parsePrice(it)) paid.add(it.appid); } });
  return paid;
}

// 把現在有哪些限時免費縮成一行字，用來比對有沒有變動
const pairs = (list) => [...list].sort((a, b) => a[0] - b[0]).map((x) => x.join(':')).join(',');
export const signOf = ({ games, dlc }, week, soon) => [pairs(games.map((x) => [x.id, x.price.e])), pairs(dlc.map((x) => [x.id, x.price.e])), pairs(week), [...soon].sort((a, b) => a - b).join(',')].join('|');

// 跟上次更新網站時（state/gifts.json）比，有沒有變動。查不到的話當作沒變，下次再看
export async function giftsChanged(http, { last, now = new Date(), sleep }) {
  if (!last || !last.sign) return false;
  const gifts = await findGifts(http, sleep ? { sleep } : {});
  if (!gifts) return false;
  const week = new Map();
  const rank = await findWeeks(http, { week, nowSec: Math.floor(now / 1000), known: last.week, sleep });
  if (!rank.length) return false;
  const paid = await nowPaid(http, last.soon);
  return signOf(gifts, week, last.soon.filter((id) => !paid.has(id))) !== last.sign;
}
