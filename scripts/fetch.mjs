#!/usr/bin/env node
// 主程式：向 Steam 抓各地區的特價 → 換算匯率 → 累積最低價 → 產生網頁要讀的資料檔。
// 用法：node scripts/fetch.mjs      （GitHub Actions 每天會自動執行三次）
// 環境變數 ONLY=gifts：只更新限時免費，價格都沿用上次的（平常「定時檢查」發現有變動時用）
//
// 三個資料夾：
//   state/      一定要留住的紀錄（從哪天開始追蹤、臺灣區的最低價），存在 repository 的 state 分支
//   cache/      可以重抓的東西（遊戲基本資料、詳細資料、各地區價格），存在 GitHub 的快取；不見了下次會自動重抓
//   site/data/  產生出來給網頁讀的檔
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { COUNTRIES, DATA_VERSION, HOME, HOST_LIMITS, USER_AGENT, limit } from './lib/config.mjs';
import { createHttp } from './lib/http.mjs';
import { getRates } from './lib/rates.mjs';
import { record, dayOf as rankDay } from './lib/rank.mjs';
import { crawl, topIds, weeklyTop, getItems, getTagNames, parseBase, parseDetail, parsePrice, parseSingle, DATA_PRICE, DATA_OPTIONS, DATA_BASE, DATA_FULL, F } from './lib/steam.mjs';
import { Region, onSale, P, O, C } from './lib/prices.mjs';
import { buildSite } from './lib/build.mjs';
import { fetchFree } from './lib/free.mjs';
import { findGifts, findWeeks, nowPaid, weekSpotter, signOf } from './lib/gifts.mjs';
import { findSoon } from './lib/soon.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}
async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data));
}
const num = (n) => Number(n).toLocaleString('en-US');

