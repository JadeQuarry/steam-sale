// 自動測試：用假的 Steam 跑完整流程，不會連網。 執行：npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHttp } from '../lib/http.mjs';
import { run } from '../fetch.mjs';
import { packAsset, unpackAsset, packShot, unpackShot, packTrailer, unpackTrailer, shardOf } from '../lib/pack.mjs';
import { parseBase, parsePrice, parseSingle, F } from '../lib/steam.mjs';
import { aliasOf } from '../lib/build.mjs';
import { COUNTRIES } from '../lib/config.mjs';
import { makerId, makerShard } from '../lib/makers.mjs';
import { giftsChanged } from '../lib/gifts.mjs';
import { MockSteam, MOCK_COUNTRIES, game } from './mock.mjs';

const NOW = new Date('2026-12-25T06:00:00Z');
const END = Date.parse('2027-01-04T18:00:00Z') / 1000;
const DAY = 86400000;
const H = 'fdb432c9d52dc567f36ccfe51a859c8295edaff7';

async function setup(games, env = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'steam-'));
  const steam = new MockSteam(games);
  const go = async (now = NOW, extra = {}) => {
    const lines = [];
    const http = createHttp({ fetchImpl: steam.fetch, sleep: async () => {}, hosts: {}, defaults: { concurrency: 4, gapMs: 0 }, retries: 1 });
    const site = await run({ http, stateDir: path.join(dir, 'state'), cacheDir: path.join(dir, 'cache'), outDir: path.join(dir, 'data'), now, log: (m) => lines.push(m), sleep: async () => {}, countries: MOCK_COUNTRIES, env: { PAGE_SIZE: 5, PAGE_STEP: 4, SHARDS: 4, FIRST_CHUNK: 3, HOT_RANK: 1, RANK_PAGES: 2, ...env, ...extra } });
    return { site, lines };
  };
  const read = async (f) => JSON.parse(await fs.readFile(path.join(dir, 'data', f), 'utf8'));
  // 照網頁的方式把某地區的特價清單解開
  const sale = async (cc) => {
    const out = [];
    for (let k = 0; k < 3; k++) {
      const on = await read(`on/${k}.json`);
      const s = await read(`sale/${cc}-${k}.json`);
      let j = 0;
      s.x.forEach((d, i) => {
        j += d;
        out.push({ id: on.id[j], name: on.n[j], en: on.e[j], alias: on.a[j], price: s.s[i], orig: s.o[i], pct: s.c[i], end: s.E[s.t[i]], start: s.g ? s.g[i] : 0, low: (s.n || []).includes(i) ? 2 : s.l.includes(i) ? 1 : 0, part: k, f: on.f[j] });
      });
    }
    return out;
  };
  const one = async (id) => {
    const c = await read(`cmp/${shardOf(id, 4)}.json`);
    const g = c.G[id];
    return g && { ...g, price: Object.fromEntries(g.p.map((p, k) => [MOCK_COUNTRIES[k].cc, p && { now: p[0], orig: p[1], pct: p[2], end: c.E[p[3]] }]).filter((x) => x[1])) };
  };
  // 存檔裡臺灣區的最低價紀錄：編號 → [最低價, 哪一天]
  const lows = async () => {
    const d = JSON.parse(await fs.readFile(path.join(dir, 'state', 'low-TW.json'), 'utf8'));
    let id = 0;
    return new Map(d.i.map((step, k) => [(id += step), [d.l[k] / 100, d.d[k]]]));
  };
  return { dir, steam, go, read, sale, one, lows };
}
// 十二款遊戲：1～8 特價中（評論由多到少），9、10 沒特價，11 臺灣沒賣，12 只有日本特價
const world = () => [
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((k) => game(k * 10, { reviews: 9000 - k * 1000 || 5, zh: `中文名${k}`, en: `Title ${k}`, price: { TW: [1000, 500, END], JP: [4000, 2000, END], US: [30, 14.99, END], HK: [200, 100, END] } })),
  game(90, { price: { TW: [300, null], JP: [1000, null], US: [10, null] } }),
  game(100, { price: { TW: [700, null], US: [20, null] } }),
  game(110, { zh: '別區限定', noTW: true, price: { US: [50, 25, END] } }),
  game(120, { price: { TW: [900, null], JP: [3000, 1500, END] } }),
];

test('長網址縮短後可以完整還原', () => {
  for (const p of [`${H}/capsule_231x87.jpg`, `${H}/capsule_231x87_tchinese.jpg`, 'capsule_231x87.jpg', 'capsule_231x87_tchinese.jpg', `${H}/capsule_231x87_alt_assets_21.jpg`, `${H}/capsule_231x87_alt_assets_3_tchinese.jpg`, 'odd/name_here.jpg']) {
    assert.equal(unpackAsset(packAsset(p + '?t=123', 'capsule_231x87'), 'capsule_231x87'), p);
  }
  for (const p of [`steam/apps/10/${H}/ss_${H}`, `steam/apps/10/ss_${H}`, 'steam/apps/10/0000002574']) assert.equal(unpackShot(packShot(p + '.jpg?t=5', 10), 10), p);
  const t = { adaptive_trailers: [{ encoding: 'dash_av1', cdn_path: 'x' }, { encoding: 'hls_h264', cdn_path: `10/55/${H}/1700/hls_264_master.m3u8` }], screenshot_medium: `257/${H}/movie_600x337.jpg` };
  assert.deepEqual(unpackTrailer(packTrailer(t, 10), 10), { hls: `10/55/${H}/1700/hls_264_master.m3u8`, clip: `10/55/${H}/1700/microtrailer.mp4`, poster: `257/${H}/movie_600x337.jpg` });
  assert.equal(unpackTrailer(packTrailer({ ...t, screenshot_medium: '256/movie.293x165.jpg' }, 10), 10).poster, '256/movie.293x165.jpg');
  assert.equal(packTrailer(t, 11), null, '不是這款遊戲的影片不收');
});

