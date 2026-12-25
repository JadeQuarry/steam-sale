// 安全規則的實測：在 Firebase 模擬器裡，用網頁同一份程式（site/tags.js）改設定、加裝置，並試著用各種方式繞過規則。
// 由 scripts/ci/check-rules.mjs 啟動模擬器後執行，不會碰到真正的資料庫。
import assert from 'node:assert/strict';
import '../../site/tags.js';
import '../../site/push.js';
import { loadKeys, open } from '../lib/push.mjs';
import { reader, readList } from '../lib/notify.mjs';

const PID = 'demo-ssshop';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com';
const TOKEN = 'http://127.0.0.1:9099/securetoken.googleapis.com';
const DB = 'http://127.0.0.1:8080';
const ROOT = `projects/${PID}/databases/(default)/documents`;
const memory = () => { const m = new Map(); return { get: (k, d) => (m.has(k) ? m.get(k) : d), set: (k, v) => m.set(k, v) }; };
const client = (store = memory()) => Object.assign(globalThis.SSTags.firebase({ apiKey: 'fake', projectId: PID, store, auth: AUTH, token: TOKEN, db: DB }), { store });
let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log(`  ✓ ${name}`); };
const uid = (x) => x.store.get('tagUser').uid;
const raw = async (path, body, who, method = 'POST') => (await fetch(`${DB}/v1/${ROOT}${path}`, { method, headers: { 'content-type': 'application/json', ...(who ? { authorization: 'Bearer ' + who.store.get('tagUser').id } : {}) }, body: body ? JSON.stringify(body) : undefined })).status;
const denied = async (name, p) => ok('擋下：' + name, async () => assert.equal(await p(), 403));
const time = [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }];
const set = (doc, fields, transforms = time) => ({ writes: [{ update: { name: `${ROOT}/${doc}`, fields }, ...(transforms ? { updateTransforms: transforms } : {}) }] });
const str = (stringValue) => ({ stringValue });
// 等於在 Firebase 主控台手動新增一位管理員
const console_ = async (id, fields = {}) => assert.equal((await fetch(`${DB}/v1/${ROOT}/admins/${id}`, { method: 'PATCH', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ fields }) })).status, 200);

const [guest, boss, phone, bad] = [client(), client(), client(), client()];
for (const x of [boss, phone, bad]) await x.checkAdmin(); // 建立匿名身分

// ── 一般人 ──
await ok('不用登入就讀得到設定，還沒設定過時是空的', async () => {
  assert.deepEqual(await guest.getSite(), { site: {}, games: {} });
  assert.equal(guest.store.get('tagUser', null), null);
});
await ok('一般人改不了設定、標不了遊戲、看不到也加不了管理員', async () => {
  await assert.rejects(bad.setSite({ off: ['adult'] }), { kind: 'denied' });
  await assert.rejects(bad.setGames({ est1: { n: 'x', h: 1 } }), { kind: 'denied' });
  await assert.rejects(bad.admins(), { kind: 'denied' });
  await assert.rejects(bad.addAdmin(uid(bad), '我'), { kind: 'denied' });
  await assert.rejects(bad.removeAdmin(uid(bad)), { kind: 'denied' });
});
await denied('沒有身分就改設定', () => raw(':commit', set('config/pcsite', {})));
await denied('沒有身分就加管理員', () => raw(':commit', set(`admins/${uid(bad)}`, { note: str('我'), by: str('') })));

