// 收藏特價通知：用假的資料庫、假的網站資料、假的手機跑完整流程，不會連網。
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { loadKeys, open } from '../lib/push.mjs';
import { makerId, makerShard } from '../lib/makers.mjs';
import { run } from '../lib/notify.mjs';
import '../../site/push.js';

const { seal } = globalThis.SSPush;
const KEYS = loadKeys('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw.q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94');
const CFG = { apiKey: 'k', projectId: 'demo', push: { sign: KEYS.signPub, box: KEYS.boxPub } };
const NOW = new Date('2026-12-26T01:00:00Z'); // 臺灣早上九點
const S = NOW / 1000;
const DAY = 86400;
const END = Date.parse('2027-01-04T18:00:00Z') / 1000; // 臺灣 1/5 凌晨兩點

// 假手機：能收通知，也能把內容解開來看
class Phone {
  constructor(name) {
    this.endpoint = `https://web.push.apple.com/${name}`;
    this.dh = crypto.createECDH('prime256v1');
    this.dh.generateKeys();
    this.auth = crypto.randomBytes(16);
    this.got = [];
    this.status = 201;
  }
  get keys() { return { endpoint: this.endpoint, p256dh: this.dh.getPublicKey().toString('base64url'), auth: this.auth.toString('base64url') }; }
  receive(body) {
    if (this.status !== 201) return this.status;
    const kdf = (ikm, salt, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n));
    const [salt, pub] = [body.subarray(0, 16), body.subarray(21, 86)];
    const ikm = kdf(this.dh.computeSecret(pub), this.auth, Buffer.concat([Buffer.from('WebPush: info\0'), this.dh.getPublicKey(), pub]), 32);
    const d = crypto.createDecipheriv('aes-128-gcm', kdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), kdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
    d.setAuthTag(body.subarray(-16));
    const m = JSON.parse(Buffer.concat([d.update(body.subarray(86, -16)), d.final()]).subarray(0, -1));
    assert.equal(m.web_push, 8030, '新版 iPhone 認得的格式');
    assert.ok(body.length < 4096);
    this.got.push(m.notification);
    return 201;
  }
  take() { return this.got.splice(0).map((n) => ({ t: n.title, b: n.body, u: n.navigate })); }
}