test('網頁端的還原規則跟存檔端一致', async () => {
  await import('../../site/assets.js');
  const W = globalThis.SSSteam;
  for (const p of [`${H}/capsule_231x87.jpg`, 'capsule_231x87_tchinese.jpg', `${H}/capsule_231x87_alt_assets_3_tchinese.jpg`, 'odd/name.jpg']) assert.equal(W.asset(packAsset(p, 'capsule_231x87'), 'capsule_231x87'), p);
  for (const p of [`steam/apps/10/${H}/ss_${H}`, `steam/apps/10/ss_${H}`, 'steam/apps/10/0000002574']) assert.equal(W.shot(10, packShot(p + '.jpg', 10)), p);
  const t = { adaptive_trailers: [{ encoding: 'hls_h264', cdn_path: `10/55/${H}/1700/hls_264_master.m3u8` }], screenshot_medium: `257/${H}/movie_600x337.jpg` };
  const a = unpackTrailer(packTrailer(t, 10), 10);
  const b = W.trailer(10, packTrailer(t, 10));
  for (const k of ['hls', 'clip', 'poster']) assert.ok(b[k].endsWith(a[k]), k);
  assert.deepEqual(W.F, F);
  for (const id of [10, 1245620, 5763221]) assert.equal(W.shardOf(id, 1024), shardOf(id, 1024));
  assert.deepEqual([[95, 500], [95, 499], [80, 50], [80, 49], [70, 10], [69, 10], [39, 10], [19, 500], [19, 50], [19, 10], [99, 9]].map(([q, n]) => W.rating(q, n).text), ['壓倒性好評', '極度好評', '極度好評', '好評', '大多好評', '褒貶不一', '大多負評', '壓倒性負評', '極度負評', '負評', '評論不足 10 則']);
});

test('玩家標籤的代碼：不會跟任天堂版（SSShop）的撞在一起，也能換回 Steam 編號', async () => {
  const src = await fs.readFile(new URL('../../site/app.js', import.meta.url), 'utf8');
  const { tagCode, codeToId } = new Function(`${src.match(/^ {2}const tagCode = .*$/m)[0]}\n${src.match(/^ {2}const codeToId = .*$/m)[0]}\nreturn { tagCode, codeToId };`)();
  // 任天堂版歐洲區的代碼是 e＋編號（36 進位），目前最大的編號是 144790；算到 100 萬都還不會用到
  const nintendo = (n) => 'e' + n.toString(36);
  const theirs = new Set(Array.from({ length: 1e6 }, (_, n) => nintendo(n)));
  for (const id of [10, 20, 30, 40, 220, 440, 570, 730, 1290, 46650, 1086940, 3240220, 99999990]) {
    const code = tagCode(id);
    assert.ok(!theirs.has(code), `${id} 的代碼 ${code} 跟任天堂版的撞在一起`);
    assert.match(code, /^[eujh][0-9a-z]{1,8}$/, '要符合資料庫的安全規則');
    assert.equal(codeToId(code), id);
  }
  // 任天堂版剛好是 est 開頭的代碼（例如 37342 號的 esta），不能當成 Steam 遊戲列進管理員的清單
  for (let n = 0; n < 1e6; n++) if (codeToId(nintendo(n))) assert.fail(`任天堂版的 ${nintendo(n)} 被當成 Steam 遊戲`);
});

test('價格：放大 100 倍的整數、多個折扣取最早到期、買不到回傳 null', () => {
  const it = { best_purchase_option: { final_price_in_cents: '116300', original_price_in_cents: '179000', discount_pct: 35, formatted_final_price: 'NT$ 1,163.00', active_discounts: [{ discount_end_date: 200 }, { discount_end_date: 100 }] } };
  assert.deepEqual(parsePrice(it), { p: 116300, o: 179000, c: 35, e: 100, text: 'NT$ 1,163.00' });
  assert.deepEqual(parsePrice({ best_purchase_option: { final_price_in_cents: '4899', formatted_final_price: '$48.99' } }), { p: 4899, o: 4899, c: 0, e: 0, text: '$48.99' });
  // 波蘭：法規不讓標示特價時，用折扣金額算回原價
  assert.deepEqual(parsePrice({ best_purchase_option: { final_price_in_cents: '1849', original_price_in_cents: '1849', discount_pct: 0, price_cannot_be_displayed_as_discount: true, formatted_final_price: '18,49 zł', active_discounts: [{ discount_amount: '1850', discount_end_date: 100 }] } }), { p: 1849, o: 3699, c: 50, e: 100, text: '18,49 zł' });
  assert.equal(parsePrice({}), null);
});

test('單買價：第一個不是組合包的買法；只跟著組合包賣的才用組合包的價格', () => {
  // 真實案例：垂死之光 2，雙遊戲組合包 176、單買 179、數位豪華版 208
  const o = (id, p, more) => ({ ...id, final_price_in_cents: String(p * 100), formatted_final_price: `NT$ ${p}.00`, package_group: 'default', ...more });
  const pack = o({ bundleid: 98147 }, 176, { original_price_in_cents: '176800', discount_pct: 90, active_discounts: [{ discount_amount: '161100', discount_end_date: 9 }, { discount_amount: '15700', discount_end_date: 5 }] });
  const one = o({ packageid: 129576 }, 179, { original_price_in_cents: '179000', discount_pct: 90, active_discounts: [{ discount_amount: '161100', discount_end_date: 9 }] });
  const it = { best_purchase_option: pack, purchase_options: [pack, one, o({ packageid: 1150220 }, 208)] };
  assert.equal(parsePrice(it).pack, true, '最划算的買法是組合包，要標出來');
  assert.deepEqual(parseSingle(it), { p: 17900, o: 179000, c: 90, e: 9, text: 'NT$ 179.00' });
  assert.equal(parsePrice({ best_purchase_option: one }).pack, undefined);
  assert.equal(parseSingle({ best_purchase_option: pack, purchase_options: [pack, o({ packageid: 7 }, 62, { package_group: 'CoDPoints' })] }).p, 17600);
  assert.equal(parseSingle({}), null);
});

test('標示：繁中／簡中／語音、Steam Deck、派對、成人向', () => {
  const f = (o) => parseBase(new MockSteam([]).item(game(10, o), { country_code: 'TW', language: 'tchinese' }, { include_reviews: true })).f;
  assert.equal(f({ langs: [0, 7], audio: [7] }) & 7, F.TC | F.VOICE);
  assert.equal(f({ langs: [0, 6] }) & 7, F.SC);
  assert.equal((f({ deck: 2 }) >> 3) & 3, 2);
  assert.ok(f({ tags: [19, 7178] }) & F.PARTY);
  assert.ok(!(f({ tags: [19, 21] }) & F.PARTY));
  assert.ok(f({ desc: [1, 3, 4, 5] }) & F.ADULT, 'Steam 標示成人限定');
  assert.ok(!(f({ desc: [1, 2, 5] }) & F.ADULT), '一般限制級遊戲（例如俠盜獵車手）不算成人向');
  assert.ok(f({ desc: [1, 5], zh: 'Hentai Puzzle' }) & F.ADULT, '只標部分裸露時再看名稱');
  assert.ok(!(f({ desc: [], zh: 'Hentai Puzzle' }) & F.ADULT));
});