export async function run({ http, stateDir, cacheDir, outDir, now = new Date(), log = console.log, env = process.env, sleep, countries = COUNTRIES } = {}) {
  const lim = (k) => limit(k, env);
  const nowSec = Math.floor(now.getTime() / 1000);
  const today = Math.floor(nowSec / 86400);
  const S = (f) => path.join(stateDir, f);
  const K = (f) => path.join(cacheDir, f);
  const t0 = Date.now();
  const expired = () => Date.now() - t0 > lim('FETCH_MINUTES') * 60000;
  const notes = [];
  const warn = (m) => {
    notes.push(m);
    log('⚠ ' + m);
  };
  const crawlOpt = { size: lim('PAGE_SIZE'), step: lim('PAGE_STEP'), ...(sleep ? { sleep } : {}) };
  const detailOpt = { shots: lim('MAX_SHOTS'), videos: lim('MAX_VIDEOS'), tags: lim('MAX_TAGS') };

  // ── 讀取上次留下的紀錄 ──
  for (const dir of [stateDir, cacheDir]) {
    const { v } = await readJson(path.join(dir, 'version.json'), {});
    if (v !== DATA_VERSION) await fs.rm(dir, { recursive: true, force: true });
  }
  const meta = await readJson(S('meta.json'), {});
  meta.since ||= now.toISOString().slice(0, 10);
  meta.sinceDay = Math.floor(Date.parse(meta.since + 'T00:00:00Z') / 86400000);
  meta.region ||= {};
  const base = await readJson(K('base.json'), null);
  const games = new Map(base ? base.map((g) => [g.id, g]) : []);
  for (const g of games.values()) delete g.id;
  const nameRaw = await readJson(K('names.json'), {});
  const names = {};
  for (const k of ['en', 'ja', 'sc']) names[k] = new Map(Object.entries(nameRaw[k] || {}).map(([id, n]) => [Number(id), n]));
  const detail = new Map();
  try {
    for (const line of (await fs.readFile(K('detail.txt'), 'utf8')).split('\n')) {
      const t = line.indexOf('\t');
      if (t > 0) detail.set(Number(line.slice(0, t)), line.slice(t + 1));
    }
  } catch {
    /* 還沒有快取 */
  }
  const regions = new Map();
  for (const c of countries) {
    const rg = new Region(c.cc);
    rg.load(await readJson(K(`price-${c.cc}.json`), null));
    regions.set(c.cc, rg);
    if (!rg.map.size) delete (meta.region[c.cc] ||= {}).full; // 快取不見了：定價也要重抓
  }
  regions.get(HOME).loadLows(await readJson(S(`low-${HOME}.json`), null));
  log(`上次的紀錄：遊戲 ${num(games.size)} 款、詳細資料 ${num(detail.size)} 款，從 ${meta.since} 開始追蹤`);

  // 上次發現「有標價、卻被 Steam 歸在免費」的遊戲（見 lib/free.mjs）：付費清單裡看不到它們，但不是下架
  const lastFree = await readJson(K('free.json'), null);
  const odd = new Set(((lastFree && lastFree.sold) || []).map((x) => x.id));
  // 上次更新網站時有哪些限時免費（「定時檢查」拿它比對有沒有變動）
  const lastGifts = await readJson(S('gifts.json'), { week: [], soon: [] });
  // 免費週末：平常要錢、這幾天可以免費玩（編號 → 截止時間）。翻臺灣區的清單和熱銷排行時順便記下來
  const week = new Map();
  const spotWeek = weekSpotter(week, nowSec);

  // 只更新限時免費：其他都沿用快取。沒有快取可用就照常完整更新
  const light = env.ONLY === 'gifts' && games.size > 0 && detail.size > 0 && regions.get(HOME).map.size > 0 && !!meta.at;

  // ── 1. 匯率 ──
  if (!light) {
    const rr = await getRates(http, [...new Set(countries.map((c) => c.cur))]);
    if (rr) {
      meta.rates = rr.rates;
      meta.ratesDate = rr.date;
    } else if (meta.rates) warn('匯率來源暫時連不上，沿用上次的匯率');
    else throw new Error('拿不到匯率，而且沒有上次的匯率可用');
  }

  // ── 2. 臺灣區：名稱、好評率、語言、價格 ──
  const setBase = (it, extra = 0) => {
    if (!it.name || it.visible === false) return false;
    const g = parseBase(it);
    g.f |= extra;
    games.set(it.appid, g);
    return true;
  };
  const setDetail = (it) => detail.set(it.appid, JSON.stringify(parseDetail(it, detailOpt)));
  // 抓一個地區。full＝連沒特價的一起；回傳是否成功
  const nameKey = { english: 'en', japanese: 'ja', schinese: 'sc' };
  async function fetchRegion(c, { full, data, onItem }) {
    const rg = regions.get(c.cc);
    const st = (meta.region[c.cc] ||= {});
    const fresh = [];
    const packs = []; // 最划算的買法是組合包的遊戲，要另外查單買的價格
    let bad = '';
    const key = nameKey[c.lang];
    const r = await crawl(http, {
      ...crawlOpt, cc: c.cc, lang: c.lang || 'english', discounted: !full, data, expired,
      lines: data === DATA_FULL ? 3 : 4,
      onItem: (it) => {
        const price = parsePrice(it);
        if (price && price.p > 0 && !c.sign.test(price.text)) bad ||= price.text;
        if (price && price.pack) packs.push(it.appid);
        else fresh.push([it.appid, price]);
        if (key && it.name) names[key].set(it.appid, String(it.name).trim());
        if (onItem) onItem(it);
      },
    });
    if (!r.ok) return { ...r, why: '連不上' };
    if (bad) return { ...r, ok: false, why: `幣別跟預期的不一樣（${bad}）` };
    // 逐一查單買價，回傳 編號 → 價格（買不到是 null）。沒查到的不會出現在結果裡
    const single = async (ids) => {
      const got = new Map();
      if (ids.length) await getItems(http, { cc: c.cc, lang: c.lang || 'english', ids, size: 50, data: DATA_OPTIONS, expired, onItem: (it) => got.set(it.appid, parseSingle(it)) });
      return got;
    };
    // 沒查到單買價的就先沿用上次的，寧可晚一點更新，也不拿組合包的價格充數
    const singles = await single(packs);
    fresh.push(...singles);
    if (singles.size < packs.length) log(`  ${c.name}：${num(packs.length - singles.size)} 款的單買價沒查到，先沿用上次的`);
    for (const [id, price] of fresh) if (price) rg.put(id, price, today);
    // 這次沒出現的：特價結束、下架，或只是剛好漏掉
    let doubt = [];
    if (full && r.complete) {
      const gone = rg.prune(new Set([...odd, ...packs, ...fresh.filter((x) => x[1]).map((x) => x[0])]));
      st.full = today;
      if (gone) log(`  ${c.name}：${num(gone)} 款已下架或買不到`);
    } else doubt = rg.sweep(r.seen, nowSec, r.complete);
    if (doubt.length) {
      const check = doubt.slice(0, c.cc === HOME ? lim('ITEM_LOOKUPS') : Math.floor(lim('ITEM_LOOKUPS') / 10));
      const answered = await single(check);
      for (const [id, price] of answered) price ? rg.put(id, price, today) : rg.map.delete(id);
      // 查不到的就當作特價已經結束
      for (const id of doubt) if (!answered.has(id) && rg.map.has(id)) rg.endSale(rg.map.get(id));
    }
    rg.first = false;
    st.at = now.toISOString();
    delete st.stale;
    const n = [...rg.map.values()].filter((v) => onSale(v, nowSec)).length;
    log(`  ${c.name} ${c.cc}：${full ? '全部' : '特價'} ${num(r.got)}／${num(r.total)}${r.failed ? `（${r.failed} 頁沒抓到）` : ''}，特價中 ${num(n)} 款${packs.length ? `（${num(packs.length)} 款另查單買價）` : ''}`);
    return r;
  }

  const home = countries.find((c) => c.cc === HOME);
  const homeFull = !light && (!games.size || !detail.size || today - (meta.region[HOME]?.full ?? -99) >= lim('FULL_DAYS'));
  if (light) log('── 只更新限時免費，價格沿用上次的 ──');
  else {
    log(`── 臺灣區（${homeFull ? '全部遊戲＋詳細資料' : '只抓特價中的'}）──`);
    const touched = new Set();
    const hr = await fetchRegion(home, {
      full: homeFull, data: homeFull ? DATA_FULL : DATA_BASE,
      onItem: (it) => {
        if (!setBase(it)) return;
        spotWeek(it);
        touched.add(it.appid);
        if (homeFull) setDetail(it);
      },
    });
    if (!hr.ok) throw new Error(`臺灣區抓取失敗：${hr.why}`);
    if (hr.got < hr.total * 0.5) throw new Error(`臺灣區只抓到 ${hr.got}／${hr.total} 款，這次先不更新`);
    if (homeFull && hr.complete) {
      // 已經下架的（而且別的地區也沒有）從名單移除
      for (const [id, g] of games) if (!touched.has(id) && !odd.has(id) && !(g.f & F.NOTW)) (games.delete(id), detail.delete(id));
    }
  }

  // 熱銷排行（清單的預設排序）
  const rankSale = new Map();
  const rankAll = new Map();
  (await topIds(http, { cc: HOME, pages: lim('RANK_PAGES'), size: lim('PAGE_SIZE'), discounted: true, ...(sleep ? { sleep } : {}) })).forEach((id, k) => rankSale.set(id, k));
  (await findWeeks(http, { week, nowSec, known: lastGifts.week, size: lim('PAGE_SIZE'), sleep })).forEach((id, k) => rankAll.set(id, k));
  if (!rankSale.size) warn('熱銷排行這次沒抓到，清單改用評論數排序');

  // 關注排行：記下臺灣區今天的熱銷名次。第一次執行時，用官方的每週熱銷補過去幾週，本週、本月的排行才不用從零累積
  const rankLog = await readJson(S('rank.json'), {});
  record(rankLog, rankDay(now), { tw: [...rankAll.keys()].slice(0, lim('RANK_TOP')) });
  if (!rankLog.seeded && rankLog.days && Object.keys(rankLog.days).length) {
    let from;
    let weeks = 0;
    for (let i = 0; i < lim('RANK_SEED_WEEKS'); i++) {
      const w = await weeklyTop(http, { cc: HOME, from });
      if (!w || !w.ids.length || (from && w.from !== from)) break;
      for (let d = 0; d < 7; d++) {
        const day = new Date((w.from + d * 86400) * 1000).toISOString().slice(0, 10);
        if (day < rankDay(now)) rankLog.days[day] ||= { tw: w.ids };
      }
      from = w.from - 7 * 86400;
      weeks++;
    }
    if (weeks) rankLog.seeded = weeks;
    record(rankLog, rankDay(now), {}); // 把太舊的刪掉
    log(`關注排行：用官方每週熱銷補了 ${weeks} 週`);
  }

  if (!light) {
    // ── 3. 其他地區 ──
    log('── 其他地區 ──');
    const others = countries.filter((c) => c.cc !== HOME);
    // 沒特價的定價：還沒抓過的地區這次就抓齊，之後每次輪流更新幾個。
    // 最久沒更新的先，同樣久的話美國（英文名）與日本（日文名）優先
    const prefer = (c) => (c.cc === 'US' ? 0 : c.cc === 'JP' ? 1 : c.cc === 'CN' ? 2 : 3);
    const lastFull = (c) => meta.region[c.cc]?.full ?? 0;
    others.sort((a, b) => lastFull(a) - lastFull(b) || prefer(a) - prefer(b));
    const fullSet = new Set(others.filter((c, k) => k < lim('FULL_PER_RUN') || !lastFull(c)).map((c) => c.cc));
    const stuck = [];
    for (const c of others) {
      const r = expired() ? { ok: false, why: '這次時間不夠' } : await fetchRegion(c, { full: fullSet.has(c.cc), data: DATA_PRICE });
      if (r.ok) continue;
      stuck.push(c.name);
      (meta.region[c.cc] ||= {}).stale = 1;
      log(`  ${c.name} ${c.cc}：${r.why}，沿用上次的資料`);
    }
    if (stuck.length) warn(`這次沒更新到：${stuck.join('、')}（沿用上次的價格）`);

    // ── 4. 補資料：臺灣沒賣、但別區在特價的遊戲；以及還沒有詳細資料的新遊戲 ──
    let left = lim('ITEM_LOOKUPS');
    const unknown = new Map(); // 地區 → 編號
    const asked = new Set();
    for (const c of others) {
      for (const [id, v] of regions.get(c.cc).map) {
        if (games.has(id) || asked.has(id) || !onSale(v, nowSec)) continue;
        asked.add(id);
        if (!unknown.has(c.cc)) unknown.set(c.cc, []);
        unknown.get(c.cc).push(id);
      }
    }
    let added = 0;
    for (const [cc, ids] of unknown) {
      const part = ids.slice(0, Math.max(0, left));
      left -= part.length;
      if (part.length) await getItems(http, { cc, lang: 'tchinese', ids: part, data: DATA_FULL, expired, onItem: (it) => { if (setBase(it, F.NOTW)) { setDetail(it); added++; } } });
    }
    const noDetail = [...games.keys()].filter((id) => !detail.has(id)).sort((a, b) => games.get(b).r - games.get(a).r).slice(0, Math.max(0, left));
    if (noDetail.length) await getItems(http, { cc: HOME, lang: 'tchinese', ids: noDetail, data: DATA_FULL, expired, onItem: (it) => { if (it.basic_info) setDetail(it); } });
    if (added || noDetail.length) log(`補資料：臺灣區沒賣的 ${num(added)} 款、新遊戲的詳細資料 ${num(noDetail.length)} 款`);
  }

  // ── 5. 免費遊戲（放在價格都抓完之後：在線人數要查很多次，萬一被限速也不影響價格） ──
  log('── 免費遊戲 ──');
  let gifts = await findGifts(http, crawlOpt);
  if (!gifts && light) throw new Error('查不到限時免費，這次先不更新');
  if (!gifts) {
    warn('限時免費這次沒更新到');
    gifts = { games: [], dlc: [] };
  }
  let free = lastFree;
  if (!light) {
    free = expired() ? null : await fetchFree(http, { crawlOpt, sleep, expired, lim, log, last: new Map(((lastFree && lastFree.list) || []).map((x) => [x.id, x.pl])) });
    if (!free) warn(`免費遊戲這次沒更新到${lastFree ? '，沿用上次的' : ''}`);
  }
  // 快改成付費的：完整更新時讀公告找，平常只看上次找到的有沒有已經開始收費
  let soon = await readJson(S('soon.json'), {});
  let newsAt = null;
  if (free && free.all) {
    const got = await findSoon(http, { all: free.all, last: { hits: soon, at: await readJson(K('news.json'), {}) }, nowSec, lim, expired, log });
    soon = got.hits;
    newsAt = got.at;
  } else for (const id of await nowPaid(http, Object.keys(soon).map(Number))) delete soon[id];
  const { all: _all, ...kept } = free || lastFree || {};
  free = { list: [], sold: [], ...kept };
  const freeIds = new Set(free.list.map((x) => x.id));
  const giftIds = new Set(gifts.games.map((x) => x.id));
  for (const x of gifts.games) if (!free.sold.some((y) => y.id === x.id)) free.sold.push({ id: x.id, g: x.g });
  const sold = free.sold.map((x) => x.id);
  for (const x of free.sold) games.set(x.id, x.g);
  // 只更新限時免費時，只要查正在送的，和提早收回的（記錄上還是 0 元、其實已經不送了）
  const ask = light ? [...giftIds, ...[...regions.get(HOME).map].filter(([id, v]) => v[P] === 0 && v[O] > 0 && onSale(v, nowSec) && !giftIds.has(id)).map((x) => x[0])] : sold;
  for (const c of ask.length ? countries : []) {
    const rg = regions.get(c.cc);
    if (!rg.map.size) continue;
    rg.first = !lastFree; // 第一次查到它們：不知道特價是哪天開始的
    await getItems(http, { cc: c.cc, lang: c.lang || 'english', ids: ask, size: 50, data: DATA_OPTIONS, expired, onItem: (it) => { const price = parseSingle(it); price ? rg.put(it.appid, price, today) : rg.map.delete(it.appid); } });
    rg.first = false;
  }
  // 特價的熱銷排行也沒有它們：照全部遊戲的熱銷排行，插回該在的位置
  for (const id of rankSale.size ? sold : []) if (rankAll.has(id)) rankSale.set(id, [...rankSale.keys()].filter((x) => rankAll.get(x) < rankAll.get(id)).length - 0.5);
  {
    const all = [...new Set([...freeIds, ...Object.keys(soon).map(Number), ...sold])];
    // 遊戲頁的詳細資料、搜尋用的外文名稱：缺的才補；臺灣區整批更新時一起重抓
    const need = all.filter((id) => homeFull || !detail.has(id));
    if (need.length) await getItems(http, { cc: HOME, lang: 'tchinese', ids: need, data: DATA_FULL, expired, onItem: (it) => { if (it.basic_info) setDetail(it); } });
    for (const [lang, k] of Object.entries(nameKey)) {
      const ids = all.filter((id) => !names[k].has(id));
      if (ids.length) await getItems(http, { cc: HOME, lang, ids, data: DATA_PRICE, expired, onItem: (it) => { if (it.name) names[k].set(it.appid, String(it.name).trim()); } });
    }
  }

  // 限時送的追加內容：附上本體的名稱
  const nameOf = new Map([...games, ...free.list.map((x) => [x.id, x])].map(([id, g]) => [id, g]));
  const orphan = [...new Set(gifts.dlc.map((x) => x.parent))].filter((id) => id && !nameOf.has(id));
  if (orphan.length) await getItems(http, { cc: HOME, lang: 'tchinese', ids: orphan, data: DATA_BASE, onItem: (it) => { if (it.name) nameOf.set(it.appid, parseBase(it)); } });
  const dlc = gifts.dlc.map(({ id, g, price, parent }) => ({ id, n: g.n, i: g.i, f: g.f | ((nameOf.get(parent) || { f: 0 }).f & F.ADULT), o: price.o / 100, t: price.e, pid: parent, pn: (nameOf.get(parent) || { n: '' }).n }));

  const tagNames = (!light && (await getTagNames(http))) || (await readJson(K('tags.json'), null));
  if (!tagNames) warn('標籤的中文名稱這次沒抓到');

  // ── 6. 產生網頁資料 ──
  if (!light) {
    meta.notes = notes;
    meta.at = now.toISOString(); // 價格是什麼時候抓的
  }
  const site = await buildSite({ outDir, games, names, regions, countries, detail, rankAll, rankSale, rankLog, tagNames, meta, nowSec, today, lim, free, week, dlc, soon: Object.entries(soon).map(([id, x]) => ({ id: Number(id), ...x })) });
  log(`── 完成 ── 遊戲 ${num(site.games)} 款（有詳細資料 ${num(site.withInfo)}），特價清單 熱門 ${num(site.on[0] + site.on[1])}＋其餘 ${num(site.on[2])}；免費 ${num(site.free.n)}（限時免費 ${site.free.gifts}、快改成付費 ${site.free.soon}、免費週末 ${site.free.weeks}、追加內容 ${site.free.dlc}）`);

  // ── 7. 存檔，下次接著用 ──
  const { sinceDay: _d, ...keep } = meta;
  await writeJson(S('version.json'), { v: DATA_VERSION });
  await writeJson(S('meta.json'), keep);
  await writeJson(S(`low-${HOME}.json`), regions.get(HOME).dumpLows());
  const soonIds = Object.keys(soon).map(Number);
  await writeJson(S('soon.json'), soon);
  await writeJson(S('rank.json'), rankLog);
  await writeJson(S('gifts.json'), { sign: signOf(gifts, week, soonIds), week: [...week.keys()], soon: soonIds });
  if (light) return site; // 快取裡的價格沒有重抓，不用存
  await writeJson(K('version.json'), { v: DATA_VERSION });
  await writeJson(K('base.json'), [...games].map(([id, g]) => ({ id, ...g })));
  await writeJson(K('names.json'), Object.fromEntries(Object.entries(names).map(([k, m]) => [k, Object.fromEntries(m)])));
  if (tagNames) await writeJson(K('tags.json'), tagNames);
  await writeJson(K('free.json'), free);
  if (newsAt) await writeJson(K('news.json'), newsAt);
  for (const id of detail.keys()) if (!games.has(id) && !freeIds.has(id) && !soon[id]) detail.delete(id); // 已經不列的免費遊戲
  for (const c of countries) if (regions.get(c.cc).map.size) await writeJson(K(`price-${c.cc}.json`), regions.get(c.cc).dump());
  await fs.mkdir(cacheDir, { recursive: true });
  const fh = await fs.open(K('detail.txt'), 'w');
  let buf = [];
  for (const [id, d] of detail) {
    buf.push(`${id}\t${d}\n`);
    if (buf.length >= 5000) {
      await fh.write(buf.join(''));
      buf = [];
    }
  }
  await fh.write(buf.join(''));
  await fh.close();
  return site;
}

