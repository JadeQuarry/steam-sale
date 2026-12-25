import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stamp } from '../ci/stamp.mjs';

const html = '<link rel="stylesheet" href="style.css">\n<link href="https://fonts.googleapis.com/css2?family=A" rel="stylesheet">\n<link rel="manifest" href="manifest.webmanifest">\n<script src="app.js" defer></script>\n<script src="none.js"></script>';
const files = { 'style.css': 'a{}', 'app.js': '1' };
const read = (f) => files[f] ?? null;

test('只替自己的樣式與程式檔加版本號', () => {
  const out = stamp(html, read);
  assert.match(out, /href="style\.css\?v=[0-9a-f]{10}"/);
  assert.match(out, /src="app\.js\?v=[0-9a-f]{10}" defer/);
  assert.ok(out.includes('"https://fonts.googleapis.com/css2?family=A"'));
  assert.ok(out.includes('"manifest.webmanifest"') && out.includes('"none.js"'));
});
test('內容變了版本號才會變，重複執行結果一樣', () => {
  const one = stamp(html, read);
  assert.equal(stamp(one, read), one);
  const two = stamp(html, (f) => (f === 'style.css' ? 'b{}' : read(f)));
  assert.notEqual(two.match(/style\.css\?v=\w+/)[0], one.match(/style\.css\?v=\w+/)[0]);
  assert.equal(two.match(/app\.js\?v=\w+/)[0], one.match(/app\.js\?v=\w+/)[0]);
});
test('真正的 index.html 七個檔案都加得到', () => {
  const dir = new URL('../../site/', import.meta.url);
  const out = stamp(fs.readFileSync(new URL('index.html', dir), 'utf8'), (f) => fs.readFileSync(new URL(f, dir)));
  for (const f of ['style.css', 'assets.js', 'config.js', 'tags.js', 'push.js', 'pick.js', 'app.js']) assert.match(out, new RegExp(`"${f.replace('.', '\\.')}\\?v=[0-9a-f]{10}"`));
});