test('別名：只留搜尋時幫得上忙的', () => {
  assert.equal(aliasOf('Stardew Valley', '', 'Stardew Valley', '星露谷物语'), '星露谷物語', '簡體名會轉成繁體');
  assert.equal(aliasOf('艾爾登法環', 'ELDEN RING', 'ELDEN RING', '艾尔登法环'), '');
  assert.equal(aliasOf('遠征公會', 'Guild', '', '远征公会'), '', '一對多的字（征／徵）不會變成多餘的別名');
  assert.equal(aliasOf('惡靈古堡', 'Resident Evil', 'バイオハザード', '生化危机'), '生化危機｜バイオハザード');
});

test('地區名稱用正體寫法「臺灣」（畫面、價格清單、通知都用這個名稱）', () => {
  assert.equal(COUNTRIES.find((c) => c.cc === 'TW').name, '臺灣');
});

test('臺灣慣用譯名：系列名比對整個詞，普通單字要整個名稱一樣', () => {
  assert.equal(aliasOf('Resident Evil 4', '', '', ''), '惡靈古堡');
  assert.equal(aliasOf("Tom Clancy's Rainbow Six® Siege X", '', '', ''), '虹彩六號');
  assert.equal(aliasOf('Portal 2', '', '', ''), '傳送門');
  assert.equal(aliasOf('Portal Knights', '', '', ''), '', '不是傳送門系列');
  assert.equal(aliasOf('Annoying Cat', '', '', ''), '', '只是開頭字母一樣');
  assert.equal(aliasOf('艾爾登法環', 'ELDEN RING', '', ''), '', '名稱裡已經有的不重複');
});

test('第一次執行：全部遊戲都進來，特價清單、比價、搜尋、詳細資料都正確', async () => {
  const { go, sale, one, read, lows } = await setup(world());
  const { site } = await go();
  assert.deepEqual(site.countries.map((c) => [c.cc, c.ok, c.all]), [['TW', true, 8], ['JP', true, 9], ['US', true, 9], ['HK', true, 8]]);
  const tw = await sale('TW');
  assert.equal(tw.length, 8);
  assert.deepEqual(tw.slice(0, 3).map((x) => x.id), [10, 20, 30], '依熱銷排行（這裡等於評論數）排');
  assert.deepEqual([tw[0].name, tw[0].en, tw[0].price, tw[0].orig, tw[0].pct, tw[0].end], ['中文名1', 'Title 1', 500, 1000, 50, END]);
  assert.equal(tw.filter((x) => x.part === 0).length, 3, '第一個檔只放最熱門的 3 款');
  const us = await sale('US');
  assert.equal(site.countries[2].div, 100, '美元有小數，用「分」存');
  assert.equal(us.find((x) => x.id === 10).price, 1499);
  const g = await one(10);
  assert.deepEqual(Object.keys(g.price), ['TW', 'JP', 'US', 'HK']);
  assert.deepEqual(g.price.JP, { now: 2000, orig: 4000, pct: 50, end: END });
  assert.equal(g.w, undefined, '第一次抓就在特價：沒有之前的價格可以比');
  assert.deepEqual((await lows()).get(10), [500, Math.floor(NOW / DAY)], '追蹤以來最低價');
  assert.deepEqual((await one(90)).price.TW, { now: 300, orig: undefined, pct: undefined, end: undefined });
  const only = await one(110);
  assert.equal(only.n, '別區限定');
  assert.ok(only.f & F.NOTW, '臺灣區沒賣的要標出來');
  const s = await read('search/a.json');
  assert.ok(s.id.includes(90) && s.s[s.id.indexOf(90)] === 300 && s.c[s.id.indexOf(10)] === 50 && s.s[s.id.indexOf(110)] === -1);
  const info = (await read(`info/${shardOf(10, 4)}.json`))[10];
  assert.equal(info.s, '中文名1的介紹。');
  assert.equal(info.x.length, 2);
  assert.equal(info.m, 1);
  assert.equal(info.y.length, 1);
  assert.deepEqual(info.g, [13, 'C15', '暴力']);
  assert.equal(info.L[0], 2 ** 0 + 2 ** 7);
  // 廠商對照：發行商、開發商都查得到這款遊戲
  for (const who of ['發行商', '開發商']) {
    const x = (await read(`mk/${makerShard(makerId(who), site.mk)}.json`))[makerId(who)];
    assert.equal(x.m, who);
    assert.equal(x.n[x.k.indexOf(10)], '中文名1');
  }
  assert.ok((await read('makers.json')).some((x) => x[0] === '發行商' && x[1] === makerId('發行商')));
});

test('關注排行：用官方每週熱銷補過去幾週，附上要顯示的資料；之後每天自己記', async () => {
  const { dir, steam, go, read } = await setup(world());
  const day0 = Date.parse(new Date(NOW.getTime() + 8 * 3600000).toISOString().slice(0, 10)) / 1000; // 臺灣時間的今天
  const week = (n) => day0 - n * 7 * 86400;
  steam.weekly = [[week(1), 90, 10, 999], [week(2), 20, 30, 40, 50, 90]]; // 999 是網站沒收的遊戲
  await go();
  const r = await read('rank.json');
  assert.equal(r.day, (await read('meta.json')).rank);
  assert.equal(r.d.now[0], 10, '今日照現在的熱銷順序');
  assert.equal(r.d.prev[0], 90, '昨天用那一週的名次');
  assert.ok(!r.d.prev.includes(999));
  assert.equal(r.w.now[0], 90, '這幾天都是第一名的排前面');
  assert.equal(r.w.prev[0], 20);
  assert.deepEqual(r.G[10], ['中文名1', 8000, r.G[10][2], r.G[10][3], r.G[10][4], 500, 1000, 50, END]);
  assert.deepEqual(r.G[90].slice(5), [300, 300, 0, 0]);
  const file = path.join(dir, 'state', 'rank.json');
  const one = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(one.seeded, 2);
  assert.equal(Object.keys(one.days).length, 15);
  steam.weekly = [[week(1), 777]];
  await go(new Date(NOW.getTime() + DAY));
  const two = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(Object.keys(two.days).length, 16, '補過就不再補');
  assert.ok(!JSON.stringify(two).includes('777'));
});

test('第二次執行只抓特價的；特價結束、漏抓、改價都處理正確', async () => {
  const { go, sale, one, steam } = await setup(world());
  await go();
  steam.log.length = 0;
  const g = steam.games;
  g.get(10).price.TW = [1000, null]; // 特價提早結束
  g.get(20).price.TW = [1000, 400, END]; // 再降價
  g.get(90).price.TW = [300, 150, END]; // 新的特價
  steam.miss.add('TW:30'); // 翻頁時剛好漏掉，其實還在特價
  const later = new Date(+NOW + DAY);
  await go(later);
  const q = steam.log.filter((x) => x.cc === 'TW' && x.kind === 'query' && x.data_request);
  assert.ok(q.length && q.every((x) => x.query.filters.price_filters.min_discount_percent >= 1), '臺灣區只抓特價中的');
  const tw = new Map((await sale('TW')).map((x) => [x.id, x]));
  assert.ok(!tw.has(10), '特價結束的不再列出');
  assert.equal((await one(10)).price.TW.now, 1000);
  assert.ok(tw.has(30), '漏抓的會再查一次確認，不會誤刪');
  assert.equal(tw.get(20).price, 400);
  assert.equal(tw.get(20).start, Math.floor(later / DAY), '改價那天算新的一波特價');
  assert.equal(tw.get(90).start, Math.floor(later / DAY));
  assert.equal(tw.get(40).start, 0, '第一次抓就在特價的，不知道哪天開始');
  assert.deepEqual((await one(10)).w, [500, Math.floor(NOW / DAY), 0], '最低價紀錄留著');
});

