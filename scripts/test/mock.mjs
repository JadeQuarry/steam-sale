// 測試用的假 Steam：照真實回應的格式回資料，但完全不連網。
import { HOME } from '../lib/config.mjs';

const SIGN = { TWD: (x) => `NT$ ${x}`, JPY: (x) => `¥${x}`, USD: (x) => `$${x}`, HKD: (x) => `HK$ ${x}` };
export const MOCK_COUNTRIES = [
  { cc: 'TW', name: '臺灣', cur: 'TWD', lang: 'tchinese', sign: /NT\$/ },
  { cc: 'JP', name: '日本', cur: 'JPY', lang: 'japanese', sign: /¥/ },
  { cc: 'US', name: '美國', cur: 'USD', lang: 'english', sign: /^\$/ },
  { cc: 'HK', name: '香港', cur: 'HKD', sign: /HK\$/ },
];
const H = (n) => (n.toString(16).padStart(8, '0') + 'ab12cd34ef56ab78cd90ef12ab34cd56ef789012').slice(0, 40);

// 一款假遊戲。price：{ 地區: [原價, 特價或 null, 截止秒數] }（都是一般金額，不是放大 100 倍的）
// pack：同樣的寫法，代表有個更便宜的組合包，Steam 會把它當成「最划算的買法」
// free：免費遊戲；players：現在幾個人在玩；lost：免費查詢會漏掉它；type：0 遊戲、1 試玩版；parent：追加內容的本體編號
// news：開發者的公告 [{ title, text, day: 幾天前 }]；about：商店頁的長篇介紹；rel：推出的時間（秒）
// keep：限時免費送到什麼時候；odd：明明要錢，Steam 卻歸在免費遊戲裡；week：免費週末 [開始, 結束]
export function game(id, o = {}) {
  return {
    id, zh: o.zh || `遊戲${id}`, en: o.en || `Game ${id}`, ja: o.ja || o.en || `Game ${id}`, sc: o.sc || o.en || `Game ${id}`,
    reviews: o.reviews ?? 500, pct: o.pct ?? 90, zhReviews: o.zhReviews ?? 20, zhPct: o.zhPct ?? 80,
    langs: o.langs || [0, 7], audio: o.audio || [0], tags: o.tags || [19, 21], desc: o.desc || [], cats: o.cats || [2, 28], deck: o.deck ?? 3, hidden: !!o.hidden,
    price: o.price || {}, pack: o.pack || {}, rel: o.rel || 1700000000, free: !!o.free, players: o.players, keep: o.keep || 0, odd: !!o.odd, week: o.week, lost: !!o.lost, type: o.parent ? 4 : o.type || 0, parent: o.parent, news: o.news || [], about: o.about || '', pub: o.pub, dev: o.dev,
  };
}