// 假的世界：pc＝{ 編號: { n, tw: [現價, 原價, 折扣, 截止] 或 [定價], f, w: [之前最低, 哪一天, 史低標籤] } }；
//           sw＝{ 代碼: { n, c: { 地區: [原價, 特價, 截止, 史低標籤] } } 或 { r: 新代碼 } }
class World {
  constructor() {
    this.docs = new Map();
    this.phones = new Map();
    this.config = {};
    this.down = new Set();
    this.pc = {};
    this.free = {}; // SSShop PC 的限時免費：{ gift, soon, week, dlc }
    this.sw = {};
    this.lines = [];
    this.state = {};
    this.fetch = this.fetch.bind(this);
  }
  async add(id, phone, f, { k = {}, at = '2026-12-25T00:00:00Z', box = KEYS.boxPub, u = 'dev-' + id, c } = {}) {
    this.phones.set(phone.endpoint, phone);
    this.docs.set(id, { d: await seal(box, id, { s: phone.keys, f, k, u, c }), at });
  }
  makers = {}; // 網站 → { 廠商代號: [遊戲代碼] }
  async fetch(url, o = {}) {
    const json = (x) => new Response(JSON.stringify(x), { status: 200 });
    const u = new URL(url);
    if (this.phones.has(url)) {
      const status = this.phones.get(url).receive(Buffer.from(o.body));
      return new Response(status === 201 ? null : JSON.stringify({ reason: 'SomeReason', url }), { status });
    }
    if ([...this.down].some((x) => url.includes(x))) return new Response('x', { status: 500 });
    if (u.pathname.endsWith(':runQuery')) {
      const q = JSON.parse(o.body).structuredQuery;
      assert.ok(q.limit <= 300);
      const after = q.startAt ? q.startAt.values[0].referenceValue.split('/').pop() : '';
      const rows = [...this.docs].sort(([a], [b]) => (a < b ? -1 : 1)).filter(([id]) => id > after).slice(0, q.limit);
      return json(rows.length ? rows.map(([id, x]) => ({ document: { name: `projects/demo/databases/(default)/documents/push/${id}`, fields: { d: { stringValue: x.d }, at: { timestampValue: x.at } } } })) : [{ readTime: 'x' }]);
    }
    if (u.pathname.endsWith(':batchGet')) {
      const enc = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } });
      return json(JSON.parse(o.body).documents.map((name) => { const v = this.config[name.split('/').pop()]; return v ? { found: { name, fields: enc(v).mapValue.fields } } : { missing: name }; }));
    }
    const m = u.pathname.match(/^\/(steam|eshop)-sale\/data\/(.+)$/);
    if (!m) return new Response('x', { status: 404 });
    const mk = m[2].match(/^mk\/(\d+)\.json$/);
    if (mk) return json(Object.fromEntries(Object.entries(this.makers[m[1]] || {}).filter(([id]) => makerShard(id, 8) === Number(mk[1])).map(([id, k]) => [id, { m: 'x', k, n: k.map(String) }])));
    if (m[1] === 'steam') {
      if (m[2] === 'meta.json') return json({ updated: NOW.toISOString(), home: 'TW', shards: 4, mk: 8, countries: [{ cc: 'HK', div: 100, ok: true }, { cc: 'TW', div: 1, ok: true }] });
      if (m[2] === 'free.json') return json({ id: [], gift: [], soon: [], week: [], dlc: [], ...this.free });
      const n = Number(m[2].match(/cmp\/(\d+)\.json/)[1]);
      const E = [];
      const G = {};
      for (const [id, g] of Object.entries(this.pc)) {
        if (Math.floor(id / 10) % 4 !== n) continue;
        const p = g.tw && g.tw.length > 1 ? [...g.tw.slice(0, 3), E.push(g.tw[3]) - 1] : g.tw;
        G[id] = { n: g.n, f: g.f || 0, p: [[9900, 19900, 50, E.push(END) - 1], ...(p ? [p] : [])], ...(g.w ? { w: g.w } : {}) };
      }
      return json({ E, G });
    }
    const shard = (key, n) => [...key].reduce((x, ch) => (x * 31 + ch.charCodeAt(0)) >>> 0, 0) % n;
    if (m[2] === 'meta.json') return json({ updated: NOW.toISOString(), shards: 4, mk: 8, rates: { TWD: 1, HKD: 4, JPY: 0.2, USD: 32 }, countries: [{ cc: 'TW', name: '臺灣', cur: 'TWD' }, { cc: 'HK', name: '香港', cur: 'HKD' }, { cc: 'JP', name: '日本', cur: 'JPY' }, { cc: 'US', name: '美國', cur: 'USD' }] });
    const n = Number(m[2].match(/cmp\/(\d+)\.json/)[1]);
    return json(Object.fromEntries(Object.entries(this.sw).filter(([k]) => shard(k, 4) === n).map(([k, g]) => [k, g.r ? g : { n: g.n, c: Object.fromEntries(Object.entries(g.c).map(([cc, [reg, sale, end, flag]]) => [cc, [parseInt(k, 36), reg, sale || 0, end || 0, ...(flag === undefined ? [] : [-1, 0, flag])]])) }])));
  }
  async go(now = NOW, opt = {}) {
    const next = await run({ keys: KEYS, cfg: CFG, fetch: this.fetch, state: this.state, now, wait: 0, log: (x) => this.lines.push(x), ...opt });
    if (next) this.state = JSON.parse(JSON.stringify(next));
    return next;
  }
}
const later = (days) => new Date(+NOW + days * DAY * 1000);

test('手機加密、程式解密；換了文件編號就解不開', async () => {
  const data = { s: { endpoint: 'https://web.push.apple.com/a' }, f: [1145350, '中文'], k: {} };
  const d = await seal(KEYS.boxPub, 'pc_U1', data);
  assert.deepEqual(open(KEYS, 'pc_U1', d), data);
  assert.throws(() => open(KEYS, 'pc_U2', d));
});