// ── 管理員 ──
await console_(uid(boss), { note: str('網站主人的桌機') });
await ok('六種標籤都能關，也能全部打開', async () => {
  assert.equal((await boss.checkAdmin()).admin, true);
  await boss.setSite({ off: ['adult', 'party', 'zh', 'deck', 'low', 'tags'] });
  assert.deepEqual((await guest.getSite()).site.off, ['adult', 'party', 'zh', 'deck', 'low', 'tags']);
  await boss.setSite({ off: [] });
  assert.deepEqual((await guest.getSite()).site.off, []);
});
await ok('公告、擋字、分類、預設畫面各改各的，不會互相蓋掉', async () => {
  await boss.setSite({ notice: { text: '冬季特賣', until: '2027-01-05' } });
  await boss.setSite({ block: ['壞字'], cats: [{ id: 'c1', name: '雙人同樂' }] });
  await boss.setSite({ start: { cc: 'JP', sort: 'pct' } });
  const { at, ...site } = (await guest.getSite()).site;
  assert.deepEqual(site, { off: [], notice: { text: '冬季特賣', until: '2027-01-05' }, block: ['壞字'], cats: [{ id: 'c1', name: '雙人同樂' }], start: { cc: 'JP', sort: 'pct' } });
  assert.ok(at);
});
await ok('單款遊戲的標記：加、改、拿掉一款，其他款不受影響', async () => {
  const x = { n: '甲', a: 1 };
  const y = { n: '乙', h: 1, r: '入坑首選', c: ['c1'] };
  await boss.setGames({ est1a: x });
  await boss.setGames({ est2b: y });
  assert.deepEqual((await guest.getSite()).games, { est1a: x, est2b: y });
  await boss.setGames({ est1a: null });
  assert.deepEqual((await guest.getSite()).games, { est2b: y });
});
await ok('跟任天堂版的設定互不影響', async () => {
  const eshop = Object.assign(globalThis.SSTags.firebase({ apiKey: 'fake', projectId: PID, store: boss.store, docs: ['site', 'games'], auth: AUTH, token: TOKEN, db: DB }), {});
  assert.deepEqual(await eshop.getSite(), { site: {}, games: {} });
  await eshop.setSite({ off: ['party'] });
  assert.deepEqual((await guest.getSite()).site.off, []);
  await assert.rejects(eshop.setSite({ off: ['deck'] }), { kind: 'denied' }); // 任天堂版沒有這種標籤
});
await denied('設定裡放不認得的種類', () => raw(':commit', set('config/pcsite', { off: { arrayValue: { values: [str('xxx')] } } }), boss));
await denied('設定裡多塞欄位', () => raw(':commit', set('config/pcsite', { z: str('y') }), boss));
await denied('設定自己填時間', () => raw(':commit', set('config/pcsite', { at: { timestampValue: '2099-01-01T00:00:00Z' } }, null), boss));
await denied('刪掉整份設定', () => raw(':commit', { writes: [{ delete: `${ROOT}/config/pcsite` }] }, boss));
await denied('遊戲標記多塞欄位', () => raw(':commit', set('config/pcgames', { g: { mapValue: { fields: {} } }, z: str('y') }), boss));
await denied('寫到 config 底下別的文件', () => raw(':commit', set('config/other', {}), boss));
await ok('擋下：公告太長、分類太多、擋字太多、預設畫面多塞東西', async () => {
  for (const patch of [{ notice: { text: '長'.repeat(161), until: '' } }, { cats: Array.from({ length: 13 }, (_, i) => ({ id: 'c' + i, name: 'x' })) }, { block: Array.from({ length: 101 }, (_, i) => 'w' + i) }, { start: { cc: 'TW', z: 1 } }]) {
    await assert.rejects(boss.setSite(patch), { kind: 'denied' });
  }
});

// ── 管理員名單 ──
await ok('管理員看得到名單，也認得出哪一台是自己', async () => {
  const list = await boss.admins();
  assert.deepEqual(list.map((x) => [x.uid, x.note, x.me]), [[uid(boss), '網站主人的桌機', true]]);
});
await ok('貼代碼就能加一台，那台馬上變成管理員', async () => {
  assert.equal((await phone.checkAdmin()).admin, false);
  await boss.addAdmin(uid(phone), '我的 iPhone');
  assert.equal((await phone.checkAdmin()).admin, true);
  await phone.setSite({ off: ['party'] });
  assert.deepEqual((await boss.admins()).map((x) => x.note).sort(), ['我的 iPhone', '網站主人的桌機'].sort());
});
await denied('代碼格式不對', () => raw(':commit', set('admins/abc', { note: str('x'), by: str(uid(boss)) }), boss));
await denied('名稱太長', () => raw(':commit', set(`admins/${uid(bad)}`, { note: str('長'.repeat(41)), by: str(uid(boss)) }), boss));
await denied('假裝是別台加的', () => raw(':commit', set(`admins/${uid(bad)}`, { note: str('x'), by: str(uid(phone)) }), boss));
await denied('多塞欄位', () => raw(':commit', set(`admins/${uid(bad)}`, { note: str('x'), by: str(uid(boss)), z: str('y') }), boss));
await denied('改掉已經在名單裡的', () => raw(':commit', set(`admins/${uid(phone)}`, { note: str('改名'), by: str(uid(boss)) }), boss));
await denied('移除自己', () => raw(':commit', { writes: [{ delete: `${ROOT}/admins/${uid(boss)}` }] }, boss));
await ok('可以移除別台，被移除的馬上失去權限', async () => {
  await boss.removeAdmin(uid(phone));
  assert.equal((await phone.checkAdmin()).admin, false);
  await assert.rejects(phone.setSite({ off: [] }), { kind: 'denied' });
  await assert.rejects(phone.addAdmin(uid(phone), '偷加回來'), { kind: 'denied' });
});

