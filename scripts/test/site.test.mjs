import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dir = new URL('../../site/', import.meta.url);

// iPhone 把網頁從背景叫回來之後，瀏覽器有時不理「上一頁」。返回、關閉要是靠它，就會卡在遊戲頁出不去，只能整個重開
test('網頁的返回、關閉不靠瀏覽器的「上一頁」', () => {
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const code = fs.readFileSync(new URL(f, dir), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bhistory\s*\.\s*(back|go)\s*\(|\bnavigation\s*\.\s*(back|traverseTo)\s*\(/, f);
  }
});

// 最上面那一條、底下那排分頁這些骨架的樣式名稱（index.html 裡的），程式產生的元件不可以再用，不然會連骨架的排版一起套進來。
// 關注排行的名次牌子就這樣歪過：前三名多加了一個叫 top 的名稱，那是最上面那一條的名字
test('程式產生的元件不跟網頁骨架共用樣式名稱', () => {
  const read = (f) => fs.readFileSync(new URL(f, dir), 'utf8');
  const bones = [...read('index.html').matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)).filter((c) => c !== 'state'); // state＝「正在讀取」「讀不到」的提示，本來就共用
  const used = [...read('app.js').matchAll(/class:\s*([^,}\n]+)/g)].flatMap((m) => [...m[1].matchAll(/'([^']*)'|`([^`]*)`/g)]).flatMap((m) => (m[1] ?? m[2]).split(/\s+/));
  assert.ok(bones.includes('top') && used.includes('card'), '讀得到兩邊的名稱');
  assert.deepEqual(bones.filter((c) => used.includes(c)), []);
});