test('剛開啟：只傳一則確認，說現在有幾款在特價；不會把已經在特價的一款款重報', async () => {
  const w = new World();
  const p = new Phone('a');
  w.pc = { 10: { n: '甲', tw: [70, 100, 30, END] }, 20: { n: '乙', tw: [100] }, 30: { n: '丙', tw: [50, 100, 50, END] } };
  await w.add('pc_U1', p, [10, 20, 30]);
  await w.go();
  assert.deepEqual(p.take(), [{ t: '特價通知已開啟', b: '收藏的 3 款裡，現在有 2 款正在特價。之後有遊戲開始特價，會在這裡通知你。', u: 'https://jadequarry.github.io/steam-sale/#fav' }]);
  await w.go(later(1));
  assert.deepEqual(p.take(), [], '隔天沒有新的特價就不吵');
});

test('SSShop PC：開始特價通知一次，同一波不重複；結束後再特價會再通知', async () => {
  const w = new World();
  const p = new Phone('a');
  w.pc = { 1145350: { n: 'Hades II', tw: [646] }, 20: { n: '乙', tw: [100] } };
  await w.add('pc_U1', p, [1145350, 20]);
  await w.go();
  p.take();
  w.pc[1145350].tw = [452, 646, 30, END];
  await w.go(later(1));
  assert.deepEqual(p.take(), [{ t: 'Hades II　−30%', b: 'NT$452（原價 NT$646），1/5 02:00 截止', u: 'https://jadequarry.github.io/steam-sale/#g/1145350' }]);
  await w.go(later(2));
  await w.go(later(3));
  assert.deepEqual(p.take(), []);
  w.pc[1145350].tw = [646];
  await w.go(later(4));
  w.pc[1145350].tw = [323, 646, 50, 0];
  await w.go(later(5));
  assert.deepEqual(p.take().map((x) => [x.t, x.b]), [['Hades II　−50%', 'NT$323（原價 NT$646）']]);
  // 截止時間過了、資料還沒更新：不算特價
  w.pc[20].tw = [50, 100, 50, S + 100];
  await w.go(later(6));
  assert.deepEqual(p.take(), []);
});

test('限時免費寫成免費；一次超過三款就合成一則', async () => {
  const w = new World();
  const p = new Phone('a');
  for (let i = 1; i <= 6; i++) w.pc[i * 10] = { n: `遊戲${i}`, tw: [100] };
  await w.add('pc_U1', p, [10, 20, 30, 40, 50, 60]);
  await w.go();
  p.take();
  w.pc[10].tw = [0, 100, 100, END];
  await w.go(later(1));
  assert.deepEqual(p.take().map((x) => [x.t, x.b]), [['遊戲1　限時免費', '現在領取就是你的（原價 NT$100），1/5 02:00 截止']]);
  for (let i = 2; i <= 6; i++) w.pc[i * 10].tw = [100 - i * 10, 100, i * 10, END];
  await w.go(later(2));
  assert.deepEqual(p.take(), [{ t: '收藏的 5 款開始特價', b: '遊戲6 −60%、遊戲5 −50%、遊戲4 −40%、遊戲3 −30% 等', u: 'https://jadequarry.github.io/steam-sale/#fav' }]);
});

test('加收藏時就已經在特價的不通知；之後結束又開始就會', async () => {
  const w = new World();
  const p = new Phone('a');
  w.pc = { 10: { n: '甲', tw: [100] }, 20: { n: '乙', tw: [50, 100, 50, END] } };
  await w.add('pc_U1', p, [10]);
  await w.go();
  p.take();
  await w.add('pc_U1', p, [10, 20], { k: { 20: S + 3600 } });
  await w.go(later(1));
  assert.deepEqual(p.take(), []);
  w.pc[20].tw = [100];
  await w.go(later(2));
  w.pc[20].tw = [40, 100, 60, END];
  await w.go(later(3));
  assert.deepEqual(p.take().map((x) => x.t), ['乙　−60%']);
});

