// 發布前替網頁用到的檔案加上版本號：style.css → style.css?v=內容指紋。
// 瀏覽器會把樣式與程式檔留著用 10 分鐘以上，一般重新整理換不掉；網址跟著內容變，重新整理一次就會拿到新的。
// 只改「這次要發布的 index.html」，不會寫回 GitHub 上的原稿。內容沒變的檔案，版本號也不變。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function stamp(html, read) {
  return html.replace(/(<(?:link|script)\b[^>]*?\b(?:href|src)=")([\w.-]+\.(?:css|js))(?:\?v=\w+)?(")/g, (all, a, file, z) => {
    const body = read(file);
    return body == null ? all : `${a}${file}?v=${crypto.createHash('sha256').update(body).digest('hex').slice(0, 10)}${z}`;
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(process.argv[2] || 'site');
  const page = path.join(dir, 'index.html');
  const before = fs.readFileSync(page, 'utf8');
  const after = stamp(before, (f) => { try { return fs.readFileSync(path.join(dir, f)); } catch { return null; } });
  fs.writeFileSync(page, after);
  console.log('版本號：' + ([...after.matchAll(/"([\w.-]+\?v=\w+)"/g)].map((m) => m[1]).join('、') || '（沒有要加的檔案）'));
}
