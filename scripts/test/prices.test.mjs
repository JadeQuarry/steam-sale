// 價格紀錄與新史低／平史低的規則。 執行：node --test scripts/test/prices.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Region, P, O, C, E, LOW, LD, SD, BASE, BD, NONE, lowFlag } from '../lib/prices.mjs';

const T = 20800; // 第幾天
const END = 1_800_000_000; // 特價截止時間（秒）
const sale = (p, o = 1000, e = END) => ({ p, o, c: Math.round((1 - p / o) * 100), e });
const reg = (o = 1000) => ({ p: o, o, c: 0, e: 0 });
// 先以原價記一筆（第一次抓），之後的特價才有「之前」可以比
const fresh = () => {
  const r = new Region('TW');
  r.first = false;
  return r;
};
const at = (r, id = 1) => r.map.get(id);

test('第一次看到就在特價：沒有之前的價格可以比，不標', () => {
  const r = new Region('TW');
  r.put(1, sale(500), T);
  assert.deepEqual([at(r)[LOW], at(r)[BASE], at(r)[BD]], [500, NONE, 0]);
  assert.equal(lowFlag(at(r)), 0);
});

test('同一波特價再抓一次：不會因為「上次也是這個價錢」就變成平史低', () => {
  const r = new Region('TW');
  r.put(1, sale(500), T);
  r.put(1, sale(500), T + 1);
  assert.equal(at(r)[BASE], NONE);
  assert.equal(lowFlag(at(r)), 0);
});

test('之前只看過原價：第一次特價不標（每款遊戲第一次特價都會是「最低」，標了等於沒標）', () => {
  const r = fresh();
  r.put(1, reg(), T);
  assert.deepEqual([at(r)[BASE], at(r)[BD]], [1000, T], '沒特價時，之前最低就是紀錄以來最低');
  r.put(1, sale(500), T + 1);
  assert.deepEqual([at(r)[BASE], at(r)[BD]], [1000, T]);
  assert.equal(lowFlag(at(r)), 0);
});

test('特價結束後再開一波：跟之前的最低價比', () => {
  const wave = (p) => {
    const r = fresh();
    r.put(1, sale(500), T);
    r.put(1, reg(), T + 10);
    assert.deepEqual([at(r)[BASE], at(r)[BD]], [500, T]);
    r.put(1, sale(p), T + 40);
    return at(r);
  };
  assert.deepEqual([lowFlag(wave(500)), wave(500)[BASE], wave(500)[LOW]], [1, 500, 500], '同價：平史低');
  assert.deepEqual([lowFlag(wave(400)), wave(400)[BASE], wave(400)[LOW], wave(400)[LD]], [2, 500, 400, T + 40], '更低：新史低');
  assert.deepEqual([lowFlag(wave(700)), wave(700)[BASE], wave(700)[BD]], [0, 500, T], '比較貴：不標，但知道之前最低是多少、哪一天');
});

test('特價中改價：算新的一波', () => {
  const r = fresh();
  r.put(1, reg(), T);
  r.put(1, sale(700), T + 1);
  r.put(1, sale(500), T + 2);
  assert.deepEqual([at(r)[BASE], at(r)[BD], lowFlag(at(r))], [700, T + 1, 2], '比剛才那一波還低');
  r.put(1, sale(700), T + 3);
  assert.deepEqual([at(r)[BASE], lowFlag(at(r))], [500, 0], '回到比較貴的價錢');
});

test('上一波的截止時間過了，又用同樣的價錢、新的截止時間出現：是新的一波（平史低）', () => {
  const E1 = END, E2 = END + 14 * 86400;
  const r = fresh();
  r.put(1, reg(), T);
  r.put(1, sale(500, 1000, E1), T + 1, E1 - 86400);
  assert.equal(lowFlag(at(r)), 0);
  r.put(1, sale(500, 1000, E2), T + 1, E1 - 3600);
  assert.deepEqual([at(r)[BASE], at(r)[SD], lowFlag(at(r))], [1000, T + 1, 0], '還沒到期就延長：同一波');
  r.put(1, sale(500, 1000, E2), T + 9, E2 + 60);
  assert.deepEqual([at(r)[BASE], lowFlag(at(r))], [1000, 0], '到期了但 Steam 給的還是舊的截止時間（資料還沒換）：不算新的一波');
  r.put(1, sale(500, 1000, E2 + 86400 * 7), T + 9, E2 + 60);
  assert.deepEqual([at(r)[BASE], at(r)[BD], at(r)[SD], lowFlag(at(r))], [500, T + 1, T + 9, 1]);
});