test('通知標題帶新史低／平史低；管理員關掉「史低」就不帶，一次很多款合成一則的也不帶', async () => {
  const w = new World();
  const pc = new Phone('a');
  const sw = new Phone('b');
  w.pc = { 10: { n: '甲', tw: [100] }, 20: { n: '乙', tw: [100] }, 30: { n: '丙', tw: [100] } };
  const c = { TW: [1000], JP: [5500], US: [30] };
  w.sw = { h1: { n: ['薩爾達'], c } };
  await w.add('pc_U1', pc, [10, 20, 30]);
  await w.add('sw_U1', sw, ['h1']);
  await w.go();
  pc.take();
  sw.take();
  w.pc[10] = { n: '甲', tw: [40, 100, 60, END], w: [50, 20800, 2] };
  w.pc[20] = { n: '乙', tw: [50, 100, 50, END], w: [50, 20800, 1] };
  w.pc[30] = { n: '丙', tw: [70, 100, 30, END], w: [50, 20800, 0] };
  c.US = [30, 24, END, 2]; // 最便宜的是日本，標籤要跟著日本
  c.JP = [5500, 2750, END, 1];
  await w.go(later(1));
  assert.deepEqual(pc.take().map((x) => x.t), ['丙　−30%', '乙　−50%・平史低', '甲　−60%・新史低']);
  assert.deepEqual(sw.take().map((x) => x.t), ['薩爾達　−50%・平史低']);

  // 管理員關掉「史低」
  const off = new World();
  const p2 = new Phone('c');
  const s2 = new Phone('d');
  off.config = { pcsite: { off: ['low'] }, site: { off: ['low'] } };
  off.pc = { 10: { n: '甲', tw: [100] } };
  off.sw = { h1: { n: ['薩爾達'], c: { TW: [1000] } } };
  await off.add('pc_U1', p2, [10]);
  await off.add('sw_U1', s2, ['h1']);
  await off.go();
  p2.take();
  s2.take();
  off.pc[10] = { n: '甲', tw: [40, 100, 60, END], w: [50, 20800, 2] };
  off.sw.h1.c.TW = [1000, 500, END, 2];
  await off.go(later(1));
  assert.deepEqual([p2.take().map((x) => x.t), s2.take().map((x) => x.t)], [['甲　−60%'], ['薩爾達　−50%']]);

  // 一次超過三款：合成一則，維持簡短
  const many = new World();
  const p3 = new Phone('e');
  many.pc = Object.fromEntries([1, 2, 3, 4].map((k) => [k * 10, { n: `遊戲${k}`, tw: [100] }]));
  await many.add('pc_U1', p3, [10, 20, 30, 40]);
  await many.go();
  p3.take();
  for (const k of [1, 2, 3, 4]) many.pc[k * 10] = { n: `遊戲${k}`, tw: [100 - k * 10, 100, k * 10, END], w: [95, 20800, 2] };
  await many.go(later(1));
  assert.deepEqual(p3.take().map((x) => [x.t, x.b]), [['收藏的 4 款開始特價', '遊戲4 −40%、遊戲3 −30%、遊戲2 −20%、遊戲1 −10%']]);
});

test('SSShop（Switch）：寫最便宜的地區；別區更便宜時再通知一次，比較貴的不吵', async () => {
  const w = new World();
  const p = new Phone('a');
  const c = { TW: [1000], HK: [250], JP: [5500], US: [30] };
  w.sw = { h1: { n: ['', '薩爾達'], c }, old: { r: 'h1' }, e9: { n: ['別款'], c: { US: [20] } } };
  await w.add('sw_U1', p, ['old', 'e9']); // 舊代碼會轉到新的
  await w.go();
  assert.equal(p.take()[0].b, '收藏的 2 款現在都沒有特價，開始特價時會在這裡通知你。');
  c.US = [30, 24, END];
  c.HK = [250, 220, END];
  await w.go(later(1));
  assert.deepEqual(p.take(), [{ t: '薩爾達　−20%', b: '美國約 NT$768（原價約 NT$960），1/5 02:00 截止。另外 1 區也開始特價', u: 'https://jadequarry.github.io/eshop-sale/#g/h1' }]);
  c.TW = [1000, 900, END]; // 比美國貴：不通知
  await w.go(later(2));
  assert.deepEqual(p.take(), []);
  c.JP = [5500, 2750, END]; // 變成最便宜：通知
  await w.go(later(3));
  assert.deepEqual(p.take().map((x) => [x.t, x.b]), [['薩爾達　−50%', '日本約 NT$550（原價約 NT$1,100），1/5 02:00 截止']]);
  c.JP = [5500]; // 日本結束，其他早就在特價：不是新的，不通知
  await w.go(later(4));
  assert.deepEqual(p.take(), []);
});