// 摘要：給 GitHub Actions 的結果頁看
function summary(site, http) {
  const rows = site.countries.map((c) => `| ${c.name} ${c.cc} | ${c.ok ? num(c.n) : '—'} | ${c.ok ? num(c.all) : '—'} | ${c.ok ? (c.stale ? '沿用上次' : '已更新') : '沒有資料'} |`);
  const hosts = Object.entries(http.stats).map(([h, s]) => `- ${h}：成功 ${s.ok}、失敗 ${s.fail}、重試 ${s.retry}、被擋 ${s.blocks}`);
  return ['## Steam 特價更新結果', '', `遊戲 ${num(site.games)} 款，匯率日期 ${site.ratesDate}`, '', '| 地區 | 特價（熱門） | 特價（全部） | 狀態 |', '|---|---:|---:|---|', ...rows, '', ...hosts, '', ...site.notes.map((n) => `- ⚠ ${n}`)].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.join(HERE, '..');
  const http = createHttp({ userAgent: USER_AGENT, hosts: structuredClone(HOST_LIMITS), timeoutMs: 90000, log: (m) => console.log('  · ' + m) });
  run({ http, stateDir: path.join(root, 'state'), cacheDir: path.join(root, 'cache'), outDir: path.join(root, 'site', 'data') })
    .then(async (site) => {
      const text = summary(site, http);
      console.log('\n' + text);
      if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, text + '\n');
    })
    .catch((e) => {
      console.error('✗ ' + (e && e.stack ? e.stack : e));
      process.exit(1);
    });
}
