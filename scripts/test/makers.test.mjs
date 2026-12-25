// 廠商對照表。 執行：npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Makers, makerId, makerShard } from '../lib/makers.mjs';

test('廠商代號：大小寫、空白、標點不同算同一家；名稱只是相似的不算', () => {
  assert.equal(makerId('17Studio'), makerId('17 STUDIO'));
  assert.equal(makerId('Rainy Frog'), makerId('RAINYFROG'));
  assert.equal(makerId('Bandai Namco Entertainment'), makerId('BANDAI NAMCO Entertainment'));
  assert.notEqual(makerId('17Studio'), makerId('1917 Studios'));
  assert.notEqual(makerId('任天堂'), makerId('Nintendo'));
  assert.equal(makerId(' ™ '), '');
  assert.match(makerId('17Studio'), /^[0-9a-z]{1,6}$/);
});

test('對照檔：一家廠商的遊戲都在同一個檔，發行與開發同一家只算一次', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mk-'));
  const m = new Makers();
  m.add('e1', '甲', ['17Studio', '17Studio', '']);
  m.add('e2', '乙', ['17 Studio', undefined]);
  m.add('e3', '丙', ['17Studio', '別家']);
  assert.equal(await m.write(dir, 4), 2);
  const id = makerId('17Studio');
  const f = JSON.parse(await fs.readFile(path.join(dir, 'mk', makerShard(id, 4) + '.json'), 'utf8'));
  assert.deepEqual(f[id], { m: '17Studio', k: ['e1', 'e2', 'e3'], n: ['甲', '乙', '丙'] });
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, 'makers.json'), 'utf8')), [['17Studio', id, 3], ['別家', makerId('別家'), 1]]);
  for (let i = 0; i < 4; i++) JSON.parse(await fs.readFile(path.join(dir, 'mk', i + '.json'), 'utf8')); // 沒有廠商的檔也要在
});