test('史低：同一波特價不標；之後每一波跟之前的最低價比，分新史低、平史低', async () => {
  const { go, sale, one, read, steam } = await setup(world());
  const day = (t) => Math.floor(t / DAY);
  const set = (id, p) => { steam.games.get(id).price.TW = p; };
  const { site } = await go();
  assert.ok((await sale('TW')).every((x) => x.low === 0), '第一次抓就在特價的，沒有之前的價格可以比');
  assert.equal((await one(10)).w, undefined);
  assert.deepEqual([site.histOk, site.histMinDays], [undefined, undefined], '不再有「滿幾天才標」');

  await go(new Date(+NOW + DAY));
  assert.ok((await sale('TW')).every((x) => x.low === 0), '同一波隔天再抓：不會因為昨天也是這個價錢就變成平史低');

  for (const id of [10, 20, 30, 40, 50, 60, 70, 80]) set(id, [1000, null]); // 特價全部結束
  await go(new Date(+NOW + 12 * DAY));
  assert.equal((await sale('TW')).length, 0);
  assert.deepEqual((await one(10)).w, [500, day(NOW), 0], '沒特價：之前最低就是紀錄以來最低');

  // 新的一波：10 同價、20 更低、30 比較貴、90 第一次特價
  const E2 = END + 60 * 86400;
  set(10, [1000, 500, E2]);
  set(20, [1000, 400, E2]);
  set(30, [1000, 700, E2]);
  set(90, [300, 150, E2]);
  await go(new Date(+NOW + 40 * DAY));
  const tw = new Map((await sale('TW')).map((x) => [x.id, x]));
  assert.deepEqual([10, 20, 30, 90].map((id) => tw.get(id).low), [1, 2, 0, 0]);
  assert.deepEqual((await one(10)).w, [500, day(NOW), 1], '平史低');
  assert.deepEqual((await one(20)).w, [500, day(NOW), 2], '新史低：之前最低是 500');
  assert.deepEqual((await one(30)).w, [500, day(NOW), 0], '現在 700，之前到過 500');
  assert.deepEqual((await one(90)).w, [300, day(NOW), 0], '之前只看過原價，不標');
  const r = await read('rank.json');
  assert.deepEqual([r.G[10][9], r.G[20][9], r.G[30].length], [1, 2, 9], '關注排行的卡片也拿得到標籤；沒標籤的不多帶一欄');
});

test('某個地區連不上或幣別不對：沿用上次的價格並註明，其他地區照常', async () => {
  const { go, sale, steam } = await setup(world());
  await go();
  steam.down.add('JP');
  steam.badCurrency.add('US');
  const { site } = await go(new Date(+NOW + DAY / 2));
  assert.equal((await sale('JP')).length, 9);
  assert.equal((await sale('US')).find((x) => x.id === 10).price, 1499);
  assert.ok(site.countries.find((c) => c.cc === 'JP').stale && site.countries.find((c) => c.cc === 'US').stale);
  assert.ok(site.notes.some((n) => n.includes('日本') && n.includes('美國')));
});

test('臺灣區連不上：整個更新中止，不會把網站換成壞資料', async () => {
  const { go, steam, dir } = await setup(world());
  await go();
  const before = await fs.readFile(path.join(dir, 'data', 'meta.json'), 'utf8');
  steam.down.add('TW');
  await assert.rejects(go(new Date(+NOW + DAY)), /臺灣區抓取失敗/);
  assert.equal(await fs.readFile(path.join(dir, 'data', 'meta.json'), 'utf8'), before);
});

test('快取不見了：自動整批重抓，臺灣區的最低價紀錄不會歸零', async () => {
  const { go, one, sale, steam, dir } = await setup(world());
  await go();
  await fs.rm(path.join(dir, 'cache'), { recursive: true });
  steam.games.get(10).price.TW = [1000, 800, END];
  const { site } = await go(new Date(+NOW + DAY));
  assert.equal(site.games, 12);
  assert.equal(site.withInfo, 12);
  assert.deepEqual((await one(10)).w, [500, Math.floor(NOW / DAY), 0], '現在 800，之前到過 500');
  assert.ok((await sale('TW')).every((x) => x.low === 0), '只剩最低價備份時不會整批誤標');
});

test('下架的遊戲在整批更新後移除；匯率連不上時沿用上次的', async () => {
  const { go, one, steam } = await setup(world());
  await go();
  steam.games.delete(100);
  steam.rates = false;
  const { site } = await go(new Date(+NOW + 4 * DAY));
  assert.equal(await one(100), undefined);
  assert.equal(site.rates.USD, 32);
  assert.ok(site.notes.some((n) => n.includes('匯率')));
});

test('時間到的特價不列出，即使資料裡還寫著在特價', async () => {
  const { go, sale, steam } = await setup(world());
  steam.games.get(50).price.TW = [1000, 500, Math.floor(NOW / 1000) - 60];
  await go();
  assert.ok(!(await sale('TW')).some((x) => x.id === 50));
});

test('組合包比單買便宜時：列的還是遊戲本身的價格；只有組合包在特價的不算特價', async () => {
  const w = world();
  w[0].pack = { TW: [1700, 480, END], JP: [9000, 1900, END] }; // 10：單買 500、2000
  w[8].pack = { TW: [900, 250, END] }; // 90：單買 300，本身沒特價
  const { go, sale, one, steam, lows } = await setup(w);
  await go();
  const tw = new Map((await sale('TW')).map((x) => [x.id, x]));
  assert.deepEqual([tw.get(10).price, tw.get(10).orig, tw.get(10).pct], [500, 1000, 50]);
  assert.ok(!tw.has(90));
  const g = await one(10);
  assert.equal(g.price.JP.now, 2000);
  assert.deepEqual((await lows()).get(10), [500, Math.floor(NOW / DAY)], '最低價也不能記成組合包的');
  assert.equal((await one(90)).price.TW.now, 300);

  // 單買價查不到時沿用上次的，不拿組合包的價格充數，也不會被當成下架
  steam.noItems = true;
  const { lines } = await go(new Date(+NOW + 4 * DAY));
  assert.equal((await sale('TW')).find((x) => x.id === 10).price, 500);
  assert.equal((await one(90)).price.TW.now, 300);
  assert.ok(lines.some((l) => l.includes('單買價')), '紀錄裡要看得到');
});