test('SSShop：只看選好的國家；之後改選別的國家，不會把早就開始的特價一次跳出來', async () => {
  const w = new World();
  const p = new Phone('a');
  const c = { TW: [1000], HK: [250], JP: [5000], US: [10] };
  w.sw = { h1: { n: ['薩爾達'], c }, h2: { n: ['美國獨賣'], c: { US: [20, 10, END] } } };
  const reg = (list) => w.add('sw_U1', p, ['h1', 'h2'], { c: list });
  await reg(['TW', 'JP']);
  await w.go();
  assert.equal(p.take()[0].b, '收藏的 2 款現在都沒有特價，開始特價時會在這裡通知你。', '沒選的國家在特價不算');
  c.US = [10, 5, END]; // 沒選美國
  await w.go(later(1));
  assert.deepEqual(p.take(), []);
  c.TW = [1000, 900, END];
  c.JP = [5000, 4000, END];
  await w.go(later(2));
  assert.deepEqual(p.take().map((x) => [x.t, x.b]), [['薩爾達　−20%', '日本約 NT$800（原價約 NT$1,000），1/5 02:00 截止。另外 1 區也開始特價']], '更便宜的美國也不會被提到');
  await reg(['TW', 'JP', 'US']); // 後來加選美國，那時早就在特價了
  await w.go(later(3));
  assert.deepEqual(p.take(), []);
  c.US = [10];
  await w.go(later(4));
  c.US = [10, 4, END]; // 下一波
  await w.go(later(5));
  assert.deepEqual(p.take().map((x) => x.t), ['薩爾達　−60%']);
  await w.add('sw_U1', p, ['h1', 'h2'], { c: ['亂寫', 5] }); // 看不懂的當作沒選，全部都看
  c.HK = [250, 25, END];
  await w.go(later(6));
  assert.deepEqual(p.take().map((x) => x.t), ['薩爾達　−90%']);
});

test('特價的地區不是最便宜的：還是通知，並寫出目前最便宜的是哪一區', async () => {
  const w = new World();
  const p = new Phone('a');
  const c = { TW: [1000], JP: [2000] };
  w.sw = { h1: { n: ['甲'], c } };
  await w.add('sw_U1', p, ['h1']);
  await w.go();
  p.take();
  c.TW = [1000, 800, END];
  await w.go(later(1));
  assert.deepEqual(p.take().map((x) => x.b), ['臺灣 NT$800（原價 NT$1,000），1/5 02:00 截止。目前最便宜的是日本，約 NT$400']);
});

test('管理員隱藏的、關掉成人向時的成人向遊戲，不會出現在通知裡', async () => {
  const w = new World();
  const p = new Phone('a');
  const q = new Phone('b');
  w.pc = { 730: { n: '藏起來', tw: [1, 2, 50, END] }, 10: { n: '成人', tw: [1, 2, 50, END], f: 64 }, 20: { n: '普通', tw: [1, 2, 50, END] } };
  w.sw = { h1: { n: ['藏'], c: { TW: [2, 1, END] } }, h2: { n: ['普'], c: { TW: [2, 1, END] } } };
  w.config = { pcsite: { off: ['adult'] }, pcgames: { g: { estka: { n: 'x', h: 1 } } }, games: { g: { e5: { n: 'x', h: 1, k: ['h1', 'e5'] } } } };
  await w.add('pc_U1', p, [730, 10, 20]);
  await w.add('sw_U1', q, ['h1', 'h2']);
  await w.go();
  assert.match(p.take()[0].b, /^收藏的 1 款裡，現在有 1 款/);
  assert.match(q.take()[0].b, /^收藏的 1 款裡，現在有 1 款/);
});