test('快取不見、只剩最低價備份：不會整批誤標', () => {
  const seeded = (low) => {
    const r = new Region('TW');
    r.loadLows({ i: [1], l: [low], d: [T - 5] });
    return r;
  };
  let r = seeded(500);
  r.put(1, sale(500), T);
  assert.deepEqual([at(r)[BASE], lowFlag(at(r))], [NONE, 0], '備份的最低價就是現價：分不出是不是這一波的，當作不知道');
  r = seeded(400);
  r.put(1, sale(500), T);
  assert.deepEqual([at(r)[BASE], at(r)[BD], lowFlag(at(r))], [400, T - 5, 0], '以前更便宜過');
  r = seeded(700);
  r.put(1, sale(500), T);
  assert.deepEqual([at(r)[BASE], at(r)[LOW], lowFlag(at(r))], [700, 500, 2], '這個價錢以前沒出現過');
  r = seeded(500);
  r.put(1, reg(), T);
  assert.deepEqual([at(r)[LOW], at(r)[BASE], at(r)[BD]], [500, 500, T - 5], '沒特價：之前最低就是備份的最低價');
});

test('限時免費（0 元）不算進最低價', () => {
  const r = fresh();
  r.put(1, reg(), T);
  r.put(1, { p: 0, o: 1000, c: 100, e: END }, T + 1);
  assert.deepEqual([at(r)[LOW], lowFlag(at(r))], [1000, 0]);
  r.put(1, reg(), T + 3);
  r.put(1, sale(500), T + 30);
  r.put(1, reg(), T + 40);
  r.put(1, sale(500), T + 60);
  assert.equal(lowFlag(at(r)), 1, '送過之後照樣標得出平史低');
  r.put(2, { p: 0, o: 800, c: 100, e: END }, T);
  assert.equal(at(r, 2)[LOW], 800, '第一次看到就在送：最低價先記原價');
  r.put(3, { p: 0, o: 0, c: 0, e: 0 }, T);
  assert.deepEqual([at(r, 3)[LOW], at(r, 3)[BASE]], [0, 0], '本來就免費的遊戲照記');
});

test('特價到期被收掉：之前最低回到紀錄以來最低', () => {
  const r = new Region('TW');
  r.put(1, sale(500), T);
  r.first = false;
  assert.deepEqual(r.sweep(new Set(), END + 1, true), []);
  assert.deepEqual([at(r)[P], at(r)[C], at(r)[BASE], at(r)[BD]], [1000, 0, 500, T]);
  r.put(1, sale(500), T + 30);
  assert.equal(lowFlag(at(r)), 1);
});

test('存檔再讀回來，紀錄一模一樣', () => {
  const r = fresh();
  r.put(1, sale(500), T); // 之前最低不知道
  r.put(2, reg(), T); // 沒特價
  r.put(3, reg(), T);
  r.put(3, sale(700), T + 1);
  r.put(3, sale(500), T + 2); // 之前最低 700，跟最低價不一樣
  r.put(4, sale(600), T);
  r.put(4, reg(), T + 3);
  r.put(4, sale(600), T + 9); // 平史低：之前最低跟最低價一樣
  const back = new Region('TW');
  assert.equal(back.load(JSON.parse(JSON.stringify(r.dump()))), true);
  assert.deepEqual([...back.map], [...r.map]);
  assert.deepEqual([1, 2, 3, 4].map((id) => lowFlag(at(back, id))), [0, 0, 2, 1]);
});

test('舊的存檔（沒有「之前最低」）：照當時能確定的轉換', () => {
  const old = {
    i: [1, 1, 1, 1, 1],
    p: [1000, 500, 500, 500, 500], o: [0, 1000, 1000, 1000, 1000], c: [0, 50, 50, 50, 50], e: [0, END, END, END, END],
    l: [500, 400, 0, 0, 0], d: [T - 9, T - 9, T - 3, T - 3, T], s: [0, T, T, 0, T],
  };
  const r = new Region('TW');
  r.load(old);
  assert.deepEqual([at(r, 1)[BASE], at(r, 1)[BD]], [500, T - 9], '沒特價：之前最低就是最低價');
  assert.deepEqual([at(r, 2)[BASE], lowFlag(at(r, 2))], [400, 0], '特價中，以前更便宜過');
  assert.deepEqual([at(r, 3)[BASE], at(r, 3)[BD], lowFlag(at(r, 3))], [500, T - 3, 1], '同價，而且最低價是這一波開始之前就有的');
  assert.deepEqual([at(r, 4)[BASE], lowFlag(at(r, 4))], [NONE, 0], '第一次抓就在特價（冬季特賣）：不知道');
  assert.deepEqual([at(r, 5)[BASE], lowFlag(at(r, 5))], [NONE, 0], '最低價就是這一波才出現的：不知道');
  assert.ok([...r.map.values()].every((v) => v.length === 9));
});
