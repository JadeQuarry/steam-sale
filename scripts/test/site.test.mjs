import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// iPhone 把網頁從背景叫回來之後，瀏覽器有時不理「上一頁」。返回、關閉要是靠它，就會卡在遊戲頁出不去，只能整個重開
test('網頁的返回、關閉不靠瀏覽器的「上一頁」', () => {
  const dir = new URL('../../site/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const code = fs.readFileSync(new URL(f, dir), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bhistory\s*\.\s*(back|go)\s*\(|\bnavigation\s*\.\s*(back|traverseTo)\s*\(/, f);
  }
});
