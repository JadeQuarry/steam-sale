// 臨時調查用（只讀 Steam 公開資料，不改網站）：用真正的規則掃一輪公告，看準不準
import { createHttp, pool } from './lib/http.mjs';
import { HOST_LIMITS, USER_AGENT, URLS } from './lib/config.mjs';
import { crawl, parseBase, parsePrice, DATA_BASE, F } from './lib/steam.mjs';
import { findGifts, findWeeks } from './lib/gifts.mjs';
import { readNews, pickSoon } from './lib/soon.mjs';
const http = createHttp({ userAgent: USER_AGENT, hosts: structuredClone(HOST_LIMITS), timeoutMs: 60000, log: (m) => console.log('  · ' + m) });
const t0 = Date.now(); const sec = () => Math.round((Date.now() - t0) / 1000) + ' 秒'; const now = Math.floor(Date.now() / 1000);
const day = (s) => new Date(s * 1000).toISOString().slice(0, 10);
const gifts = await findGifts(http); console.log('【正在送的】', sec(), JSON.stringify(gifts && { games: gifts.games.map((x) => [x.id, x.g.n, x.price]), dlc: gifts.dlc.map((x) => [x.id, x.g.n, x.price, x.parent]) }));
{ const r = await http.getJson(`${URLS.query}?input_json=${encodeURIComponent(JSON.stringify({ query: { start: 0, count: 5, sort: 2, filters: { released_only: true, type_filters: { include_games: true }, price_filters: { min_discount_percent: 99 } } }, context: { language: 'tchinese', country_code: 'TW' }, data_request: { include_all_purchase_options: true } }))}`); console.log('  ≥99% 的遊戲：', JSON.stringify(r.json?.response?.store_items || []).slice(0, 1500)); }
const week = new Map(); await findWeeks(http, { week, nowSec: now }); console.log('【免費週末】', [...week].map(([id, e]) => `${id} 到 ${new Date(e * 1000).toISOString()}`));
const all = new Map(); await crawl(http, { cc: 'TW', lang: 'tchinese', free: true, data: DATA_BASE, onItem: (it) => { if (it.name && !parsePrice(it)) all.set(it.appid, parseBase(it)); } });
const list = [...all].filter(([, g]) => g.r >= 5).sort((a, b) => (a[1].r < 10) - (b[1].r < 10) || a[1].r - b[1].r);
console.log('【免費遊戲】', all.size, '要讀', list.length, sec());
{ const r = await http.getJson(`${URLS.news}?appid=3751810&count=10&maxlength=0&feeds=steam_community_announcements`); for (const n of r.json?.appnews?.newsitems || []) if (n.date > now - 20 * 86400) console.log('  CyberArena', day(n.date), n.gid, n.url, n.title, '\n     ', String(n.contents).replace(/\s+/g, ' ').match(/.{0,200}\b(?:paid|free|price|charge|cost)\b.{0,200}/gi)?.slice(0, 4).join('\n      ')); }
{ const r = await http.getJson(`${URLS.news}?appid=4901850&count=20&maxlength=0&feeds=steam_community_announcements`); for (const n of r.json?.appnews?.newsitems || []) { const m = String(n.title + ' ' + n.contents).replace(/\s+/g, ' ').match(/.{0,200}\b(?:paid|price|charge|cost \$|full release)\b.{0,200}/gi); if (m) console.log('  I Missed', day(n.date), n.gid, n.title, '\n     ', m.slice(0, 2).join('\n      ')); } }
const LOOSE = /(?:\b(?:go(?:es|ing)?|becom\w+|turn\w*|switch\w*|transition\w*|mov\w+|chang\w+|convert\w*|be|is)\b[^.!?\n]{0,40}\bpaid\b(?!\s*(?:dlc|content|currenc|item))|free until|free till|no longer[^.!?\n]{0,15}\bfree\b|(?:will|going to) (?:cost|be priced)[^.!?\n]{0,15}[$€£]|付費|付费|收費|收费|買斷|买断|有料|유료)/i;
let asked = 0, fail = 0, hits = 0, loose = 0;
await pool(list, 4, async ([id, g]) => {
  const r = await http.getJson(`${URLS.news}?appid=${id}&count=8&maxlength=6000&feeds=steam_community_announcements`); asked++;
  const news = r.ok && r.json?.appnews?.newsitems; if (!Array.isArray(news)) return void fail++;
  if (asked % 1000 === 0) console.log(`  …${asked} 款　${sec()}　找到 ${hits}，可疑 ${loose}`);
  const x = pickSoon(news, now); const head = `${id} ${g.n}（評論 ${g.r}、好評 ${g.q}%${g.f & F.EARLY ? '、搶先體驗' : ''}${g.f & F.IAP ? '、有內購' : ''}）`;
  if (x) { hits++; const n = news.find((y) => String(y.gid) === x.u); const m = LOOSE.exec(n.title + '\n' + n.contents); const body = (n.title + ' ｜ ' + n.contents).replace(/\s+/g, ' '); const k = Math.max(0, body.search(/\bpaid\b|no longer be free|won't be free|付費|付费|收費|收费|有料|유료|платн|kostenpfl|payant|de pago|pago/i)); console.log(`  ◆ ${head} → ${x.w || '日期不明'}　公告 ${day(n.date)}「${n.title}」\n      …${body.slice(Math.max(0, k - 160), k + 200)}…`); return; }
  for (const n of news) { if (n.date < now - 120 * 86400) break; const body = (n.title + ' ｜ ' + n.contents).replace(/\s+/g, ' '); const m = LOOSE.exec(body); if (m) { loose++; console.log(`  ？ ${head} ${day(n.date)}「${n.title}」…${body.slice(Math.max(0, m.index - 80), m.index + m[0].length + 80)}…`); break; } }
});
console.log(`\n查了 ${asked} 款，失敗 ${fail}，找到 ${hits}，可疑 ${loose}　${sec()}`);