test('第一次就把每個地區沒特價的定價也抓齊，之後才輪流更新', async () => {
  const w = world();
  w[8].price.HK = [80, null]; // 90 在香港也有賣，沒特價
  const { go, one, steam } = await setup(w, { FULL_PER_RUN: 1 });
  await go();
  assert.deepEqual(Object.keys((await one(90)).price), ['TW', 'JP', 'US', 'HK']);
  steam.log.length = 0;
  await go(new Date(+NOW + DAY / 2));
  const full = new Set(steam.log.filter((x) => x.kind === 'query' && x.data_request && !x.query.filters.price_filters.min_discount_percent).map((x) => x.cc));
  assert.equal(full.size, 1, '第二次起每次只輪一個');
});

test('資料版本不同（算法改過）：舊紀錄不沿用，從頭開始', async () => {
  const { go, one, steam, dir, lows } = await setup(world());
  await go();
  await fs.writeFile(path.join(dir, 'state', 'version.json'), '{"v":0}');
  await fs.writeFile(path.join(dir, 'cache', 'version.json'), '{"v":0}');
  await fs.writeFile(path.join(dir, 'cache', 'price-XX.json'), '{}');
  steam.games.get(10).price.TW = [1000, 800, END];
  const later = new Date(+NOW + DAY);
  const { site } = await go(later);
  assert.equal(site.games, 12);
  assert.deepEqual((await lows()).get(10), [800, Math.floor(later / DAY)], '最低價從這次重新記');
  assert.equal(site.since, '2026-12-26');
  await assert.rejects(fs.access(path.join(dir, 'cache', 'price-XX.json')), '用不到的舊檔也清掉');
});

test('關注排行不列免費遊戲：本來就免費的排除、後面遞補；限時 0 元的付費遊戲照列；名次紀錄不改', async () => {
  const gift = game(2010, { zh: '送的', price: { TW: [488, null, 0], JP: [2000, null, 0] }, keep: END, reviews: 3000 });
  const { dir, steam, go, read } = await setup([...world(), ...FREE, gift]);
  const day0 = Date.parse(new Date(NOW.getTime() + 8 * 3600000).toISOString().slice(0, 10)) / 1000;
  steam.weekly = [[day0 - 7 * 86400, 1010, 90, 2010, 1020, 10]]; // 上一週：免費的 1010 第一名
  await go();
  const r = await read('rank.json');
  const free = new Set(FREE.map((g) => g.id));
  for (const k of ['d', 'w', 'm']) {
    for (const f of ['now', 'prev']) assert.deepEqual((r[k][f] || []).filter((id) => free.has(id)), [], `${k}.${f} 不該有免費遊戲`);
  }
  assert.deepEqual(Object.keys(r.G).filter((id) => free.has(Number(id))), [], '附的遊戲資料裡也沒有');
  assert.deepEqual(r.d.prev.slice(0, 3), [90, 2010, 10], '上一期：免費的拿掉後，後面的往前遞補');
  assert.ok(r.d.now.includes(2010), '平常要錢、限時 0 元的照樣列');
  assert.deepEqual(r.G[2010].slice(5, 8), [0, 488, 100]);
  const log = JSON.parse(await fs.readFile(path.join(dir, 'state', 'rank.json'), 'utf8'));
  assert.ok(Object.values(log.days).some((d) => d.tw[0] === 1010), '每天記下來的名次照舊完整記');
});

test('限時免費的買法：截止時間寫在 free_to_keep_ends（2026-12-25 的真實回應）', () => {
  const promo = { packageid: 1919031, final_price_in_cents: '0', original_price_in_cents: '80000', formatted_final_price: 'NT$ 0.00', discount_pct: 100, is_free_to_keep: true, free_to_keep_ends: 1798221600, package_group: 'default', free_to_keep_base_package: 264135 };
  const normal = { packageid: 264135, final_price_in_cents: '80000', formatted_final_price: 'NT$ 800.00', package_group: 'default' };
  const want = { p: 0, o: 80000, c: 100, e: 1798221600, text: 'NT$ 0.00' };
  assert.deepEqual(parsePrice({ best_purchase_option: promo }), want);
  for (const list of [[promo, normal], [normal, promo]]) assert.deepEqual(parseSingle({ best_purchase_option: promo, purchase_options: list }), want);
});

// ───────── 免費遊戲 ─────────
// 八款免費遊戲：編號, 在線人數, 評論數, 好評率
const FREE = [[1010, 900000, 2000000, 60], [1020, 100000, 900000, 88], [1030, 50000, 90000, 85], [1040, 300, 130000, 97], [1050, 8000, 5000, 75], [1060, 40, 30, 90], [1070, 5, 12, 100], [1080, 60000, 40000, 30]]
  .map(([id, players, reviews, pct], k) => game(id, { zh: `免費${k + 1}`, en: `Free ${k + 1}`, free: true, players, reviews, pct, cats: k === 1 ? [2, 28, 35] : [2, 28] }));
const readFree = async (read) => {
  const d = await read('free.json');
  return d.id.map((id, j) => ({ id, n: d.n[j], r: d.r[j], q: d.q[j], f: d.f[j], pl: d.pl[j] }));
};

test('熱門免費遊戲：挑最多人玩、評論最多的；好評七成以上的排前面，附上在線人數', async () => {
  const { go, read } = await setup([...world(), ...FREE], { FREE_KEEP: 6 });
  const { site } = await go();
  const list = await readFree(read);
  // 1060、1070 沒什麼人玩，不列入；1010（60%）與 1080（30%）很多人玩但好評不到七成，排在後面
  assert.deepEqual(list.map((x) => x.id), [1020, 1030, 1050, 1040, 1010, 1080]);
  assert.deepEqual(list.map((x) => x.pl), [100000, 50000, 8000, 300, 900000, 60000]);
  assert.ok(list.every((x) => x.f & F.FREE));
  assert.deepEqual(list.filter((x) => x.f & F.IAP).map((x) => x.id), [1020], '有內購的要標出來');
  assert.deepEqual(site.free, { n: 6, gifts: 0, soon: 0, weeks: 0, dlc: 0, good: 70 });
});

