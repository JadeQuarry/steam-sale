// 熱門免費遊戲：從台灣區兩萬多款免費遊戲裡挑出最熱門的幾百款；順便找出「平常要錢、現在 0 元」的限時免費。
import { HOME } from './config.mjs';
import { crawl, topIds, parseBase, parsePrice, getPlayers, getTopPlayed, DATA_BASE } from './steam.mjs';

// 熱門程度：看現在幾個人在玩，再參考累積評論數（人數算兩倍重）。都取對數，免得第一名把其他遊戲壓扁
export const heat = (g) => 2 * Math.log10((g.pl || 0) + 10) + Math.log10(g.r + 10);
// 推薦的順序：好評率達標的排前面，彼此之間好評率每多 20 個百分點，約等於在線人數多 3 倍；沒達標的接在後面
export function byRecommend(good) {
  const s = (g) => heat(g) + (g.q >= good ? 100 + (g.q - good) / 20 : 0);
  return (a, b) => s(b) - s(a) || b.r - a.r || a.id - b.id;
}

// 回傳 { list, gifts }；抓不到就回傳 null，由呼叫的人沿用上次的。last＝上次的在線人數（編號 → 人數）
export async function fetchFree(http, { crawlOpt = {}, sleep, expired, lim, last = new Map(), log = () => {} }) {
  const all = new Map();
  const gifts = new Map();
  const r = await crawl(http, {
    ...crawlOpt, cc: HOME, lang: 'tchinese', free: true, data: DATA_BASE, expired,
    onItem: (it) => {
      if (!it.name || it.visible === false) return;
      const price = parsePrice(it);
      // Steam 有個「暫時免費」的標記，但有的遊戲標了、商店頁卻還是要付錢。所以只看價格：付費的買法還在、而且不是 0 元，就不算免費
      if (price && price.o > 0 && price.p === 0) gifts.set(it.appid, { o: price.o, e: price.e, g: parseBase(it) });
      else if (it.is_free_temporarily) {
        if (!price) gifts.set(it.appid, { o: 0, e: 0, g: parseBase(it) });
      } else all.set(it.appid, parseBase(it));
    },
  });
  if (!r.ok || r.got < r.total * 0.5) return null;

  // 先用熱銷排行、評論數、在線人數前一百名圈出候選，再逐一查現在幾個人在玩（兩萬多款全查太久）
  const pool = lim('FREE_POOL');
  const rank = (await topIds(http, { cc: HOME, pages: 1, size: lim('PAGE_SIZE'), free: true, ...(sleep ? { sleep } : {}) })).filter((id) => all.has(id)).slice(0, pool);
  const loved = [...all.keys()].sort((a, b) => all.get(b).r - all.get(a).r || a - b).slice(0, pool);
  const top = await getTopPlayed(http);
  const pick = new Set([...rank, ...loved, ...[...top.keys()].filter((id) => all.has(id))]);
  const players = await getPlayers(http, [...pick].filter((id) => !top.has(id)), { expired });
  let missing = 0;
  const list = [...pick].map((id) => {
    const now = top.get(id) ?? players.get(id);
    if (now === undefined) missing++;
    return { id, ...all.get(id), pl: now ?? last.get(id) ?? 0 };
  }).sort((a, b) => heat(b) - heat(a) || a.id - b.id).slice(0, lim('FREE_KEEP')).sort(byRecommend(lim('FREE_GOOD')));
  log(`  免費遊戲 ${r.got} 款，候選 ${pick.size} 款${missing ? `（${missing} 款查不到在線人數）` : ''}，選出 ${list.length} 款；限時免費 ${gifts.size} 款`);
  return { list, gifts: [...gifts].map(([id, x]) => ({ id, o: x.o, e: x.e, g: x.g })) };
}