test('廠商黑名單上的遊戲不會出現在通知裡，兩個網站的名單分開', async () => {
  const w = new World();
  const p = new Phone('a');
  const q = new Phone('b');
  const bad = makerId('17Studio');
  const other = makerId('別家');
  w.pc = { 730: { n: '黑名單', tw: [1, 2, 50, END] }, 20: { n: '普通', tw: [1, 2, 50, END] } };
  w.sw = { h1: { r: 'e1' }, e1: { n: ['黑名單'], c: { TW: [2, 1, END] } }, h2: { n: ['普'], c: { TW: [2, 1, END] } }, h3: { n: ['也普'], c: { TW: [2, 1, END] } } };
  w.makers = { steam: { [bad]: [730], [other]: [20] }, eshop: { [bad]: ['e1'], [other]: ['h3'] } };
  w.config = { pcgames: { g: { ['mk_' + bad]: { v: 1 } } }, games: { g: { ['mk_' + bad]: { v: 1 } } } };
  await w.add('pc_U1', p, [730, 20]);
  await w.add('sw_U1', q, ['h1', 'h2', 'h3']);
  await w.go();
  assert.match(p.take()[0].b, /^收藏的 1 款裡，現在有 1 款/);
  assert.match(q.take()[0].b, /^收藏的 2 款裡，現在有 2 款/);
});

test('半夜不發，等到早上；手動執行不受限制', async () => {
  const w = new World();
  const p = new Phone('a');
  w.pc = { 10: { n: '甲', tw: [100] } };
  await w.add('pc_U1', p, [10]);
  for (const t of ['2026-12-25T18:40:00Z', '2026-12-25T14:10:00Z', '2026-12-26T00:20:00Z']) assert.equal(await w.go(new Date(t)), null);
  assert.deepEqual([p.take(), w.state], [[], {}]);
  assert.ok(await w.go(new Date('2026-12-26T00:53:00Z')), '臺灣早上 8:53');
  assert.equal(p.take().length, 1);
  assert.ok(await w.go(new Date('2026-12-25T18:40:00Z'), { force: true }));
});

test('送不出去：下次再試；已經失效的不再送；別人的手機照常收到', async () => {
  const w = new World();
  const [p, q] = [new Phone('a'), new Phone('b')];
  w.pc = { 10: { n: '甲', tw: [100] } };
  await w.add('pc_U1', p, [10]);
  await w.add('pc_U2', q, [10]);
  await w.go();
  p.take();
  q.take();
  w.pc[10].tw = [50, 100, 50, END];
  p.status = 503;
  w.lines = [];
  await w.go(later(1));
  assert.equal(q.take().length, 1);
  assert.ok(w.lines.some((x) => x.includes('web.push.apple.com 回覆 HTTP 503 SomeReason')), w.lines.join('\n'));
  assert.ok(!w.lines.join().includes(p.endpoint));
  p.status = 201;
  await w.go(later(1.2));
  assert.deepEqual([p.take().map((x) => x.t), q.take()], [['甲　−50%'], []]);
  p.status = 410;
  w.pc[10].tw = [100];
  await w.go(later(2));
  w.pc[10].tw = [50, 100, 50, END];
  await w.go(later(3));
  p.status = 201;
  await w.go(later(4));
  assert.deepEqual(p.take(), [], '失效的位址記下來，不再送');
});

test('一時送不出去：當場再試，不用等到隔天', async () => {
  const w = new World();
  const p = new Phone('a');
  w.pc = { 10: { n: '甲', tw: [100] } };
  await w.add('pc_U1', p, [10]);
  const real = p.receive.bind(p);
  let bad = 2;
  p.receive = (body) => (bad-- > 0 ? 503 : real(body));
  await w.go();
  assert.deepEqual(p.take().map((x) => x.t), ['特價通知已開啟']);
  assert.ok(w.lines.some((x) => x.includes('送出 1 則') && !x.includes('沒送成功')), w.lines.join('\n'));
});

test('網站資料讀不到：這次跳過，恢復後不會把舊的特價重報', async () => {
  const w = new World();
  const p = new Phone('a');
  const q = new Phone('b');
  w.pc = { 10: { n: '甲', tw: [50, 100, 50, END] } };
  w.sw = { h1: { n: ['乙'], c: { TW: [2, 1, END] } } };
  await w.add('pc_U1', p, [10]);
  await w.add('sw_U1', q, ['h1']);
  await w.go();
  p.take();
  q.take();
  w.down.add('/steam-sale/data/');
  await w.go(later(1));
  w.down.clear();
  await w.go(later(2));
  assert.deepEqual([p.take(), q.take()], [[], []]);
  // 資料裡有一款壞掉：整個網站先跳過，一則都不發，修好後再發
  const r = new Phone('c');
  w.sw.h2 = { n: ['丙'], c: { TW: [2] } };
  await w.add('sw_A0', r, ['h2']);
  await w.go(later(3));
  r.take();
  w.sw.h2.c = { TW: [2, 1, END] };
  w.sw.h1.n = null;
  await w.go(later(4));
  assert.deepEqual([q.take(), r.take()], [[], []]);
  w.sw.h1.n = ['乙'];
  await w.go(later(5));
  assert.deepEqual([q.take(), r.take().map((x) => x.t)], [[], ['丙　−50%']]);
  w.down.add(':runQuery');
  await assert.rejects(w.go(later(6)), /登記名單/);
});

