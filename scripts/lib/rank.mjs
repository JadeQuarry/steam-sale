// 關注排行：把官方商店每天的人氣順序記下來，算出今日、本週、本月的排行。SSShop 與 SSShop PC 用同一份程式，改的時候兩邊都要改。
//
// 紀錄（state/rank.json）：{ days: { '2026-12-27': { 來源: [編號, …照名次] } } }，一天一筆，同一天更新好幾次的話以最後一次為準。
// 輸出：{ d|w|m: { now: [遊戲…照名次], prev: [上一期的…]｜null, days: 用了幾天的資料 } }
//   d 今日（最新的一天，跟前一天比）　w 本週（最近 7 天，跟再前面 7 天比）　m 本月（最近 30 天，跟再前面 30 天比）
//
// 算分：一個來源的第 1 名得 1/(1+10)、第 2 名 1/(2+10)……越後面差距越小；各來源各天加起來再除以天數。
// 沒有用到銷售數字（官方沒有公布），所以這是「人氣順序的平均」，不是銷量。
const DAY = 86400000;
const PERIODS = { d: 1, w: 7, m: 30 };
export const KEEP_DAYS = 61;

// 臺灣時間的今天
export const dayOf = (now) => new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
const shift = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);

// 記下今天的名次。這次沒讀到的來源沿用最近三天內的，免得只剩一個來源時整個排行亂跳
export function record(hist, day, lists) {
  const days = (hist.days ||= {});
  const today = (days[day] ||= {});
  for (const [src, ids] of Object.entries(lists)) {
    if (ids && ids.length) today[src] = ids;
    else if (!today[src]) {
      const old = [1, 2, 3].map((n) => days[shift(day, -n)]).find((x) => x && x[src]);
      if (old) today[src] = old[src];
    }
  }
  if (!Object.keys(today).length) delete days[day];
  for (const d of Object.keys(days)) if (d <= shift(day, -KEEP_DAYS) || d > day) delete days[d];
  return hist;
}

// from～to（含）這幾天的排行。keyOf(來源, 編號) → 遊戲代碼，沒有的回傳空的
function order(days, from, to, keyOf) {
  const used = Object.keys(days).filter((d) => d >= from && d <= to);
  const score = new Map();
  for (const d of used) {
    for (const [src, ids] of Object.entries(days[d])) {
      const seen = new Set();
      ids.forEach((id, i) => {
        const key = keyOf(src, id);
        if (!key || seen.has(key)) return; // 同一款的不同版本只算名次最好的那個
        seen.add(key);
        score.set(key, (score.get(key) || 0) + 1 / (i + 11));
      });
    }
  }
  return { n: used.length, keys: [...score].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k) };
}

export function boards(hist, keyOf, size = 400) {
  const days = hist.days || {};
  const last = Object.keys(days).sort().pop();
  if (!last) return null;
  const out = {};
  for (const [k, len] of Object.entries(PERIODS)) {
    const now = order(days, shift(last, 1 - len), last, keyOf);
    const prev = order(days, shift(last, 1 - 2 * len), shift(last, -len), keyOf);
    out[k] = { now: now.keys.slice(0, size), prev: prev.n ? prev.keys.slice(0, size) : null, days: now.n };
  }
  return { day: last, ...out };
}