test('Steam 的免費查詢漏掉的熱門遊戲，從在線人數排行補回來；付費的和試玩版不會混進來', async () => {
  const w = [...world(), ...FREE.filter((g) => g.id > 1030)];
  w[0].players = 700000; // 付費遊戲也可能在排行裡
  const { go, read } = await setup([...w, game(1440, { zh: '絕地要塞', free: true, lost: true, players: 117617, reviews: 1100000, pct: 89 }), game(1450, { zh: '試玩版', free: true, type: 1, players: 200000, reviews: 0 })]);
  await go();
  const list = await readFree(read);
  assert.deepEqual([list[0].id, list[0].n, list[0].pl], [1440, '絕地要塞', 117617]);
  assert.ok(!list.some((x) => x.id === 1450 || x.id === w[0].id));
});

test('免費遊戲搜尋得到、有自己的遊戲頁資料，不會混進特價與比價', async () => {
  const { go, read, sale } = await setup([...world(), ...FREE]);
  const { site } = await go();
  assert.equal(site.games, 12 + 8);
  const s = await read('search/a.json');
  const k = s.id.indexOf(1020);
  assert.ok(k >= 0 && s.id.filter((id) => id === 1020).length === 1);
  assert.deepEqual([s.n[k], s.e[k], s.s[k], s.c[k]], ['免費2', 'Free 2', 0, 0]);
  const row = (await read(`cmp/${shardOf(1020, 4)}.json`)).G[1020];
  assert.ok(row.f & F.FREE);
  assert.deepEqual([row.n, row.e, row.pl, row.p, row.q], ['免費2', 'Free 2', 100000, [], 88]);
  assert.equal((await read(`info/${shardOf(1020, 4)}.json`))[1020].s, '免費2的介紹。');
  for (const cc of ['TW', 'JP']) assert.ok(!(await sale(cc)).some((x) => x.id > 1000 && x.id < 2000));
});

test('限時免費：折到 0 元的列在最上面，特價清單、遊戲頁、搜尋的價格也一致；送完就恢復', async () => {
  const w = [...world(), ...FREE, game(2010, { zh: '送的', price: { TW: [488, null, 0], JP: [2000, null, 0] }, keep: END, reviews: 3000 })];
  const { go, read, sale, steam } = await setup(w);
  const { site } = await go();
  assert.equal(site.free.gifts, 1);
  const { gift } = await read('free.json');
  assert.deepEqual(gift.map((x) => [x.id, x.n, x.o, x.t]), [[2010, '送的', 488, END]]);
  assert.ok(!(await readFree(read)).some((x) => x.id === 2010), '不混進一直免費的清單');
  for (const [cc, was] of [['TW', 488], ['JP', 2000]]) {
    const x = (await sale(cc)).find((g) => g.id === 2010);
    assert.deepEqual([x.price, x.orig, x.pct, x.end], [0, was, 100, END]);
  }
  const s = await read('search/a.json');
  const k = s.id.indexOf(2010);
  assert.deepEqual([s.s[k], s.o[k], s.c[k]], [0, 488, 100]);
  assert.equal((await read(`info/${shardOf(2010, 4)}.json`))[2010].s, '送的的介紹。');
  // 隔天還在送：照樣列著；送完之後恢復原價
  assert.equal((await go(new Date(+NOW + DAY))).site.free.gifts, 1);
  steam.games.get(2010).keep = 0;
  const { site: after } = await go(new Date((END + 60) * 1000));
  assert.equal(after.free.gifts, 0);
  const t = await read('search/a.json');
  assert.deepEqual([t.s[t.id.indexOf(2010)], t.c[t.id.indexOf(2010)]], [488, 0]);
});

test('明明要錢、卻被 Steam 歸在免費的（例如戰地風雲 6）：不算免費遊戲，照樣出現在特價與比價', async () => {
  const odd = game(2020, { zh: '戰地', en: 'Battle', odd: true, price: { TW: [2099, 524, END], JP: [8000, 2000, END] }, players: 26000, reviews: 309000, pct: 62 });
  const { go, read, sale } = await setup([...world(), ...FREE, odd], { FULL_DAYS: 2 });
  await go();
  const seen = async () => {
    assert.ok(!(await readFree(read)).some((x) => x.id === 2020));
    const tw = await sale('TW');
    assert.deepEqual([tw[0].id, tw[0].price, tw[0].orig, tw[0].pct], [2020, 524, 2099, 75], '照熱銷排行排在前面');
    assert.equal((await sale('JP')).find((x) => x.id === 2020).price, 2000);
    const row = (await read(`cmp/${shardOf(2020, 4)}.json`)).G[2020];
    assert.deepEqual([row.n, row.e, row.p[0][0]], ['戰地', 'Battle', 524]);
    assert.ok(!(row.f & F.FREE));
    return tw[0].start;
  };
  const first = await seen();
  // 第三天整批重抓：付費清單裡沒有它，但不能當成下架，也不能變成「今天才開始特價」
  await go(new Date(+NOW + 2 * DAY));
  assert.equal(await seen(), first);
});

test('免費週末：正在進行的才列，寫出現價與截止時間；沒在特價的也找得到', async () => {
  const s = Math.floor(+NOW / 1000);
  const w = [...world(), ...FREE,
    game(2110, { zh: '週末特價中', price: { TW: [1000, 250, END] }, week: [s - 100, s + 5000], reviews: 9000 }),
    game(2120, { zh: '週末沒特價', price: { TW: [600, null, 0] }, week: [s - 100, s + 9000], reviews: 8000 }),
    game(2130, { zh: '下禮拜', price: { TW: [600, 300, END] }, week: [s + 5000, s + 9000] }),
    game(2140, { zh: '上禮拜', price: { TW: [600, 300, END] }, week: [s - 9000, s - 5000] }),
    game(2150, { zh: '臺灣沒賣', price: { US: [20, 10, END] }, week: [s - 100, s + 5000] })];
  const { go, read } = await setup(w);
  const { site } = await go();
  const { week, gift } = await read('free.json');
  assert.deepEqual(week.map((x) => [x.id, x.n, x.s, x.t]), [[2110, '週末特價中', 250, s + 5000], [2120, '週末沒特價', 600, s + 9000]]);
  assert.deepEqual([site.free.weeks, gift.length], [2, 0]);
  assert.equal((await read(`cmp/${shardOf(2120, 4)}.json`)).G[2120].fw, s + 9000);
  // 隔天已經結束：就算只抓特價，也不會留著
  const { site: after } = await go(new Date(+NOW + DAY));
  assert.equal(after.free.weeks, 0);
});

test('免費遊戲或在線人數查不到：沿用上次的，價格照常更新', async () => {
  const { go, read, sale, steam } = await setup([...world(), ...FREE]);
  await go();
  steam.noFree = true;
  steam.games.get(20).price.TW = [1000, 400, END];
  const one = await go(new Date(+NOW + DAY));
  assert.equal((await readFree(read)).length, 8);
  assert.equal((await sale('TW')).find((x) => x.id === 20).price, 400);
  assert.ok(one.site.notes.some((n) => n.includes('免費遊戲')));
  steam.noFree = false;
  steam.noPlayers = true;
  await go(new Date(+NOW + 2 * DAY));
  const list = await readFree(read);
  assert.equal(list.find((x) => x.id === 1020).pl, 100000, '人數沿用上次的');
  assert.equal(list.length, 8);
});

