// 臨時調查用（只讀 Steam 公開資料，不改網站）：用真正的規則掃一輪介紹與公告，看準不準
import { createHttp, pool } from './lib/http.mjs';
import { HOST_LIMITS, USER_AGENT, URLS } from './lib/config.mjs';
import { crawl, getItems, parseBase, parsePrice, DATA_BASE, F } from './lib/steam.mjs';
import { readNews, pickSoon } from './lib/soon.mjs';
const TOP = Number(process.env.TOP || 14000);
const http = createHttp({ userAgent: USER_AGENT, hosts: structuredClone(HOST_LIMITS), timeoutMs: 60000, log: (m) => console.log('  · ' + m) });
const t0 = Date.now(); const sec = () => Math.round((Date.now() - t0) / 1000) + ' 秒'; const now = Math.floor(Date.now() / 1000);
const day = (s) => new Date(s * 1000).toISOString().slice(0, 10);
const all = new Map(); await crawl(http, { cc: 'TW', lang: 'tchinese', free: true, data: DATA_BASE, onItem: (it) => { if (it.name && !parsePrice(it)) all.set(it.appid, parseBase(it)); } });
const list = [...all].filter(([, g]) => g.r >= 10).sort((a, b) => b[1].r - a[1].r);
console.log('【免費遊戲】', all.size, '，評論 10 則以上', list.length, sec());
const headOf = (id, g) => `${id} ${g.n}（評論 ${g.r}、好評 ${g.q}%${g.f & F.EARLY ? '、搶先體驗' : ''}${g.f & F.IAP ? '、有內購' : ''}）`;
const LOOSE = /(?:\b(?:go(?:es|ing)?|return\w*|becom\w+|turn\w*|switch\w*|transition\w*|mov\w+|chang\w+|convert\w*|be|is)\b[^.!?\n]{0,40}\bpaid\b(?!\s*(?:dlc|content|currenc|item|for\b|out\b|off\b))|\bfree (?:until|till|period|phase|version (?:ends|will))|(?:stops?|stopping|end(?:s|ing)?|leav(?:e|es|ing)) (?:being )?(?:free|free-to-play|f2p)\b|last (?:chance|days?|call)[^.!?\n]{0,50}\bfree\b|before (?:it|the game) (?:goes|becomes|costs|is paid)|no longer[^.!?\n]{0,15}\bfree\b|(?:will|going to) (?:cost|be priced|be sold)[^.!?\n]{0,15}[$€£]|付費|付费|收費|收费|買斷|买断|有料|유료|платн)/i;
const strip = (x) => String(x || '').replace(/<[^>]+>|\[[^\]]+\]/g, ' ').replace(/\s+/g, ' ');
const around = (s, k, n) => s.slice(Math.max(0, k - n), k + n);
{ // 商店頁的介紹裡有沒有寫（一次可以查 100 款，很便宜）
  let n = 0, hit = 0, near = 0, chars = 0;
  await getItems(http, { cc: 'TW', lang: 'english', ids: list.map((x) => x[0]), data: { include_full_description: true, include_basic_info: true }, onItem: (it) => {
    n++; const x = strip((it.basic_info?.short_description || '') + '\n' + (it.full_description_bbcode || it.full_description || '')); chars += x.length;
    const g = all.get(it.appid); const r = readNews({ title: '', contents: x, date: now, gid: 0 }); const m = LOOSE.exec(x);
    if (r) { hit++; const k = Math.max(0, x.search(/\bpaid\b|no longer be free|being free|付費|付费|收費|收费|有料|유료|платн/i)); console.log(`  ◇ ${headOf(it.appid, g)} → ${r.w || '日期不明'}　…${around(x, k, 170)}…`); }
    else if (m && near++ < 60) console.log(`  ？介紹 ${headOf(it.appid, g)} …${around(x, m.index, 110)}…`);
  } });
  console.log(`【介紹】查了 ${n} 款（平均 ${Math.round(chars / n)} 字），符合 ${hit}，可疑 ${near}　${sec()}`);
}
let asked = 0, fail = 0, hits = 0, loose = 0;
await pool(list.slice(0, TOP), 4, async ([id, g]) => {
  const r = await http.getJson(`${URLS.news}?appid=${id}&count=8&maxlength=6000&feeds=steam_community_announcements`, { deny: 403 }); asked++;
  if (asked % 1000 === 0) console.log(`  …${asked} 款　${sec()}　找到 ${hits}，可疑 ${loose}`);
  const news = r.ok && r.json?.appnews?.newsitems; if (!Array.isArray(news)) return void fail++;
  const x = pickSoon(news, now);
  if (x) { hits++; const n = news.find((y) => String(y.gid) === x.u); const body = (n.title + ' ｜ ' + n.contents).replace(/\s+/g, ' '); const k = Math.max(0, body.search(/\bpaid\b|no longer be free|won't be free|being free|付費|付费|收費|收费|有料|유료|платн|kostenpfl|payant|de pago|pago/i)); console.log(`  ◆ ${headOf(id, g)} → ${x.w || '日期不明'}　公告 ${day(n.date)}「${n.title}」\n      …${around(body, k, 190)}…`); return; }
  for (const n of news) { if (n.date < now - 120 * 86400) break; const body = (n.title + ' ｜ ' + n.contents).replace(/\s+/g, ' '); const m = LOOSE.exec(body); if (m) { loose++; console.log(`  ？ ${headOf(id, g)} ${day(n.date)}「${n.title}」…${around(body, m.index, 120)}…`); break; } }
});
console.log(`\n查了 ${asked} 款，失敗 ${fail}，找到 ${hits}，可疑 ${loose}　${sec()}`);
