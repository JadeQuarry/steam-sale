// 關注排行的計算。 執行：npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { record, boards, dayOf, KEEP_DAYS } from '../lib/rank.mjs';

const same = (_, id) => id;
const day = (n) => new Date(Date.UTC(2026, 0, 1) + n * 86400000).toISOString().slice(0, 10);

test('日期用臺灣時間，不是格林威治時間', () => {
  assert.equal(dayOf(new Date('2026-12-26T15:59:00Z')), '2026-12-26');
  assert.equal(dayOf(new Date('2026-12-26T16:00:00Z')), '2026-12-27');
});

test('今日：兩個來源合起來排，跟前一天比；第一天沒有前一天', () => {
  const h = record({}, day(0), { jp: ['a', 'b', 'c'], us: ['b', 'a', 'd'] });
  const one = boards(h, same);
  assert.equal(one.d.prev, null);
  assert.deepEqual(one.d.now.slice(0, 2).sort(), ['a', 'b']);
  record(h, day(1), { jp: ['c', 'b', 'a'], us: ['c', 'b', 'a'] });
  const two = boards(h, same);
  assert.deepEqual(two.d.now, ['c', 'b', 'a']);
  assert.deepEqual(two.d.prev, one.d.now);
  assert.equal(two.w.prev, null); // 還沒滿一週
  assert.equal(two.w.days, 2);
});

test('本週跟今日不一樣：一天衝上來的贏不過整週都在前面的', () => {
  const h = {};
  for (let i = 0; i < 7; i++) record(h, day(i), { x: i === 6 ? ['new', 'old'] : ['old', 'z'] });
  const b = boards(h, same);
  assert.deepEqual(b.d.now, ['new', 'old']);
  assert.equal(b.w.now[0], 'old');
  assert.equal(b.w.prev, null);
  for (let i = 7; i < 14; i++) record(h, day(i), { x: ['new', 'z'] });
  const c = boards(h, same);
  assert.deepEqual(c.w.now, ['new', 'z']); // 上週的已經不算
  assert.equal(c.w.prev[0], 'old');
});

test('同一天更新好幾次以最後一次為準；沒讀到的來源沿用前幾天的；太舊的刪掉', () => {
  const h = record({}, day(0), { jp: ['a'], us: ['u'] });
  record(h, day(0), { jp: ['b'], us: [] });
  assert.deepEqual(h.days[day(0)], { jp: ['b'], us: ['u'] });
  record(h, day(2), { jp: ['c'], us: null });
  assert.deepEqual(h.days[day(2)], { jp: ['c'], us: ['u'] });
  record(h, day(9), { jp: [], us: [] });
  assert.equal(h.days[day(9)], undefined); // 超過三天就不沿用
  record(h, day(KEEP_DAYS), { jp: ['d'] });
  assert.deepEqual(Object.keys(h.days), [day(2), day(KEEP_DAYS)]);
});

test('同一款遊戲的不同版本只算一次，對不到的跳過，名次往前遞補', () => {
  const key = { 1: 'g', 2: 'g', 3: '', 4: 'k' };
  const h = record({}, day(0), { x: [1, 2, 3, 4] });
  assert.deepEqual(boards(h, (_, id) => key[id]).d.now, ['g', 'k']);
  assert.equal(boards({}, same), null);
});
