// 熱門免費遊戲：從臺灣區兩萬多款免費遊戲裡挑出最熱門的幾百款。
import { HOME } from './config.mjs';
import { crawl, topIds, getItems, parseBase, parsePrice, getPlayers, getTopPlayed, DATA_BASE } from './steam.mjs';

// 熱門程度：看現在幾個人在玩，再參考累積評論數（人數算兩倍重）。都取對數，免得第一名把其他遊戲壓扁
export const heat = (g) => 2 * Math.log10((g.pl || 0) + 10) + Math.log10(g.r + 10);
// 推薦的順序：好評率達標的排前面，彼此之間好評率每多 20 個百分點，約等於在線人數多 3 倍；沒達標的接在後面
export function byRecommend(good) {
  const s = (g) => heat(g) + (g.q >= good ? 100 + (g.q - good) / 20 : 0);
  return (a, b) => s(b) - s(a) || b.r - a.r || a.id - b.id;
}

// 回傳 { list, sold, all }；all＝全部沒有標價的免費遊戲（編號 → 基本資料）。抓不到就回傳 null，由呼叫的人沿用上次的。last＝上次的在線人數（編號 → 人數）
// sold＝混在免費遊戲裡、其實有標價的：正在限時免費的（現在 0 元），以及戰地風雲 6 這種本體要錢的。它們不在付費清單裡，所以要另外查價格
export async function fetchFree(http, { crawlOpt = {}, sleep, expired, lim, last = new Map(), log = () => {} }) {
  const all = new Map();
  const sold = new Map();
  const r = await crawl(http, {
    ...crawlOpt, cc: HOME, lang: 'tchinese', free: true, data: DATA_BASE, expired,
    onItem: (it) => {
      if (!it.name || it.visible === false) return;
      (parsePrice(it) ? sold : all).set(it.appid, parseBase(it)); // 只看有沒有標價；Steam 的「免費」「暫時免費」標記不可靠
    },
  });
  if (!r.ok || r.got < r.total * 0.5) return null;

  // Steam 的免費查詢會漏掉少數幾款（例如絕地要塞 2），在線人數前一百名裡沒出現過的再查一次
  const top = await getTopPlayed(http);
  const lost = [...top.keys()].filter((id) => !all.has(id));
  if (lost.length) {
    await getItems(http, {
      cc: HOME, lang: 'tchinese', ids: lost, data: DATA_BASE, expired,
      onItem: (it) => {
        const listed = it.name && it.type === 0 && it.visible !== false && !it.unlisted && !it.is_coming_soon;
        if (listed && it.is_free && !parsePrice(it)) all.set(it.appid, parseBase(it));
      },
    });
  }

  // 先用熱銷排行、評論數、在線人數前一百名圈出候選，再逐一查現在幾個人在玩（兩萬多款全查太久）
  const pool = lim('FREE_POOL');
  const rank = (await topIds(http, { cc: HOME, pages: 1, size: lim('PAGE_SIZE'), free: true, ...(sleep ? { sleep } : {}) })).filter((id) => all.has(id)).slice(0, pool);
  const loved = [...all.keys()].sort((a, b) => all.get(b).r - all.get(a).r || a - b).slice(0, pool);
  const pick = new Set([...rank, ...loved, ...[...top.keys()].filter((id) => all.has(id))]);
  const players = await getPlayers(http, [...pick].filter((id) => !top.has(id)), { expired });
  let missing = 0;
  const list = [...pick].map((id) => {
    const now = top.get(id) ?? players.get(id);
    if (now === undefined) missing++;
    return { id, ...all.get(id), pl: now ?? last.get(id) ?? 0 };
  }).sort((a, b) => heat(b) - heat(a) || a.id - b.id).slice(0, lim('FREE_KEEP')).sort(byRecommend(lim('FREE_GOOD')));
  log(`  免費遊戲 ${r.got} 款，候選 ${pick.size} 款${missing ? `（${missing} 款查不到在線人數）` : ''}，選出 ${list.length} 款；其實有標價的 ${sold.size} 款`);
  return { list, sold: [...sold].map(([id, g]) => ({ id, g })), all };
}
