// 廠商對照：哪一家廠商有哪些遊戲。給網站的「廠商黑名單」用。SSShop 與 SSShop PC 用同一份程式，改的時候兩邊都要改。
//
//   mk/0…n        { 廠商代號: { m: 名稱, k: [遊戲代碼], n: [遊戲名稱] } }，黑名單上有哪幾家就讀哪幾個檔
//   makers.json   [[名稱, 代號, 幾款], …]，由多到少；管理員要加廠商時才讀
//
// 黑名單本身存在資料庫，裡面只有代號。同一家廠商的大小寫、空白、標點寫法不同，算出來的代號一樣。
import fs from 'node:fs/promises';
import path from 'node:path';

const LIMIT = 36 ** 6; // 代號最多 6 個字元
const norm = (s) => String(s || '').replace(/[™®©℠]/g, '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function makerId(name) {
  const s = norm(name);
  if (!s) return '';
  let x = 0x811c9dc5;
  for (const b of new TextEncoder().encode(s)) x = Math.imul(x ^ b, 0x01000193) >>> 0;
  return (x % LIMIT).toString(36);
}
export const makerShard = (id, n) => parseInt(id, 36) % n;

export class Makers {
  constructor() {
    this.all = new Map(); // 代號 → { names: 各種寫法出現幾次, games: 遊戲代碼 → 名稱 }
  }
  // names＝這款遊戲的廠商（各地區的發行商、開發商都算）
  add(key, title, names) {
    for (const raw of names) {
      const name = String(raw || '').trim();
      const id = makerId(name);
      if (!id) continue;
      if (!this.all.has(id)) this.all.set(id, { names: new Map(), games: new Map() });
      const x = this.all.get(id);
      x.names.set(name, (x.names.get(name) || 0) + 1);
      x.games.set(key, title);
    }
  }
  async write(outDir, shards) {
    const nameOf = (x) => [...x.names].sort((a, b) => b[1] - a[1])[0][0]; // 最常見的寫法
    const files = Array.from({ length: shards }, () => ({}));
    for (const [id, x] of this.all) files[makerShard(id, shards)][id] = { m: nameOf(x), k: [...x.games.keys()], n: [...x.games.values()] };
    await fs.mkdir(path.join(outDir, 'mk'), { recursive: true });
    for (let i = 0; i < shards; i++) await fs.writeFile(path.join(outDir, 'mk', i + '.json'), JSON.stringify(files[i]));
    const list = [...this.all].map(([id, x]) => [nameOf(x), id, x.games.size]).sort((a, b) => b[2] - a[2] || (a[0] < b[0] ? -1 : 1));
    await fs.writeFile(path.join(outDir, 'makers.json'), JSON.stringify(list));
    return list.length;
  }
}
