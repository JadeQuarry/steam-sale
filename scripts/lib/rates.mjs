// 匯率：1 外幣等於多少新台幣。第一個來源連不上就換下一個。
import { URLS } from './config.mjs';

export async function getRates(http, wanted) {
  for (const url of URLS.rates) {
    const r = await http.getJson(url);
    if (!r.ok || !r.json) continue;
    const src = r.json.twd || r.json.rates; // 兩種來源格式都是「1 新台幣 = 多少外幣」
    if (!src) continue;
    const out = { TWD: 1 };
    for (const [k, v] of Object.entries(src)) if (Number(v) > 0) out[k.toUpperCase()] = 1 / Number(v);
    if (wanted.every((c) => out[c] > 0)) {
      const rates = {};
      for (const c of wanted) rates[c] = Number(out[c].toPrecision(6));
      return { rates, date: String(r.json.date || r.json.time_last_update_utc || '').slice(0, 16), source: new URL(url).host };
    }
  }
  return null;
}