// ───────── 限時送的追加內容、只更新限時免費 ─────────
const TODAY = Math.floor(+NOW / 1000);
const readGifts = async (read) => { const { gift, dlc, week, soon } = await read('free.json'); return { gift, dlc, week, soon }; };

test('限時送的追加內容：跟遊戲分開列，寫出本體、原價與截止時間；本體是免費遊戲或臺灣沒賣也查得到名字', async () => {
  const w = [...world(), ...FREE,
    game(3010, { zh: '角色包', parent: 10, price: { TW: [122, null, 0], JP: [500, null, 0] }, keep: TODAY + 9000 }),
    game(3020, { zh: '免費遊戲的造型', parent: 1020, price: { TW: [60, null, 0] }, keep: TODAY + 5000 }),
    game(3030, { zh: '沒在送的', parent: 10, price: { TW: [122, 61, END] } }),
    game(3040, { zh: '本體沒賣的', parent: 4040, price: { TW: [90, null, 0] }, keep: TODAY + 7000 }),
    game(4040, { zh: '下架的本體', hidden: true })];
  const { go, read, sale } = await setup(w);
  const { site } = await go();
  const { gift, dlc } = await readGifts(read);
  assert.deepEqual(dlc.map((x) => [x.id, x.n, x.o, x.t, x.pid, x.pn]), [[3020, '免費遊戲的造型', 60, TODAY + 5000, 1020, '免費2'], [3040, '本體沒賣的', 90, TODAY + 7000, 4040, '下架的本體'], [3010, '角色包', 122, TODAY + 9000, 10, '中文名1']], '先截止的排前面');
  assert.equal(gift.length, 0, '不算遊戲');
  assert.deepEqual([site.free.gifts, site.free.dlc], [0, 3]);
  assert.ok(!(await sale('TW')).some((x) => x.id >= 3000), '不會混進特價清單');
  const s = await read('search/a.json');
  assert.ok(!s.id.some((id) => id >= 3000 && id < 4000), '搜尋也只有遊戲');
});

test('只更新限時免費：新送的、送完的馬上反映，不重抓各地區價格；網站寫的更新時間還是上次完整更新', async () => {
  const w = [...world(), ...FREE, game(2010, { zh: '送的', price: { TW: [488, null, 0], JP: [2000, null, 0] }, reviews: 3000 }), game(2011, { zh: '提早收回', price: { TW: [300, null, 0] }, keep: END, reviews: 2000 })];
  const { go, read, sale, one, steam, dir } = await setup(w);
  const { site: first } = await go();
  assert.deepEqual((await readGifts(read)).gift.map((x) => x.id), [2011]);
  steam.games.get(2010).keep = END;
  steam.games.get(2011).keep = 0;
  steam.games.get(20).price.TW = [1000, 100, END]; // 一般特價變了：這次先不管
  steam.log.length = 0;
  const cache = await fs.readFile(path.join(dir, 'cache', 'price-TW.json'), 'utf8');
  const { site } = await go(new Date(+NOW + 7200000), { ONLY: 'gifts' });
  assert.deepEqual((await readGifts(read)).gift.map((x) => [x.id, x.o, x.t]), [[2010, 488, END]]);
  assert.deepEqual((await one(2010)).price.JP, { now: 0, orig: 2000, pct: 100, end: END }, '其他地區的價格也一起改');
  assert.deepEqual([(await one(2011)).price.TW.now, (await one(2011)).price.TW.pct], [300, undefined], '提早收回的恢復原價');
  assert.equal((await sale('TW')).find((x) => x.id === 20).price, 500, '一般特價沿用上次的');
  assert.equal((await read('search/a.json')).id.length + (await read('search/b.json')).id.length, first.games);
  assert.equal(site.updated, first.updated, '價格沒重抓，更新時間不能寫成現在');
  assert.notEqual(site.built, first.built, '網頁靠這個知道有新資料');
  assert.ok(steam.log.length < 40, `只查幾次（${steam.log.length}）`);
  assert.ok(!steam.log.some((x) => x.kind === 'players' || x.kind === 'free' || (x.kind === 'query' && x.query.filters.price_filters.min_discount_percent === 1)));
  assert.equal(await fs.readFile(path.join(dir, 'cache', 'price-TW.json'), 'utf8'), cache, '快取不動，下次完整更新才存');
});

test('只更新限時免費時，沒有快取就改做完整更新；查不到就停下來，不把網站換成壞資料', async () => {
  const { go, read, steam, dir } = await setup([...world(), ...FREE]);
  const { site } = await go(NOW, { ONLY: 'gifts' });
  assert.equal(site.games, 20);
  const before = await fs.readFile(path.join(dir, 'data', 'meta.json'), 'utf8');
  steam.down.add('TW');
  await assert.rejects(go(new Date(+NOW + 7200000), { ONLY: 'gifts' }), /限時免費/);
  assert.equal(await fs.readFile(path.join(dir, 'data', 'meta.json'), 'utf8'), before);
  assert.equal((await read('free.json')).id.length, 8);
});

test('定時檢查：限時免費有變動才說有；時間沒到、查不到、排行起伏都不算', async () => {
  const s = Math.floor(+NOW / 1000);
  const w = [...world(), ...FREE, game(2010, { zh: '送的', price: { TW: [488, null, 0] }, reviews: 3000 }), game(3010, { zh: '角色包', parent: 10, price: { TW: [122, null, 0] } }), game(2120, { zh: '週末', price: { TW: [600, null, 0] }, week: [s - 100, s + 90000], reviews: 8000 })];
  const { go, steam, dir } = await setup(w);
  await go();
  const last = JSON.parse(await fs.readFile(path.join(dir, 'state', 'gifts.json'), 'utf8'));
  const http = createHttp({ fetchImpl: steam.fetch, sleep: async () => {}, hosts: {}, defaults: { concurrency: 4, gapMs: 0 }, retries: 1 });
  const changed = (hours = 1) => giftsChanged(http, { last, now: new Date(+NOW + hours * 3600000), sleep: async () => {} });
  assert.equal(await changed(), false);
  steam.log.length = 0;
  await changed();
  assert.ok(steam.log.length <= 8, `很輕（${steam.log.length} 次）`);
  steam.games.get(2010).keep = END;
  assert.equal(await changed(), true, '新送的遊戲');
  steam.games.get(2010).keep = 0;
  steam.games.get(3010).keep = END;
  assert.equal(await changed(), true, '新送的追加內容');
  steam.games.get(3010).keep = 0;
  steam.miss.add('TW:2120');
  assert.equal(await changed(), false, '免費週末只是掉出排行，直接問就知道還在');
  steam.games.get(2120).week = null;
  assert.equal(await changed(), true, '免費週末提早結束');
  steam.down.add('TW');
  assert.equal(await changed(), false, '連不上就當作沒變');
  assert.equal(await giftsChanged(http, { last: null, now: NOW }), false, '還沒有紀錄');
});

