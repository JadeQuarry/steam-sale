// 搜尋比對名稱的規則（site/app.js 裡的 normQ）：照一般人會打的寫法要找得到
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const line = fs.readFileSync(new URL('../../site/app.js', import.meta.url), 'utf8').match(/const normQ = (.*);\n/)[1];
const normQ = new Function(`return ${line}`)();
const finds = (name, typed) => normQ(name).includes(normQ(typed));

test('重音、商標符號、標點、大小寫、全形半形都不影響', () => {
  for (const [name, typed] of [['Pokémon Scarlet', 'pokemon'], ['LEGO® Star Wars™: 天行者傳奇', 'lego star wars'], ['Dr. Mario', 'dr mario'], ['MotoGP™26', 'motogp26'], ["Zipp's Café", 'zipps cafe'], ['ポケットモンスター', 'ﾎﾟｹｯﾄ'], ['ゼルダの伝説', 'ゼルダ'], ['한국어', '한국']]) assert.ok(finds(name, typed), `${name} ← ${typed}`);
});
test('濁音不同就是不同的字', () => assert.ok(!finds('カンダム', 'ガンダム')));
