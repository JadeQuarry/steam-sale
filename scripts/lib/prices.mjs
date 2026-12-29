// 每個地區的價格與「追蹤以來最低價」。
// 一款遊戲在一個地區記一筆：
//   [現在的價格, 原價, 折扣 %, 截止時間（秒）, 追蹤以來最低價, 最低價出現日, 這波特價開始日, 這一波特價之前的最低價, 那一天]
// 價格都是 Steam 給的「放大 100 倍」整數；日期用「1970 年起第幾天」。
// 「之前最低」在新的一波特價開始時凍結，這一波期間不再動；沒在特價時就等於追蹤以來最低價。
export const P = 0, O = 1, C = 2, E = 3, LOW = 4, LD = 5, SD = 6, BASE = 7, BD = 8;
export const NONE = -1; // 之前最低不知道（開始記錄時就已經在特價）

export const onSale = (v, nowSec) => !!v && v[C] > 0 && (!v[E] || v[E] > nowSec);
// 史低標籤：0＝不標、1＝平史低（跟之前最低一樣）、2＝新史低（更便宜）。
// 之前要看過比原價便宜的價格才有得比，不然每款遊戲第一次特價都會被標。
export const lowFlag = (v) => (!v || !(v[C] > 0) || !(v[P] > 0) || !(v[BASE] >= 0) || !(v[BASE] < v[O]) ? 0 : v[P] < v[BASE] ? 2 : v[P] === v[BASE] ? 1 : 0);

export class Region {
  constructor(cc) {
    this.cc = cc;
    this.map = new Map();
    this.seed = new Map(); // 只剩最低價紀錄時（快取被清掉）用來接續
    this.first = true; // 第一次抓：不知道特價是哪天開始的，先記 0
  }
  // 記下這次看到的價格。nowSec（現在的時間）有給的話，上一波到期後又以同樣價錢出現的，也分得出是新的一波
  put(id, { p, o, c, e }, today, nowSec = 0) {
    const old = this.map.get(id);
    const past = old || this.seed.get(id);
    const sale = c > 0;
    const counts = p > 0 || o === 0; // 限時免費（0 元、原價不是 0）不算進最低價，不然送過一次就永遠不會再標
    let low = past ? past[LOW] : counts ? p : o;
    let ld = past ? past[LD] : today;
    // 同一波特價：上次也在特價、價錢一樣，而且不是「上次的截止時間已經過了、這次換了新的截止時間」
    const same = sale && !!old && old[C] > 0 && old[P] === p && !(nowSec && old[E] && old[E] <= nowSec && e !== old[E]);
    let base = NONE, bd = 0;
    if (same) [base, bd] = [old[BASE], old[BD]];
    // 新的一波：到上一次為止的最低價。只剩備份（快取不見了）而且備份的最低價就是現價時，分不出是不是這一波的，當作不知道
    else if (sale && past && (old || past[LOW] !== p)) [base, bd] = [past[LOW], past[LD]];
    if (counts && p < low) {
      low = p;
      ld = today;
    }
    if (!sale) [base, bd] = [low, ld];
    const sd = sale ? (same ? old[SD] : this.first ? 0 : today) : 0;
    this.map.set(id, [p, o, c, sale ? e : 0, low, ld, sd, base, bd]);
  }
  endSale(v) {
    v[P] = v[O];
    v[C] = 0;
    v[E] = 0;
    v[SD] = 0;
    v[BASE] = v[LOW];
    v[BD] = v[LD];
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
      // 之前最低：跟最低價一樣存 0，不知道存 -1；日期跟最低價出現日一樣也存 0
      b: col((v) => (v[BASE] === v[LOW] ? 0 : v[BASE])), g: col((v) => (v[BASE] === NONE || v[BD] === v[LD] ? 0 : v[BD])),
    };
  }
  load(d) {
    if (!d || !Array.isArray(d.i)) return false;
    let id = 0;
    for (let k = 0; k < d.i.length; k++) {
      id += d.i[k];
      const low = d.l[k] || d.p[k];
      let base, bd;
      if (d.b) {
        base = d.b[k] === 0 ? low : d.b[k];
        bd = base === NONE ? 0 : d.g[k] || d.d[k];
      } else {
        // 舊的存檔沒有「之前最低」。特價中而且最低價就是現價時，要確定它是這一波開始之前就有的，才算「之前」
        const before = !(d.c[k] > 0) || low < d.p[k] || (d.s[k] > 0 && d.d[k] < d.s[k]);
        [base, bd] = before ? [low, d.d[k]] : [NONE, 0];
      }
      this.map.set(id, [d.p[k], d.o[k] || d.p[k], d.c[k], d.e[k], low, d.d[k], d.s[k], base, bd]);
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
      this.seed.set(id, [0, 0, 0, 0, d.l[k], d.d[k], 0, d.l[k], d.d[k]]);
    }
  }
}
