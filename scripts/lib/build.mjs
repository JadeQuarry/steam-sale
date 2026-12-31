// 把整理好的資料寫成網頁要讀的檔。
//
// 特價的遊戲在大特賣時有七萬多款，全部放一個檔手機會很吃力，所以：
//   on/0、on/1、on/2      特價中遊戲的基本資料（名稱、好評率、封面…），所有地區共用。0＝最熱門的一小批，1＝其餘熱門的，2＝評論很少的
//   sale/地區-0、-1、-2   各地區的特價價格，順序跟上面對應，所以只要記「第幾款」。l＝有史低標籤的（平史低＋新史低），n＝其中的新史低
//   search/a、search/b    搜尋用的所有遊戲（a＝熱門，b＝其餘）
//   cmp/0…1023            一款遊戲在各地區的價格（點進遊戲或看收藏時才讀其中一個檔）
//   info/0…1023           一款遊戲的介紹、語言、截圖
//   rank                  關注排行：今日、本週、本月的名次，附要顯示的遊戲資料（見 rank.mjs）
//   mk/0…127、makers      哪家廠商有哪些遊戲（見 makers.mjs）
//   free                  熱門免費遊戲（照推薦順序排）、限時免費（gift）、快改成付費的（soon）、免費週末（week）、限時送的追加內容（dlc）
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { onSale, lowFlag, NONE, P, O, C, E, SD, BASE, BD } from './prices.mjs';
import { shardOf } from './pack.mjs';
import { F } from './steam.mjs';
import { HOME } from './config.mjs';
import { Makers } from './makers.mjs';
import { boards } from './rank.mjs';

// 簡體字 → 繁體字（一字對一字，只用在搜尋的別名）
const S2T = new Map();
{
  const t = [...readFileSync(new URL('./s2t.txt', import.meta.url), 'utf8').trim()];
  for (let i = 0; i + 1 < t.length; i += 2) S2T.set(t[i], t[i + 1]);
}
export const toTrad = (s) => [...String(s || '')].map((ch) => S2T.get(ch) || ch).join('');
const T2S = new Map([...S2T].map(([a, b]) => [b, a]));
const toSimp = (s) => [...s].map((ch) => T2S.get(ch) || ch).join('');

const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\-–—:：・·!！?？'’"“”()（）~～™®©]+/g, '');
const delta = (list) => list.map((x, k) => x - (k ? list[k - 1] : 0));

