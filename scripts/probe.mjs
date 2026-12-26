// 臨時調查用（只讀 Steam 公開資料，不改網站）：限時免費漏掉了哪些、有沒有辦法自動找到
import { createHttp } from './lib/http.mjs';
import { HOST_LIMITS, USER_AGENT } from './lib/config.mjs';
const http = createHttp({ userAgent: USER_AGENT, hosts: { ...structuredClone(HOST_LIMITS), 'steamcommunity.com': { concurrency: 1, gapMs: 1500 } }, timeoutMs: 60000, log: (m) => console.log('  · ' + m) });
const t = (s) => (s ? new Date(s * 1000).toISOString().slice(0, 16) : '-');
const Q = (query, data, lang = 'tchinese') => `https://api.steampowered.com/IStoreQueryService/Query/v1/?input_json=${encodeURIComponent(JSON.stringify({ query, context: { language: lang, country_code: 'TW' }, data_request: data }))}`;
const I = (ids, data) => `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify({ ids: ids.map((appid) => ({ appid })), context: { language: 'tchinese', country_code: 'TW' }, data_request: data }))}`;
const D = { include_all_purchase_options: true, include_reviews: true, include_release: true, include_basic_info: true, include_assets: true };
const short = (it) => { const b = it.best_purchase_option || {}; return `${it.appid} type=${it.type} ${it.name}｜is_free=${!!it.is_free}｜價 ${b.formatted_final_price || '-'} 原 ${b.formatted_original_price || '-'} −${b.discount_pct || 0}%｜送=${!!b.is_free_to_keep} 到 ${t(b.free_to_keep_ends)}｜折扣到 ${(b.active_discounts || []).map((d) => t(d.discount_end_date)).join(',')}｜本體 ${JSON.stringify(it.related_items || {})}｜評論 ${it.reviews?.summary_filtered?.review_count || 0}`; };
for (const [label, types] of [['遊戲', { include_games: true }], ['追加內容', { include_dlc: true }], ['軟體', { include_software: true }], ['音樂', { include_music: true }], ['組合', { include_bundles: true, include_packages: true }]]) {
  for (const pf of [{ exclude_free_items: true, min_discount_percent: 100 }, { min_discount_percent: 100 }]) {
    const r = await http.getJson(Q({ start: 0, count: 100, sort: 12, filters: { released_only: true, type_filters: types, price_filters: pf } }, D));
    const x = r.json?.response;
    console.log(`\n【打 100% 折扣的${label}】${JSON.stringify(pf)} HTTP ${r.status}　共 ${x?.metadata?.total_matching_records ?? '?'} 款`);
    for (const it of (x?.store_items || []).slice(0, 40)) console.log('  ' + short(it));
  }
}
console.log('\n【指定的追加內容】');
{ const r = await http.getJson(I([5557680, 4680240, 222621, 3751810], D)); for (const it of r.json?.response?.store_items || []) console.log('  ' + short(it)); const it = (r.json?.response?.store_items || []).find((x) => x.appid === 4680240); console.log(JSON.stringify(it).slice(0, 2500)); }
console.log('\n【快改成付費的】');
const find = async (term) => { const r = await http.getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=tchinese&cc=TW`); return (r.json?.items || []).slice(0, 2).map((x) => [x.id, x.name, JSON.stringify(x.price || null)]); };
const ids = [3751810];
for (const n of ['I Missed the Apocalypse', 'Animal Adventure: Rumble', 'Farmer Pug Dash', 'Escape Initiative', 'Ruins To Fortress', 'The Gloaming Hand']) { const f = await find(n); console.log('  找', n, '→', f.map((x) => x.join(' ')).join('；')); if (f[0]) ids.push(f[0][0]); }
{ const r = await http.getJson(I(ids, D)); for (const it of r.json?.response?.store_items || []) { console.log('  ' + short(it)); console.log('      簡介：', (it.basic_info?.short_description || '').slice(0, 220)); } const c = (r.json?.response?.store_items || []).find((x) => x.appid === 3751810); if (c) { delete c.assets; console.log('  CyberArena 全部欄位：', JSON.stringify(c).slice(0, 2500)); } }
for (const id of ids) {
  const r = await http.getJson(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${id}&count=6&maxlength=420`);
  console.log(`  公告 ${id} HTTP ${r.status}`);
  for (const n of r.json?.appnews?.newsitems || []) console.log(`     ${t(n.date)} [${n.feedname}] ${n.title}｜${String(n.contents).replace(/\s+/g, ' ').slice(0, 300)}`);
}
