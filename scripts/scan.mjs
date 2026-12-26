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
// 只查介紹：印出是哪一句中的
let n = 0, hit = 0;
await getItems(http, { cc: 'TW', lang: 'english', ids: list.map((x) => x[0]), data: { include_full_description: true, include_basic_info: true }, onItem: (it) => {
  n++; const raw = (it.basic_info?.short_description || '') + '\n' + (it.full_description_bbcode || it.full_description || '');
  const r = readNews({ title: '', contents: raw, date: now, gid: 0 }); if (!r) return;
  hit++; const g = all.get(it.appid);
  const x = String(raw).replace(/\[\/?[a-z*][^\]]*\]|<[^>]+>/gi, '\n').replace(/[ \t]+/g, ' ');
  const say = x.split(/(?<=[.!?。！？\n])/).map((y, k, a) => (readNews({ title: '', contents: y, date: now, gid: 0 }) ? ((a[k - 1] || '') + '【' + y.trim() + '】' + (a[k + 1] || '')).replace(/\s+/g, ' ').slice(0, 420) : '')).filter(Boolean);
  console.log(`  ◇ ${headOf(it.appid, g)} 上市 ${g.d ? new Date(g.d * 86400000).toISOString().slice(0, 10) : '不明'} → ${r.w || '日期不明'}\n      ${say.join(' ／ ') || '（要合起來才中）'}`);
} });
console.log(`【介紹】查了 ${n} 款，符合 ${hit}　${sec()}`);