// 臺灣慣用譯名（scripts/aliases.txt）：[要比對的英文詞, 是否要整個名稱都一樣, 中文名]
const words = (s) => ` ${String(s || '').normalize('NFKC').toLowerCase().replace(/['’.™®©]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const LOCAL = readFileSync(new URL('../aliases.txt', import.meta.url), 'utf8').split('\n')
  .map((x) => x.match(/^(\^?)([^#=][^=]*?)\s*=\s*(.+?)\s*$/)).filter(Boolean).map((m) => [words(m[2]), !!m[1], m[3]]);
const localNames = (name, en) => {
  const w = [words(name), words(en)];
  return LOCAL.filter(([k, whole]) => w.some((x) => (whole ? x === k : x.includes(k)))).map((x) => x[2]);
};

// 別名：臺灣慣用譯名、簡體名（轉成繁體）、日文名，只留搜尋時幫得上忙的
export function aliasOf(name, en, ja, sc) {
  const have = [norm(name), norm(en)];
  const out = [];
  for (const a of [...localNames(name, en), toTrad(sc), ja]) {
    const k = norm(a);
    if (!k || !/[\u3040-\u30ff\u3400-\u9fff]/.test(k) || have.some((x) => toSimp(x).includes(toSimp(k)))) continue; // 用簡體比，免得「征／徵」這類一對多的字被當成不同
    have.push(k);
    out.push(a);
  }
  return out.join('｜');
}

export async function buildSite({ outDir, games, names, regions, countries, detail, rankAll, rankSale, rankLog = {}, tagNames, meta, nowSec, lim, free = { list: [] }, week = new Map(), soon = [], dlc = [] }) {
  const SHARDS = lim('SHARDS');
  await fs.rm(outDir, { recursive: true, force: true });
  for (const d of ['on', 'sale', 'search', 'cmp', 'info']) await fs.mkdir(path.join(outDir, d), { recursive: true });
  const write = (f, data) => fs.writeFile(path.join(outDir, f), JSON.stringify(data));

  // ── 排名與「熱門」──
  const rank = (id) => rankSale.get(id) ?? rankAll.get(id);
  const isHot = (id, g) => g.r >= lim('HOT_REVIEWS') || (rankAll.get(id) ?? 1e9) < lim('HOT_RANK') || (rankSale.get(id) ?? 1e9) < lim('HOT_RANK');
  // 熱銷排行有名次的照名次，其餘照評論數
  const byHot = (a, b) => {
    const ra = rank(a) ?? 1e9;
    const rb = rank(b) ?? 1e9;
    return ra - rb || games.get(b).r - games.get(a).r || a - b;
  };
  const enOf = (id, g) => {
    const e = names.en.get(id) || '';
    return e && e !== g.n ? e : '';
  };
  const aliasFor = (id, g) => aliasOf(g.n, enOf(id, g), names.ja.get(id), names.sc.get(id));

  // ── 特價清單 ──
  const live = countries.filter((c) => regions.get(c.cc) && regions.get(c.cc).map.size > 0);
  const saleIds = new Set();
  for (const c of live) for (const [id, v] of regions.get(c.cc).map) if (onSale(v, nowSec) && games.has(id)) saleIds.add(id);
  const sorted = [...saleIds].sort(byHot);
  const hot = sorted.filter((id) => isHot(id, games.get(id)));
  const cold = sorted.filter((id) => !isHot(id, games.get(id)));
  const parts = [hot.slice(0, lim('FIRST_CHUNK')), hot.slice(lim('FIRST_CHUNK')), cold];
  for (let k = 0; k < parts.length; k++) {
    const ids = parts[k];
    const gs = ids.map((id) => games.get(id));
    const alias = {};
    ids.forEach((id, j) => {
      const a = aliasFor(id, gs[j]);
      if (a) alias[j] = a;
    });
    await write(`on/${k}.json`, {
      id: ids, n: gs.map((g) => g.n), e: ids.map((id, j) => enOf(id, gs[j]) || 0), a: alias,
      r: gs.map((g) => g.r), q: gs.map((g) => g.q), f: gs.map((g) => g.f), d: gs.map((g) => g.d), i: gs.map((g) => g.i),
    });
  }

  const outCountries = [];
  for (const c of countries) {
    const rg = regions.get(c.cc);
    const st = (meta.region || {})[c.cc] || {};
    if (!rg || !rg.map.size) {
      outCountries.push({ cc: c.cc, ...(c.tag ? { tag: c.tag } : {}), name: c.name, cur: c.cur, ok: false, n: 0, all: 0 });
      continue;
    }
    // 全部都是整數的貨幣（台幣、日圓…）存檔時去掉尾巴兩個 0
    let div = 100;
    for (const v of rg.map.values()) {
      if (v[P] % 100 || v[O] % 100) {
        div = 1;
        break;
      }
    }
    const count = [];
    for (let k = 0; k < parts.length; k++) {
      const x = [], s = [], o = [], pc = [], t = [], g = [], low = [], fresh = [];
      const ends = new Map();
      parts[k].forEach((id, j) => {
        const v = rg.map.get(id);
        if (!onSale(v, nowSec)) return;
        const flag = lowFlag(v);
        if (flag) low.push(x.length);
        if (flag === 2) fresh.push(x.length);
        x.push(j);
        s.push(v[P] / div);
        o.push(v[O] / div);
        pc.push(v[C]);
        if (!ends.has(v[E])) ends.set(v[E], ends.size);
        t.push(ends.get(v[E]));
        g.push(v[SD]);
      });
      count.push(x.length);
      await write(`sale/${c.cc}-${k}.json`, { x: delta(x), s, o, c: pc, E: [...ends.keys()], t, ...(g.some(Boolean) ? { g } : {}), l: low, ...(fresh.length ? { n: fresh } : {}) });
    }
    outCountries.push({ cc: c.cc, ...(c.tag ? { tag: c.tag } : {}), name: c.name, cur: c.cur, ok: true, div: 100 / div, n: count[0] + count[1], all: count[0] + count[1] + count[2], at: st.at || '', ...(st.stale ? { stale: 1 } : {}) });
  }

  // ── 免費遊戲 ──
  const freeList = free.list.map((g) => ({ ...g, f: g.f | F.FREE }));
  const soonOf = new Map(soon.map((x) => [x.id, x]));
  // 快改成付費的多半很冷門，不在上面那份熱門清單裡，但一樣要有自己的遊戲頁、搜尋得到
  const freeAll = [...freeList, ...soon.filter((x) => !freeList.some((g) => g.id === x.id)).map((x) => ({ ...x.g, id: x.id, f: x.g.f | F.FREE }))];
  const freeIds = new Set(freeAll.map((g) => g.id));
  {
    const homeMap = regions.get(HOME) ? regions.get(HOME).map : new Map();
    const brief = (id) => (({ n, r, q, f, i }) => ({ id, n, r, q, f, i }))(games.get(id));
    const early = (a, b) => (a.t || 9e12) - (b.t || 9e12) || b.r - a.r; // 先結束的排前面
    // 限時免費＝臺灣區折到 0 元的；免費週末只列臺灣區有賣的，附上現在的價格
    const gift = [...homeMap].filter(([id, v]) => v[P] === 0 && v[O] > 0 && onSale(v, nowSec) && games.has(id)).map(([id, v]) => ({ ...brief(id), o: v[O] / 100, t: v[E] })).sort(early);
    const trial = [...week].filter(([id]) => homeMap.has(id) && games.has(id)).map(([id, t]) => ({ ...brief(id), s: homeMap.get(id)[onSale(homeMap.get(id), nowSec) ? P : O] / 100, t })).filter((x) => x.s > 0).sort(early);
    const alias = {};
    freeList.forEach((g, j) => {
      const a = aliasFor(g.id, g);
      if (a) alias[j] = a;
    });
    free = {
      id: freeList.map((g) => g.id), n: freeList.map((g) => g.n), e: freeList.map((g) => enOf(g.id, g) || 0), a: alias,
      r: freeList.map((g) => g.r), q: freeList.map((g) => g.q), f: freeList.map((g) => g.f), d: freeList.map((g) => g.d), i: freeList.map((g) => g.i), pl: freeList.map((g) => g.pl),
      gift, week: trial,
      // w＝哪一天開始收費（沒寫清楚就是空的）、u＝公告的編號
      soon: freeAll.filter((g) => soonOf.has(g.id)).map(({ id, n, r, q, f, i }) => ({ id, n, r, q, f, i, w: soonOf.get(id).w, u: soonOf.get(id).u })).sort((a, b) => (a.w || '9') < (b.w || '9') ? -1 : (a.w || '9') > (b.w || '9') ? 1 : b.r - a.r),
      dlc: [...dlc].sort(early),
    };
    await write('free.json', free);
  }

  // ── 搜尋用的清單（含臺灣區現在的價格）──
  const homeMap = regions.get(HOME) ? regions.get(HOME).map : new Map();
  const known = [...games.keys()].filter((id) => !freeIds.has(id) && live.some((c) => regions.get(c.cc).map.has(id))).sort(byHot);
  // 免費遊戲都是最熱門的，放在最前面
  const sets = { a: [...freeIds, ...known.filter((id) => isHot(id, games.get(id)))], b: known.filter((id) => !isHot(id, games.get(id))) };
  const gameOf = new Map(freeAll.map((g) => [g.id, g]));
  for (const id of known) gameOf.set(id, games.get(id));
  for (const [k, ids] of Object.entries(sets)) {
    const gs = ids.map((id) => gameOf.get(id));
    const alias = {};
    ids.forEach((id, j) => {
      const a = aliasFor(id, gs[j]);
      if (a) alias[j] = a;
    });
    const hv = ids.map((id) => (freeIds.has(id) ? null : homeMap.get(id)));
    await write(`search/${k}.json`, {
      id: ids, n: gs.map((g) => g.n), e: ids.map((id, j) => enOf(id, gs[j]) || 0), a: alias,
      r: gs.map((g) => g.r), q: gs.map((g) => g.q), f: gs.map((g) => g.f),
      s: hv.map((v, j) => (v ? (onSale(v, nowSec) ? v[P] : v[O]) / 100 : freeIds.has(ids[j]) ? 0 : -1)), o: hv.map((v) => (onSale(v, nowSec) ? v[O] / 100 : 0)), c: hv.map((v) => (onSale(v, nowSec) ? v[C] : 0)), t: hv.map((v) => (onSale(v, nowSec) ? v[E] : 0)),
    });
  }

  // ── 各地區比價與詳細資料：分成很多小檔 ──
  const divs = outCountries.map((c) => (c.ok ? 100 / c.div : 100));
  const maps = countries.map((c) => (regions.get(c.cc) ? regions.get(c.cc).map : new Map()));
  const cmp = Array.from({ length: SHARDS }, () => ({ E: new Map(), G: {} }));
  const info = Array.from({ length: SHARDS }, () => []);
  let withInfo = 0;
  const makers = new Makers();
  for (const [id, g] of gameOf) {
    const n = shardOf(id, SHARDS);
    const sh = cmp[n];
    const p = freeIds.has(id) ? [] : maps.map((m, k) => {
      const v = m.get(id);
      if (!v) return 0;
      if (!onSale(v, nowSec)) return [v[O] / divs[k]];
      if (!sh.E.has(v[E])) sh.E.set(v[E], sh.E.size);
      return [v[P] / divs[k], v[O] / divs[k], v[C], sh.E.get(v[E])];
    });
    while (p.length && !p[p.length - 1]) p.pop();
    const hv = freeIds.has(id) ? null : homeMap.get(id);
    const row = { n: g.n, r: g.r, q: g.q, f: g.f, d: g.d, i: g.i, h: g.h, p };
    const e = enOf(id, g);
    if (e) row.e = e;
    if (hv && week.has(id)) row.fw = week.get(id); // 免費週末到什麼時候
    if (soonOf.has(id)) row.sp = [soonOf.get(id).w, soonOf.get(id).u]; // 開發者說哪天要改成付費、公告的編號
    if (g.pl) row.pl = g.pl;
    if (g.lr) row.l = [g.lr, g.lq];
    // 臺灣區「這一波特價之前」的最低價、那一天、標籤（0 不標、1 平史低、2 新史低）；不知道（開始記錄時就在特價）就不附
    if (hv && hv[BASE] !== NONE) row.w = [hv[BASE] / 100, hv[BD], onSale(hv, nowSec) ? lowFlag(hv) : 0];
    sh.G[id] = row;
    const d = detail.get(id);
    if (d) {
      info[n].push(`"${id}":${d}`);
      withInfo++;
      const { p: pub = [], v: dev = [] } = JSON.parse(d);
      makers.add(id, g.n, [...pub, ...dev]);
    }
  }
  for (let n = 0; n < SHARDS; n++) {
    await write(`cmp/${n}.json`, { E: [...cmp[n].E.keys()], G: cmp[n].G });
    await fs.writeFile(path.join(outDir, `info/${n}.json`), `{${info[n].join(',')}}`);
  }
  // ── 關注排行 ──
  // 附上要顯示的遊戲資料（特價中的，加上每種排行的前 120 名）：[名稱, 評論數, 好評率, 標示, 封面, 現在價, 原價, 折扣, 截止]
  // 本來就免費的遊戲不列（免費遊戲另外有「免費」頁），後面的往前遞補。平常要錢、限時 0 元的原價不是 0，照樣列。
  // 每天記下來的名次（rankLog）照舊完整記，只在這裡輸出時排除
  const alwaysFree = (id) => freeIds.has(id) || (homeMap.has(id) && homeMap.get(id)[O] === 0);
  const rankOut = boards(rankLog, (_, id) => (gameOf.has(id) && !alwaysFree(id) ? id : 0), lim('RANK_TOP'));
  if (rankOut) {
    const lists = ['d', 'w', 'm'].flatMap((k) => [rankOut[k].now, rankOut[k].prev || []]);
    const keep = new Set(lists.flatMap((l) => l.slice(0, 120)));
    for (const id of lists.flat()) if (onSale(homeMap.get(id), nowSec)) keep.add(id);
    const G = {};
    for (const id of keep) {
      const g = gameOf.get(id);
      const v = freeIds.has(id) ? null : homeMap.get(id);
      const cut = onSale(v, nowSec);
      const flag = cut ? lowFlag(v) : 0;
      G[id] = [g.n, g.r, g.q, g.f, g.i, v ? (cut ? v[P] : v[O]) / 100 : freeIds.has(id) ? 0 : -1, v ? v[O] / 100 : 0, cut ? v[C] : 0, cut ? v[E] : 0, ...(flag ? [flag] : [])]; // 最後一欄：史低標籤，有才附
    }
    for (const k of ['d', 'w', 'm']) for (const f of ['now', 'prev']) if (rankOut[k][f]) rankOut[k][f] = rankOut[k][f].filter((id) => keep.has(id));
    await write('rank.json', { ...rankOut, G });
  }
  const MK = lim('MAKER_SHARDS');
  await makers.write(outDir, MK);
  if (tagNames) await write('tags.json', tagNames);

  // 大特賣：多數特價在同一個時間結束時，在清單上方提醒
  let bulk = null;
  {
    const ends = new Map();
    let n = 0;
    for (const v of homeMap.values()) {
      if (!onSale(v, nowSec)) continue;
      n++;
      if (v[E]) ends.set(v[E], (ends.get(v[E]) || 0) + 1);
    }
    const top = [...ends].sort((a, b) => b[1] - a[1])[0];
    if (top && n >= lim('BULK_MIN') && top[1] >= n / 2) bulk = { end: top[0], n: top[1] };
  }

  const out = {
    v: 1, updated: meta.at, built: new Date(nowSec * 1000).toISOString(), since: meta.since,
    rates: meta.rates, ratesDate: meta.ratesDate, countries: outCountries, home: HOME, shards: SHARDS, mk: MK, rank: rankOut ? rankOut.day : '',
    hotReviews: lim('HOT_REVIEWS'), on: parts.map((x) => x.length), search: { a: sets.a.length, b: sets.b.length },
    games: gameOf.size, withInfo, bulk, free: { n: freeList.length, gifts: free.gift.length, soon: free.soon.length, weeks: free.week.length, dlc: free.dlc.length, good: lim('FREE_GOOD') }, notes: meta.notes || [],
  };
  await write('meta.json', out);
  return out;
}
export { F, norm };