export class MockSteam {
  constructor(games) {
    this.games = new Map(games.map((g) => [g.id, g]));
    this.log = []; // 收到過哪些查詢
    this.down = new Set(); // 這些地區假裝連不上
    this.miss = new Set(); // 翻清單時故意漏掉這些編號（模擬翻頁途中順序變動）
    this.badCurrency = new Set();
    this.noItems = false; // 假裝「指定編號查遊戲」這個介面壞掉
    this.noFree = false; // 假裝查不到免費遊戲
    this.noPlayers = false; // 假裝查不到在線人數
    this.noNews = false; // 假裝查不到公告
    this.noAbout = false; // 假裝查不到長篇介紹
    this.now = Date.parse('2026-12-25T06:00:00Z'); // 公告的日期從這一天往回算
    this.rates = true;
    this.fetch = this.fetch.bind(this);
  }
  item(g, ctx, data) {
    const cc = ctx.country_code;
    const name = { tchinese: g.zh, japanese: g.ja, schinese: g.sc }[ctx.language] || g.en;
    const it = { item_type: 0, id: g.id, success: 1, visible: !g.hidden, name, appid: g.id, type: g.type, categories: { supported_player_categoryids: g.cats.filter((x) => x < 28), feature_categoryids: [22, ...g.cats.filter((x) => x === 35)], controller_categoryids: g.cats.filter((x) => x === 28) } };
    if (g.desc.length) it.content_descriptorids = g.desc;
    if (g.free) it.is_free = true;
    if (g.keep) it.is_free = it.is_free_temporarily = true;
    if (g.parent) it.related_items = { parent_appid: g.parent };
    if (g.week) it.free_weekend = { start_time: g.week[0], end_time: g.week[1] };
    const cur = this.badCurrency.has(cc) ? 'EUR' : { TW: 'TWD', JP: 'JPY', US: 'USD', HK: 'HKD' }[cc];
    const cents = (x) => String(Math.round(x * 100));
    const option = (p, head) => {
      const now = p[1] ?? p[0];
      const b = { ...head, final_price_in_cents: cents(now), formatted_final_price: (SIGN[cur] || ((x) => `${x}€`))(now), user_can_purchase_as_gift: true, package_group: 'default' };
      if (p[1] !== null && p[1] !== undefined) {
        Object.assign(b, { original_price_in_cents: cents(p[0]), discount_pct: Math.round((1 - p[1] / p[0]) * 100), active_discounts: [{ discount_amount: cents(p[0] - p[1]), discount_end_date: p[2] }, { discount_amount: '1', discount_end_date: p[2] + 9999 }] });
      }
      return b;
    };
    if (g.price[cc]) {
      const one = option(g.price[cc], { packageid: g.id + 1 });
      const pack = g.pack[cc] && option(g.pack[cc], { bundleid: g.id + 2, included_game_count: 2 });
      // 限時免費：多一個 0 元的買法排在最前面。截止時間寫在 free_to_keep_ends，沒有 active_discounts（照 2026-12-25 的真實回應）
      const gift = g.keep && { packageid: g.id + 5, final_price_in_cents: '0', original_price_in_cents: one.final_price_in_cents, formatted_final_price: SIGN[cur](0), discount_pct: 100, is_free_to_keep: true, free_to_keep_ends: g.keep, user_can_purchase_as_gift: false, package_group: 'default', free_to_keep_base_package: g.id + 1 };
      it.best_purchase_option = gift || pack || one;
      if (data.include_all_purchase_options) it.purchase_options = [...(gift ? [gift] : []), ...(pack ? [pack] : []), { ...one, packageid: g.id + 3, package_group: 'dlc', final_price_in_cents: '100' }, one, { ...one, packageid: g.id + 4, final_price_in_cents: cents(99999) }];
    }
    if (data.include_reviews) {
      it.reviews = g.reviews ? { summary_filtered: { review_count: g.reviews, percent_positive: g.pct }, summary_language_specific: { review_count: g.zhReviews, percent_positive: g.zhPct } } : {};
      it.supported_languages = g.langs.map((l) => ({ elanguage: l, eadditionallanguage: -1, supported: true, full_audio: g.audio.includes(l), subtitles: true }));
      it.tagids = g.tags;
      it.platforms = { windows: true, steam_deck_compat_category: g.deck, steam_machine_compat_category: 2 };
      it.release = { steam_release_date: g.rel };
      it.assets = { asset_url_format: `steam/apps/${g.id}/\${FILENAME}?t=1`, small_capsule: g.id % 20 ? `${H(g.id)}/capsule_231x87_tchinese.jpg` : 'capsule_231x87.jpg', header: `${H(g.id + 1)}/header_alt_assets_3.jpg` };
    }
    if (data.include_full_description) it.full_description_bbcode = g.about;
    if (data.include_basic_info) {
      it.basic_info = { short_description: `${g.zh}的介紹。`, publishers: [{ name: g.pub || '發行商' }], developers: [{ name: g.dev || '開發商' }] };
      it.screenshots = { all_ages_screenshots: [2, 1].map((k) => ({ filename: `steam/apps/${g.id}/${H(k)}/ss_${H(k)}.jpg?t=1`, ordinal: k })), mature_content_screenshots: [{ filename: 'x', ordinal: 3 }] };
      it.trailers = { highlights: [{ all_ages: true, screenshot_medium: `257/${H(9)}/movie_600x337.jpg`, adaptive_trailers: [{ encoding: 'hls_h264', cdn_path: `${g.id}/55/${H(8)}/1700/hls_264_master.m3u8` }] }] };
      it.game_rating = { rating: 'C15', agency: 13, descriptors: ['暴力'] };
    }
    return it;
  }
  async fetch(url) {
    const u = new URL(url);
    const json = (x) => new Response(JSON.stringify(x), { status: 200 });
    if (u.host.includes('jsdelivr') || u.host.includes('currency') || u.host.includes('er-api')) {
      return this.rates ? json({ date: '2026-12-25', twd: { usd: 0.03125, jpy: 5, hkd: 0.25, twd: 1 } }) : new Response('x', { status: 404 });
    }
    if (u.host === 'store.steampowered.com') return json(Array.from({ length: 120 }, (_, k) => ({ tagid: k + 1, name: '標籤' + (k + 1) })));
    if (u.pathname.includes('GetNumberOfCurrentPlayers')) {
      const g = this.games.get(Number(u.searchParams.get('appid')));
      this.log.push({ kind: 'players', id: g && g.id });
      return g && g.players !== undefined && !this.noPlayers ? json({ response: { player_count: g.players, result: 1 } }) : new Response('{"response":{"result":42}}', { status: 404 });
    }
    // 每週熱銷（照 2026-12-27 實際看到的）：不指定日期給最近公布的一週。weekly＝[第一天, 編號…]，由新到舊
    if (u.pathname.includes('GetWeeklyTopSellers')) {
      const q = JSON.parse(u.searchParams.get('input_json'));
      const w = this.weekly && (q.start_date ? this.weekly.find((x) => x[0] === q.start_date) : this.weekly[0]);
      return json({ response: w ? { start_date: w[0], ranks: w.slice(1).map((appid, i) => ({ rank: i + 1, appid, last_week_rank: i + 2 })) } : {} });
    }
    if (u.pathname.includes('GetGamesByConcurrentPlayers')) {
      const top = this.noPlayers ? [] : [...this.games.values()].filter((g) => g.players).sort((a, b) => b.players - a.players).slice(0, 3);
      return json({ response: { ranks: top.map((g, k) => ({ rank: k + 1, appid: g.id, concurrent_in_game: g.players, peak_in_game: g.players * 2 })) } });
    }
    if (u.pathname.includes('GetNewsForApp')) {
      const g = this.games.get(Number(u.searchParams.get('appid')));
      this.log.push({ kind: 'news', id: g && g.id });
      if (this.noNews || !g) return new Response('no', { status: 403 });
      const max = Number(u.searchParams.get('maxlength')) || Infinity;
      return json({ appnews: { appid: g.id, newsitems: g.news.map((n, k) => ({ gid: String(g.id * 100 + k), title: n.title, url: `https://steamstore-a.akamaihd.net/news/externalpost/x/${g.id * 100 + k}`, contents: (n.text || '').slice(0, max), date: Math.floor(this.now / 1000) - (n.day || 0) * 86400, feedname: n.feed || 'steam_community_announcements' })).filter((n) => !u.searchParams.get('feeds') || u.searchParams.get('feeds') === n.feedname).slice(0, Number(u.searchParams.get('count'))) } });
    }
    const q = JSON.parse(u.searchParams.get('input_json'));
    const cc = q.context.country_code;
    const pf = (q.query && q.query.filters.price_filters) || {};
    const onlyFree = !!pf.only_free_items;
    this.log.push({ kind: u.pathname.includes('GetItems') ? 'items' : onlyFree ? 'free' : q.query.sort === 12 ? 'rank' : 'query', cc, ...q });
    if (onlyFree && this.noFree) return new Response('no', { status: 404 });
    if (this.down.has(cc)) return new Response('no', { status: 404 });
    if (u.pathname.includes('GetItems')) {
      if (this.noItems || (this.noAbout && q.data_request.include_full_description)) return new Response('no', { status: 404 });
      return json({ response: { store_items: q.ids.map(({ appid }) => (this.games.get(appid) ? this.item(this.games.get(appid), q.context, q.data_request) : { appid, id: appid, success: 8 })).filter((x) => x.success === 1) } });
    }
    // 折扣門檻填 99 會連送的一起列出來；填 100 等於沒填（照 2026-12-26 的真實回應）
    const cut = pf.min_discount_percent < 100 ? pf.min_discount_percent : 0;
    const off = (g) => { const p = g.pack[cc] || g.price[cc]; return g.keep ? 100 : p && (p[1] ?? null) !== null ? (1 - p[1] / p[0]) * 100 : 0; };
    const dlc = !!q.query.filters.type_filters.include_dlc;
    let list = [...this.games.values()].filter((g) => (cc === HOME ? !g.noTW : true) && dlc === (g.type === 4) && (pf.only_free_items ? (g.free || g.keep || g.odd) && !g.lost && !g.type : pf.exclude_free_items ? !g.free && !g.keep && !g.odd && g.price[cc] !== undefined : g.free || g.price[cc] !== undefined) && (!cut || off(g) >= Math.min(cut, 99.5)) && !this.miss.has(`${cc}:${g.id}`));
    list.sort(q.query.sort === 12 ? (a, b) => b.reviews - a.reviews : (a, b) => a.id - b.id);
    const total = list.length;
    list = list.slice(q.query.start, q.query.start + q.query.count);
    return json({ response: { metadata: { total_matching_records: total, start: q.query.start, count: list.length }, ids: list.map((g) => ({ appid: g.id })), ...(q.data_request ? { store_items: list.map((g) => this.item(g, q.context, q.data_request)) } : {}) } });
  }
}
