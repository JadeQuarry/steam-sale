// 快改成付費的免費遊戲：開發者通常會先在 Steam 公告（或商店頁的介紹）說哪一天開始收費，在那之前領的人可以一直保留。
// Steam 沒有欄位可以查，只能讀文字來判斷。寧可漏掉，也不要把一直免費的遊戲說成要收費，所以規則訂得很嚴。
import { HOME, URLS } from './config.mjs';
import { pool } from './http.mjs';
import { getItems } from './steam.mjs';

const DAY = 86400;
const KEEP_DAYS = 120; // 只看幾天內的公告
const LATE_DAYS = 14; // 說好的日子過了幾天還是免費，就當作沒有要改
const YOUNG_DAYS = 365; // 介紹沒有日期，很久以前寫的不可信，所以只看幾天內推出的遊戲

// ───────── 從一則公告判斷 ─────────
const THING = String.raw`(?!\s*(?:only|dlcs?|content|items?|currenc|gems?|coins?|cosmetic|battle|season|event|pass|expansions?|mounts?|skins?|subscri|membership|access|add-?ons?|features?|users?|players?|packs?|bundles?|shop|services?|lodg|work|jobs?\b|leave\b|ads?\b|in (?:full|advance)|off\b|out\b|back\b|by\b))`;
const GO = String.raw`(?:go(?:es|ing)?(?: back to(?: being)?)?|return(?:s|ing)? to(?: being)?|becom(?:e|es|ing)|turn(?:s|ing)?(?: into)?|(?:switch|transition|mov|chang|convert)(?:e|es|ed|ing|s)?\b[^.!?\n]{0,40}?\bto(?: being)?)`;
const AFTER = String.raw`(?=\s*(?:[.,;:!?)\n]|$|to play\b|on steam\b|after\b|from\b|starting\b|as of\b|once\b|when\b|and\b|game\b|title\b|any\s?more\b))`;
const PAID = [
  // make it a paid game、turn it into a paid game、make the game paid
  /\b(?:mak(?:e|ing) (?:[^.,;:!?\n]{1,40}? )?|turn(?:s|ing)? [^.,;:!?\n]{1,40}? into )an? (?:fully )?paid (?:game|title|app|release|product|experience|model)\b/gi, new RegExp(String.raw`\bmak(?:e|ing) (?:it|(?:the|this|our) game) (?:fully )?paid\b${THING}`, 'gi'),
  new RegExp(String.raw`\b${GO}\s+(?:an? |the |its |our |fully |completely |original |previous )*(?:paid(?:[- ]to[- ]play)?|(?:pay|buy)[- ]to[- ]play)\b${THING}`, 'gi'),
  new RegExp(String.raw`\b(?:no longer (?:be |a )?(?:available for )?|(?:won't|will not) (?:be|stay|remain) |stop(?:s|ping)? being )free(?:[- ]to[- ]play)?\b${AFTER}`, 'gi'),
  /(?:改為|轉為|變成|改成|轉成|變為|改为|转为|变成|转成|变为)(?:一款)?(?:付費|收費|買斷|付费|收费|买断)/g,
  /(?:[將将會会起]|即將|即将)(?:開始|开始|正式)?(?:收費|收费)|不再免費|不再免费/g,
  /有料(?:化|(?:に|ゲームに|版に)(?:なり|変更|移行|切り替))/g, /유료(?:화|(?:로| 게임으로) (?:전환|변경))/g, /стан(?:ет|овится) платн/gi,
  /\b(?:wird|werden)\b[^.!?\n]{0,40}kostenpflichtig/gi, /\bdevien(?:t|dra)\b[^.!?\n]{0,15}payant/gi, /(?:será|pasará a ser|passará a ser|se volverá|vai ser|se tornará)[^.!?\n]{0,15}\b(?:de pago|pago)\b/gi,
];
// 前面有這些字，意思就相反了（例如 never going paid、不會改為付費）
const NOT = /(?:\b(?:never|not|no plans? (?:to|on)|without|instead of|rather than|avoid)\b|n't\b)[^.!?\n]{0,20}$|(?:不|不會|不会|從不|从不|絕不|绝不|不用|無須|无须|没有|沒有)$/i;
// 後來改變主意，說會一直免費
const STAY = /\b(?:game|it|we|demo|version)\b[^.!?\n]{0,30}\b(?:stay|remain|keep(?:ing)? it)(?:s|ing)?\b (?:completely |totally |100% )?free\b(?! (?:until|till|through|for))|永久免費|永久免费|一直免費|一直免费/i;

const clean = (s) => String(s || '').replace(/\[\/?[a-z*][^\]]*\]|<[^>]+>|\{STEAM_CLAN[^}]*\}\S*/gi, ' ').replace(/[’‘]/g, "'").replace(/[ \t\u00a0]+/g, ' ');

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`;
const ORD = String.raw`(\d{1,2})(?:st|nd|rd|th)?`;
const YEAR = String.raw`(?:,?\s*(20\d\d))?`;
const month = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
// 每一種寫法怎麼取出 [年, 月, 日]。只有數字的（12/29、29.12.2026）要分得出哪個是月份才算
const DATES = [
  [new RegExp(String.raw`\b${MON}\s*${ORD}\b(?!\s*:)${YEAR}`, 'gi'), (m) => [m[3], month(m[1]), m[2]]],
  [new RegExp(String.raw`\b${ORD}(?:\s+of)?\s+${MON}(?![a-z])${YEAR}`, 'gi'), (m) => [m[3], month(m[2]), m[1]]],
  [/(?:(20\d\d)\s*[年년]\s*)?(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日號号일]/g, (m) => [m[1], m[2], m[3]]],
  [/\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/g, (m) => [m[1], m[2], m[3]]],
  [/(?<![\d/.])(\d{1,2})[/.](\d{1,2})(?:[/.](20\d\d))?(?![\d/]|\.\d)/g, (m) => (m[1] > 12 === m[2] > 12 ? null : m[1] > 12 ? [m[3], m[2], m[1]] : [m[3], m[1], m[2]])],
];
// 找出文字裡的日期：{ i: 位置, end, w: 'YYYY-MM-DD' }。沒寫年份就取公告之後最近的那一天；離公告太遠的不算
function daysIn(text, from) {
  const out = [];
  for (const [re, get] of DATES) {
    for (const m of text.matchAll(re)) {
      const d = get(m);
      if (!d) continue;
      const [y, mo, da] = d.map(Number);
      const y0 = new Date(from * 1000).getUTCFullYear();
      for (const year of y ? [y] : [y0, y0 + 1]) {
        const t = new Date(Date.UTC(year, mo - 1, da));
        const gap = t / 1000 - from;
        if (t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== da || gap < -2 * DAY || gap > 200 * DAY) continue;
        out.push({ i: m.index, end: m.index + m[0].length, w: t.toISOString().slice(0, 10) });
        break;
      }
    }
  }
  return out;
}

// 一則公告有沒有說要改成付費。有的話回傳 { w: 哪一天（沒寫清楚就是空的）, u: 公告編號 }，沒有就是 null
export function readNews({ title, contents, date, gid }) {
  const text = `${clean(title)}\n${clean(contents)}`;
  const days = daysIn(text, date);
  let best = null;
  for (const re of PAID) {
    for (const m of text.matchAll(re)) {
      if (NOT.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
      // 日期取離這句話最近的，太遠的多半是在講別的事
      const near = days.map((d) => ({ w: d.w, gap: d.i >= m.index ? d.i - m.index - m[0].length : m.index - d.end })).filter((d) => d.gap <= 160).sort((a, b) => a.gap - b.gap)[0];
      if (!best || (near && near.gap < best.gap)) best = { w: near ? near.w : '', gap: near ? near.gap : Infinity };
    }
  }
  return best && { w: best.w, u: String(gid) };
}

// 一款遊戲的公告（新到舊都可以）：看最新說的那一則。回傳 { w, u, t: 公告時間 } 或 null
export function pickSoon(news, nowSec) {
  for (const n of [...news].sort((a, b) => b.date - a.date)) {
    if (n.date < nowSec - KEEP_DAYS * DAY) break;
    const r = readNews(n);
    if (!r) {
      if (STAY.test(`${clean(n.title)}\n${clean(n.contents)}`)) return null;
      continue;
    }
    const late = r.w ? (nowSec - Date.parse(r.w) / 1000) / DAY : 0;
    if (late > LATE_DAYS) return null;
    return { w: late > 1 ? '' : r.w, u: r.u, t: n.date }; // 日子剛過、但還沒收費：還是可以領，只是日期不準了
  }
  return null;
}

// ───────── 讀公告 ─────────
// 免費遊戲有兩萬多款，公告只能一款一款讀，所以每次更新讀一部分，從最久沒讀的開始；已經找到的每次都重讀。
// all＝現在的免費遊戲（編號 → 基本資料）；last＝{ at: 編號 → 上次讀的時間, hits: 找到的 }。回傳新的 { at, hits }
// hits＝編號 → { w: 哪一天, u: 公告編號（只寫在介紹裡的是空的）, t: 公告時間, g: 基本資料 }
export async function findSoon(http, { all, last, nowSec, lim, expired = () => false, log = () => {} }) {
  const hour = Math.floor(nowSec / 3600);
  const before = last.at || {};
  const hits = {};
  const at = {};
  const known = Object.keys(last.hits || {}).map(Number).filter((id) => all.has(id)); // 已經收費或下架的就不在 all 裡了
  const rest = [...all].filter(([id, g]) => g.r >= lim('NEWS_REVIEWS') && !known.includes(id)).map(([id]) => id)
    .sort((a, b) => (before[a] || 0) - (before[b] || 0) || all.get(b).r - all.get(a).r);
  for (const id of [...known, ...rest]) if (before[id]) at[id] = before[id];
  for (const id of known) hits[id] = { ...last.hits[id], g: all.get(id) };
  let ok = 0;
  let fail = 0;
  let shut = 0; // 連續幾款回 403
  await pool([...known, ...rest.slice(0, lim('NEWS_LOOKUPS'))], 4, async (id) => {
    if (expired() || fail >= 50 || shut >= 30) return;
    const r = await http.getJson(`${URLS.news}?appid=${id}&count=8&maxlength=6000&feeds=steam_community_announcements`, { deny: 403 });
    // 有些遊戲的公告沒有公開，會回 403；連續很多款都這樣，才是真的不給連
    if (r.status === 403) {
      shut++;
      at[id] = hour;
      return;
    }
    shut = 0;
    const news = r.ok && r.json && r.json.appnews && r.json.appnews.newsitems;
    if (!Array.isArray(news)) return void fail++; // 沒讀到的維持上次的樣子，下次再讀
    ok++;
    at[id] = hour;
    const x = pickSoon(news, nowSec);
    if (x) hits[id] = { ...x, g: all.get(id) };
    else delete hits[id];
  });
  // 有些開發者只寫在商店頁的介紹裡。一次能查 100 款，所以每次都全部看；公告有寫的以公告為準
  const young = [...all].filter(([id, g]) => g.r >= lim('NEWS_REVIEWS') && g.d > nowSec / 86400 - YOUNG_DAYS && !hits[id]).map(([id]) => id);
  const looked = new Set();
  await getItems(http, {
    cc: HOME, lang: 'english', ids: young, data: { include_full_description: true }, expired,
    onItem: (it) => {
      looked.add(it.appid);
      const r = readNews({ title: '', contents: it.full_description_bbcode, date: nowSec, gid: '' });
      if (r) hits[it.appid] = { ...r, t: nowSec, g: all.get(it.appid) };
    },
  });
  for (const id of known) if (!hits[id] && !last.hits[id].u && !looked.has(id)) hits[id] = { ...last.hits[id], g: all.get(id) }; // 這次沒查到介紹的，沿用上次的
  const found = Object.values(hits);
  log(`  讀了 ${ok} 款的公告${fail ? `（${fail} 款沒讀到）` : ''}，還有 ${rest.filter((id) => !at[id]).length} 款沒讀過；快改成付費的 ${found.length} 款${found.length ? '：' : ''}${found.map((x) => `${x.g.n}（${x.w || '沒寫日期'}）`).join('、')}`);
  return { at, hits };
}