test('同一台裝置重複登記只發一次；亂填的、解不開的、位址不對的都略過', async () => {
  const w = new World();
  const p = new Phone('a');
  w.pc = { 10: { n: '甲', tw: [100] } };
  await w.add('pc_U1', p, [10], { at: '2026-12-01T00:00:00Z' });
  await w.add('pc_U2', p, [10], { at: '2026-12-20T00:00:00Z' });
  w.docs.set('pc_U3', { d: 'abc', at: '' });
  w.docs.set('xx_U4', { d: 'abc', at: '' });
  const evil = new Phone('z');
  evil.endpoint = 'https://example.com/steal';
  await w.add('pc_U5', evil, [10]);
  await w.add('pc_U6', new Phone('c'), { length: 9 });
  await w.go();
  assert.equal(p.take().length, 1);
  assert.equal(evil.got.length, 0);
});

test('手機換了通知位址或身分：不會重新打招呼，也不會把通知過的再報一次', async () => {
  const w = new World();
  const [p, q] = [new Phone('a'), new Phone('b')];
  w.pc = { 10: { n: '甲', tw: [50, 100, 50, END] }, 20: { n: '乙', tw: [100] } };
  await w.add('pc_U1', p, [10, 20], { u: 'same' });
  await w.go();
  p.take();
  await w.add('pc_U1', q, [10, 20], { u: 'same' }); // 位址換了
  await w.go(later(1));
  await w.add('pc_U2', q, [10, 20], { u: 'same', at: '2026-12-28T00:00:00Z' }); // 身分也換了，舊的那筆還在
  await w.go(later(2));
  assert.deepEqual([p.take(), q.take()], [[], []]);
  w.pc[20].tw = [80, 100, 20, END];
  await w.go(later(3));
  assert.deepEqual(q.take().map((x) => x.t), ['乙　−20%'], '只發一次，發到新的位址');
  await w.add('pc_U2', q, [10, 20], { u: 'again', at: '2026-12-29T00:00:00Z' }); // 關掉再開
  await w.go(later(4));
  assert.deepEqual(q.take().map((x) => x.t), ['特價通知已開啟']);
});

test('公開的紀錄和狀態檔裡，看不到位址、裝置代碼、收藏了什麼', async () => {
  const w = new World();
  const p = new Phone('SECRETPATH');
  w.pc = { 1145350: { n: 'Hades II', tw: [452, 646, 30, END] } };
  await w.add('pc_UIDUIDUID', p, [1145350], { u: 'RANDOMCODE' });
  await w.go();
  const all = w.lines.join('\n') + JSON.stringify(w.state);
  for (const x of ['SECRETPATH', 'UIDUIDUID', 'RANDOMCODE', '1145350', 'Hades']) assert.ok(!all.includes(x), x);
  assert.ok(w.lines.some((x) => x.includes('SSShop PC') && x.includes('1')), w.lines.join('\n'));
});

// ───────── 新的限時免費（只有 SSShop PC） ─────────
const g = (id, n, o) => ({ id, n, r: 500, q: 90, f: 0, ...o });

