// 每個地區的價格與「追蹤以來最低價」。
// 一款遊戲在一個地區記一筆：[現在的價格, 原價, 折扣 %, 截止時間（秒）, 追蹤以來最低價, 最低價出現日, 這波特價開始日]
// 價格都是 Steam 給的「放大 100 倍」整數；日期用「1970 年起第幾天」。
export const P = 0, O = 1, C = 2, E = 3, LOW = 4, LD = 5, SD = 6;

export const onSale = (v, nowSec) => !!v && v[C] > 0 && (!v[E] || v[E] > nowSec);

export class Region {
  constructor(cc) {
    this.cc = cc;
    this.map = new Map();
    this.seed = new Map(); // 只剩最低價紀錄時（快取被清掉）用來接續
    this.first = true; // 第一次抓：不知道特價是哪天開始的，先記 0
  }
  // 記下這次看到的價格
  put(id, { p, o, c, e }, today) {
    const old = this.map.get(id);
    const past = old || this.seed.get(id);
    let low = past ? past[LOW] : p;
    let ld = past ? past[LD] : today;
    if (p < low) {
      low = p;
      ld = today;
    }
    const sd = c > 0 ? (old && old[C] > 0 && old[P] === p ? old[SD] : this.first ? 0 : today) : 0;
    this.map.set(id, [p, o, c, c > 0 ? e : 0, low, ld, sd]);
  }
  endSale(v) {
    v[P] = v[O];
    v[C] = 0;
    v[E] = 0;
    v[SD] = 0;
  }
  // 特價清單抓完之後：上次在特價、這次卻不在清單裡的。
  // 時間到了的直接恢復原價；時間還沒到的回傳出去，由外面再查一次確認。
  sweep(seen, nowSec, complete) {
    const doubt = [];
    for (const [id, v] of this.map) {
      if (!(v[C] > 0) || seen.has(id)) continue;
      if (v[E] && v[E] <= nowSec) this.endSale(v);
      else if (complete) doubt.push(id);
    }
    return doubt;
  }
  // 整批更新（含沒特價的）確定沒漏之後：這次沒出現的就是下架了
  prune(seen) {
    let n = 0;
    for (const id of [...this.map.keys()]) {
      if (seen.has(id)) continue;
      this.map.delete(id);
      n++;
    }
    return n;
  }

  // ── 存檔格式：一欄一個陣列，編號只存跟前一個的差距，檔案會小很多 ──
  dump() {
    const ids = [...this.map.keys()].sort((a, b) => a - b);
    const col = (f) => ids.map((id) => f(this.map.get(id)));
    return {
      i: ids.map((id, k) => id - (k ? ids[k - 1] : 0)),
      p: col((v) => v[P]), o: col((v) => (v[O] === v[P] ? 0 : v[O])), c: col((v) => v[C]), e: col((v) => v[E]),
      l: col((v) => (v[LOW] === v[P] ? 0 : v[LOW])), d: col((v) => v[LD]), s: col((v) => v[SD]),
    };
  }
  load(d) {
    if (!d || !Array.isArray(d.i)) return false;
    let id = 0;
    for (let k = 0; k < d.i.length; k++) {
      id += d.i[k];
      this.map.set(id, [d.p[k], d.o[k] || d.p[k], d.c[k], d.e[k], d.l[k] || d.p[k], d.d[k], d.s[k]]);
    }
    this.first = this.map.size === 0;
    return this.map.size > 0;
  }
  // 只存最低價（主要地區另外存一份在 repository 裡，快取不見了也不會歸零）
  dumpLows() {
    const ids = [...this.map.keys()].sort((a, b) => a - b);
    return { i: ids.map((id, k) => id - (k ? ids[k - 1] : 0)), l: ids.map((id) => this.map.get(id)[LOW]), d: ids.map((id) => this.map.get(id)[LD]) };
  }
  loadLows(d) {
    if (!d || !Array.isArray(d.i)) return;
    let id = 0;
    for (let k = 0; k < d.i.length; k++) {
      id += d.i[k];
      this.seed.set(id, [0, 0, 0, 0, d.l[k], d.d[k], 0]);
    }
  }
}