// ── 玩家標籤 ──
await ok('Steam 遊戲的標籤留得了，管理員只列出這個網站的、也刪得掉', async () => {
  await bad.add(['est5s3k'], '適合聚會');
  await bad.add(['e123'], '任天堂版的');
  assert.deepEqual((await boss.recent('est')).map((x) => [x.g, x.t]), [['est5s3k', ['適合聚會']]]);
  assert.deepEqual(await boss.purge(['est5s3k'], '適合聚會'), []);
  assert.deepEqual(await guest.list(['est5s3k']), []);
});

// ── 收藏特價通知的登記 ──
const KEYS = loadKeys('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw.q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'); // 只有測試用
const readAll = () => readList({ apiKey: 'fake', projectId: PID, db: DB }, reader(fetch, 0));
const pc = `pc_${uid(bad)}`;
const sw = `sw_${uid(bad)}`;
await ok('手機加密後登記、改登記，發通知的程式不用登入就讀得到、解得開', async () => {
  assert.deepEqual(await readAll(), []);
  await bad.putPush(pc, await globalThis.SSPush.seal(KEYS.boxPub, pc, { f: [1] }));
  await bad.putPush(pc, await globalThis.SSPush.seal(KEYS.boxPub, pc, { f: [1, 2] }));
  await bad.putPush(sw, 'x'.repeat(16000));
  const list = await readAll();
  assert.deepEqual(list.map((x) => x.id), [pc, sw]);
  assert.deepEqual(open(KEYS, pc, list[0].d), { f: [1, 2] });
  assert.ok(Date.parse(list[0].at) > Date.now() - 600000);
});
await ok('擋下：登記到別人的編號、不認得的開頭、內容太長；管理員也動不了別人的', async () => {
  for (const [who, id, d] of [[bad, `pc_${uid(phone)}`, 'x'], [bad, `xx_${uid(bad)}`, 'x'], [bad, uid(bad), 'x'], [bad, pc, 'x'.repeat(16001)], [boss, pc, 'x']]) await assert.rejects(who.putPush(id, d), { kind: 'denied' }, id);
  for (const who of [boss, phone]) await assert.rejects(who.dropPush(pc), { kind: 'denied' });
});
await denied('沒有身分就登記', () => raw(':commit', set('push/' + pc, { d: str('x') })));
await denied('登記裡多塞欄位', () => raw(':commit', set('push/' + pc, { d: str('x'), z: str('y') }), bad));
await denied('登記的時間自己填', () => raw(':commit', set('push/' + pc, { d: str('x'), at: { timestampValue: '2099-01-01T00:00:00Z' } }, null), bad));
await denied('登記內容不是文字', () => raw(':commit', set('push/' + pc, { d: { integerValue: '1' } }), bad));
await denied('一次讀超過 300 筆登記', () => raw(':runQuery', { structuredQuery: { from: [{ collectionId: 'push' }], limit: 301 } }));
await denied('讀登記時不設上限', () => raw(':runQuery', { structuredQuery: { from: [{ collectionId: 'push' }] } }));
await ok('超過一頁也讀得完，沒有重複或漏掉', async () => {
  const ids = Array.from({ length: 305 }, (_, i) => `pc_A${String(i).padStart(4, '0')}`);
  const r = await fetch(`${DB}/v1/${ROOT}:commit`, { method: 'POST', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ writes: ids.map((id) => ({ update: { name: `${ROOT}/push/${id}`, fields: { d: str('x') } } })) }) });
  assert.equal(r.status, 200);
  const got = (await readAll()).map((x) => x.id);
  assert.equal(got.length, 307);
  assert.deepEqual(new Set(got), new Set([...ids, pc, sw]));
});
await ok('關閉通知會刪掉自己的登記', async () => {
  await bad.dropPush(pc);
  await bad.dropPush(sw);
  assert.equal((await readAll()).length, 305);
});
console.log(`\n全部通過：${n} 項`);
