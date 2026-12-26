// 臨時調查用（只讀 Steam 公開資料，不改網站）：掃免費遊戲的公告，找出快改成付費的；列出免費送的追加內容
import { createHttp } from './lib/http.mjs';
import { HOST_LIMITS, USER_AGENT } from './lib/config.mjs';
import { pool } from './lib/http.mjs';
const http = createHttp({ userAgent: USER_AGENT, hosts: structuredClone(HOST_LIMITS), timeoutMs: 60000, log: (m) => console.log('  · ' + m) });
const t = (s) => (s ? new Date(s * 1000).toISOString().slice(0, 16) : '-');
const Q = (query, data) => `https://api.steampowered.com/IStoreQueryService/Query/v1/?input_json=${encodeURIComponent(JSON.stringify({ query, context: { language: 'tchinese', country_code: 'TW' }, data_request: data }))}`;
async function all(types, pf, data) {
  const out = new Map(); let total = 1;
  for (let s = 0; s < total; s += 990) { const r = await http.getJson(Q({ start: s, count: 1000, sort: 2, filters: { released_only: true, type_filters: types, price_filters: pf } }, data)); const x = r.json?.response; if (!x?.metadata) { console.log('  缺頁', s, r.status); continue; } total = x.metadata.total_matching_records || 0; for (const it of x.store_items || []) if (it.appid) out.set(it.appid, it); }
  return out;
}
const t0 = Date.now(); const sec = () => Math.round((Date.now() - t0) / 1000) + ' 秒';
for (const pc of [99, 95, 90]) { for (const [l, ty] of [['遊戲', { include_games: true }], ['追加內容', { include_dlc: true }]]) { const r = await http.getJson(Q({ start: 0, count: 5, sort: 2, filters: { released_only: true, type_filters: ty, price_filters: { min_discount_percent: pc } } }, {})); const r2 = await http.getJson(Q({ start: 0, count: 5, sort: 2, filters: { released_only: true, type_filters: ty, price_filters: { min_discount_percent: pc, exclude_free_items: true } } }, {})); console.log(`折扣 ≥${pc}% ${l}：含免費 ${r.json?.response?.metadata?.total_matching_records}　不含免費 ${r2.json?.response?.metadata?.total_matching_records}`); } }
const dlc = await all({ include_dlc: true }, { only_free_items: true }, { include_reviews: true });
console.log(`\n【免費的追加內容】${dlc.size} 款　${sec()}`);
for (const it of dlc.values()) { const b = it.best_purchase_option; if (b && (b.is_free_to_keep || b.discount_pct > 0 || Number(b.original_price_in_cents) > 0)) console.log(`  ${it.appid} ${it.name}｜原價 ${b.formatted_original_price}｜送=${!!b.is_free_to_keep} 到 ${t(b.free_to_keep_ends)}｜本體 ${it.related_items?.parent_appid}`); }
const free = await all({ include_games: true }, { only_free_items: true }, { include_reviews: true, include_release: true, include_tag_count: 5 });
console.log(`\n【免費遊戲】${free.size} 款　${sec()}`);
for (const it of free.values()) { const b = it.best_purchase_option; if (b) console.log(`  有標價：${it.appid} ${it.name}｜價 ${b.formatted_final_price} 原 ${b.formatted_original_price || '-'}｜送=${!!b.is_free_to_keep} 到 ${t(b.free_to_keep_ends)}`); }
const rc = (it) => it.reviews?.summary_filtered?.review_count || 0;
const list = [...free.values()].filter((it) => !it.best_purchase_option);
for (const n of [1, 5, 10, 20, 50, 100, 1000]) console.log(`  評論 ≥${n}：${list.filter((x) => rc(x) >= n).length} 款`);
const EN = [
  /\b(?:go(?:ing|es)?|becom(?:e|es|ing)|switch(?:ing|es)?(?: over)? to|transition(?:ing|s)?(?: over)? to|mov(?:e|es|ing) to|turn(?:ing|s)?(?: in)?to|chang(?:e|es|ing) to|convert(?:ing|s)? to)\b[^.!?\n]{0,40}\b(?:paid|premium|pay[- ]to[- ]play|buy[- ]to[- ]play)\b/i,
  /\b(?:no longer|stops? being|won['’]?t be|will not be|cease to be)\b[^.!?\n]{0,30}\bfree\b/i,
  /\bfree (?:until|till|before|through)\b/i, /\blast chance\b[^.!?\n]{0,60}\bfree\b/i,
  /\b(?:grab|claim|get|download|add)\b[^.!?\n]{0,50}\b(?:free|library)\b[^.!?\n]{0,40}\b(?:before|while|until|now)\b/i,
  /\b(?:will|going to|gonna) (?:then )?(?:cost|be priced|be sold)\b/i, /\bprice(?:d)? (?:will be|is going to be|at) (?:\$|€|£|US)/i,
  /(?:改為|轉為|變成|改成|即將|開始)(?:付費|收費|買斷)|不再免費|(?:改为|转为|变成|改成|即将|开始)(?:付费|收费|买断)|不再免费|限时免费|限時免費/, /有料化|有料に|유료화|유료로|стан(?:ет|овится) платн|kostenpflichtig|deviendra payant|será de pago/i,
];
const since = Date.now() / 1000 - 150 * 86400; let asked = 0, fail = 0, hits = 0;
const go = list.filter((x) => rc(x) >= 5).sort((a, b) => rc(b) - rc(a));
console.log(`\n【掃公告】評論 ≥5 的 ${go.length} 款，只看 150 天內的公告`);
await pool(go, 4, async (it) => {
  const r = await http.getJson(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${it.appid}&count=8&maxlength=4000&feeds=steam_community_announcements`); asked++;
  if (!r.ok) return void fail++;
  if (asked % 1000 === 0) console.log(`  …${asked} 款　${sec()}　找到 ${hits}`);
  const got = [];
  for (const n of r.json?.appnews?.newsitems || []) { if (n.date < since) continue; const body = `${n.title}\n${String(n.contents)}`; for (const [k, re] of EN.entries()) { const m = re.exec(body); if (m) { got.push(`      ${t(n.date).slice(0, 10)} [${k}] ${n.title.slice(0, 90)}｜…${body.slice(Math.max(0, m.index - 70), m.index + m[0].length + 90).replace(/\s+/g, ' ')}…`); break; } } }
  if (got.length) { hits++; console.log([`  ◆ ${it.appid} ${it.name}（評論 ${rc(it)}${it.is_early_access ? '、搶先體驗' : ''}）`, ...got.slice(0, 3)].join('\n')); }
});
console.log(`\n查了 ${asked} 款，失敗 ${fail}，有符合字眼 ${hits} 款　${sec()}`);