// ───────── 快改成付費 ─────────
const say = (title, day = 1, text = '') => [{ title, text, day }];

test('快改成付費的免費遊戲：從公告找出來，有自己的遊戲頁、搜尋得到；冷門的也列，太冷門的不讀', async () => {
  const w = [...world(), ...FREE.map((x) => ({ ...x })),
    game(5010, { zh: '小狗快跑', en: 'Pug Runner', free: true, reviews: 29, pct: 93, players: 1, news: say('Pug Runner is going paid on January 12th 2027', 3) }),
    game(5020, { zh: '沒說哪天', free: true, reviews: 40, pct: 80, players: 1, news: say('Going Paid Soon') }),
    game(5030, { zh: '沒幾則評論', free: true, reviews: 3, news: say('Going Paid Soon') }),
    game(5040, { zh: '一般公告', free: true, reviews: 50, news: say('Patch 1.2') })];
  w.find((g) => g.id === 1030).news = say('We are going paid on January 5', 2); // 熱門免費遊戲也可能要改
  const { go, read, steam } = await setup(w, { FREE_KEEP: 6 });
  const { site } = await go();
  const { soon } = await readGifts(read);
  assert.deepEqual(soon.map((x) => [x.id, x.n, x.w, x.u]), [[1030, '免費3', '2027-01-05', '103000'], [5010, '小狗快跑', '2027-01-12', '501000'], [5020, '沒說哪天', '', '502000']], '快到的排前面，沒說日期的排後面');
  assert.equal(site.free.soon, 3);
  assert.equal((await read('free.json')).id.length, 6, '熱門免費遊戲的清單照舊');
  const row = (await read(`cmp/${shardOf(5010, 4)}.json`)).G[5010];
  assert.deepEqual([row.sp, row.p, row.e], [['2027-01-12', '501000'], [], 'Pug Runner']);
  assert.ok(row.f & F.FREE);
  assert.equal((await read(`info/${shardOf(5010, 4)}.json`))[5010].s, '小狗快跑的介紹。');
  const s = await read('search/a.json');
  assert.equal(s.s[s.id.indexOf(5010)], 0);
  assert.equal(s.id.filter((id) => id === 1030).length, 1, '不會重複');
  assert.ok(!steam.log.some((x) => x.kind === 'news' && x.id === 5030));
});

test('讀公告：一次讀不完就分批，從最久沒讀的開始；找到的每次都重讀；開始收費後就不列', async () => {
  const w = [...world(), ...Array.from({ length: 6 }, (_, k) => game(5000 + k * 10, { zh: `免${k}`, free: true, reviews: 100 - k, players: 1, news: k === 4 ? say('The game is going paid on January 12') : [] }))];
  const { go, read, steam } = await setup(w, { NEWS_LOOKUPS: 2 });
  const asked = () => steam.log.splice(0).filter((x) => x.kind === 'news').map((x) => x.id).sort();
  const at = (h) => new Date(+NOW + h * 3600000);
  await go(at(0));
  assert.deepEqual(asked(), [5000, 5010], '評論多的先讀');
  await go(at(8));
  assert.deepEqual(asked(), [5020, 5030]);
  await go(at(16));
  assert.deepEqual(asked(), [5040, 5050]);
  assert.deepEqual((await readGifts(read)).soon.map((x) => x.id), [5040]);
  await go(at(24));
  assert.deepEqual(asked(), [5000, 5010, 5040], '找到的那款每次都重讀');
  steam.noNews = true;
  await go(at(32));
  assert.deepEqual((await readGifts(read)).soon.map((x) => x.id), [5040], '公告讀不到時沿用上次的');
  steam.noNews = false;
  Object.assign(steam.games.get(5040), { free: false, price: { TW: [69, null] } });
  const { site } = await go(at(40), { ONLY: 'gifts' });
  assert.equal(site.free.soon, 0, '開始收費了：只更新限時免費時也會拿掉');
});

test('快改成付費：只寫在商店頁介紹裡的也找得到；推出超過一年的介紹不信；介紹查不到時沿用上次的', async () => {
  const rel = NOW / 1000 - 30 * 86400;
  const about = '[p]Dino is free during Early Access and will become a paid game later.[/p][p]If you add it to your library while it is free, you keep it.[/p]';
  const { go, read, steam } = await setup([...world(), ...FREE,
    game(5010, { zh: '恐龍', free: true, reviews: 34, pct: 97, players: 1, rel, about }),
    game(5020, { zh: '老遊戲', free: true, reviews: 87, players: 1, about }),
    game(5030, { zh: '兩邊都寫', free: true, reviews: 50, players: 1, rel, about, news: say('Going paid on January 12') }),
    game(5040, { zh: '一直免費', free: true, reviews: 50, players: 1, rel, about: 'A free game about a full moon.' })]);
  const at = (h) => new Date(+NOW + h * 3600000);
  const soon = async () => (await readGifts(read)).soon.map((x) => [x.id, x.w, x.u]);
  const both = [[5030, '2027-01-12', '503000'], [5010, '', '']];
  await go(at(0));
  assert.deepEqual(await soon(), both, '公告有寫的以公告為準；只寫在介紹裡的沒有公告編號');
  steam.noAbout = true;
  await go(at(8));
  assert.deepEqual(await soon(), both);
  steam.noAbout = false;
  steam.games.get(5010).about = 'We changed our mind.';
  await go(at(16));
  assert.deepEqual(await soon(), both.slice(0, 1), '介紹改掉了就不列');
});

test('定時檢查：快改成付費的開始收費了，算有變動', async () => {
  const { go, steam, dir } = await setup([...world(), ...FREE, game(5010, { free: true, reviews: 29, players: 1, news: say('Going paid on January 12') })]);
  await go();
  const last = JSON.parse(await fs.readFile(path.join(dir, 'state', 'gifts.json'), 'utf8'));
  assert.deepEqual(last.soon, [5010]);
  const http = createHttp({ fetchImpl: steam.fetch, sleep: async () => {}, hosts: {}, defaults: { concurrency: 4, gapMs: 0 }, retries: 1 });
  const changed = () => giftsChanged(http, { last, now: NOW, sleep: async () => {} });
  assert.equal(await changed(), false);
  Object.assign(steam.games.get(5010), { free: false, price: { TW: [69, null] } });
  assert.equal(await changed(), true);
});