test('SSShop PC：有新的限時免費遊戲就通知一次；追加內容不通知；任天堂版的裝置不會收到', async () => {
  const w = new World();
  const [p, q] = [new Phone('a'), new Phone('b')];
  w.pc = { 10: { n: '甲', tw: [100] } };
  w.free = { gift: [g(500, '早就在送的', { o: 300, t: END })] };
  await w.add('pc_U1', p, [10]);
  await w.add('sw_U2', q, []);
  await w.go();
  assert.deepEqual(p.take().map((x) => x.b), ['收藏的 1 款現在都沒有特價，開始特價時會在這裡通知你。現在有 1 款限時免費，在「免費」頁最上面。']);
  q.take();
  w.free = {
    gift: [g(500, '早就在送的', { o: 300, t: END }), g(501, 'Vampire Night', { o: 488, t: END })],
    soon: [g(502, 'Pug Runner', { w: '2027-01-12', u: '1' }), g(503, 'Someday', { w: '', u: '2' })],
    dlc: [{ id: 900, n: '角色包', f: 0, o: 122, t: END, pid: 10, pn: '甲' }],
  };
  await w.go(later(1));
  assert.deepEqual(p.take(), [
    { t: 'Someday　快改成付費', b: '開發者說之後會收費，現在領了就一直是你的。', u: 'https://jadequarry.github.io/steam-sale/#g/503' },
    { t: 'Pug Runner　快改成付費', b: '1/12 起要收費，現在領了就一直是你的。', u: 'https://jadequarry.github.io/steam-sale/#g/502' },
    { t: 'Vampire Night　限時免費', b: '現在領取就是你的（原價 NT$488），1/5 02:00 截止', u: 'https://jadequarry.github.io/steam-sale/#g/501' },
  ], '能領的最後送，手機上排最上面');
  assert.deepEqual(q.take(), []);
  await w.go(later(2));
  assert.deepEqual(p.take(), [], '同一款不重複');
  w.free = { week: [g(504, 'Big Shooter', { s: 990, t: S + 4 * DAY })] };
  await w.go(later(3));
  assert.deepEqual(p.take(), [{ t: 'Big Shooter　免費週末', b: '可以免費玩到 12/30 09:00，之後要買才能繼續。', u: 'https://jadequarry.github.io/steam-sale/#g/504' }]);
  w.free = { gift: [g(501, 'Vampire Night', { o: 488, t: END + 40 * DAY })] };
  await w.go(later(30));
  assert.equal(p.take().length, 1, '送完之後又送一次，會再通知');
});

test('限時免費超過三款合成一則，點了直接到限時免費；跟收藏的特價分開講', async () => {
  const w = new World();
  const p = new Phone('a');
  w.pc = { 10: { n: '甲', tw: [100] } };
  await w.add('pc_U1', p, [10]);
  await w.go();
  p.take();
  w.pc[10].tw = [50, 100, 50, END];
  w.free = { gift: [g(501, 'A', { o: 100, t: END }), g(502, 'B', { o: 100, t: END })], soon: [g(503, 'C', { w: '', u: '1' })], week: [g(504, 'D', { s: 100, t: END })] };
  await w.go(later(1));
  assert.deepEqual(p.take(), [
    { t: '4 款新的限時免費', b: 'A 限時免費、B 限時免費、C 快改成付費、D 免費週末', u: 'https://jadequarry.github.io/steam-sale/#gift' },
    { t: '甲　−50%', b: 'NT$50（原價 NT$100），1/5 02:00 截止', u: 'https://jadequarry.github.io/steam-sale/#g/10' },
  ]);
});

test('限時免費的通知：成人向、隱藏的、黑名單的不講；冷門或評價不好的「快改成付費」也不吵；收藏的只講一次', async () => {
  const w = new World();
  const p = new Phone('a');
  w.pc = { 10: { n: '收藏的', tw: [100] } };
  await w.add('pc_U1', p, [10]);
  await w.go();
  p.take();
  w.config = { pcgames: { g: { [`est${(502).toString(36)}`]: { h: 1 }, [`mk_${makerId('壞廠商')}`]: { v: 1 } } } };
  w.makers = { steam: { [makerId('壞廠商')]: [503] } };
  w.pc[10].tw = [0, 100, 100, END];
  w.free = {
    gift: [g(10, '收藏的', { o: 100, t: END }), g(501, '成人', { o: 100, t: END, f: 64 }), g(502, '隱藏', { o: 100, t: END }), g(503, '黑名單', { o: 100, t: END })],
    soon: [g(504, '沒人玩', { r: 12, w: '', u: '1' }), g(505, '負評', { q: 40, w: '', u: '1' })],
  };
  await w.go(later(1));
  assert.deepEqual(p.take().map((x) => x.t), ['收藏的　限時免費']);
  await w.go(later(2));
  assert.deepEqual(p.take(), []);
});
