#!/usr/bin/env node
// 檢查每個資料來源連不連得上，並確認各地區的幣別跟設定檔寫的一樣。不會改動任何資料。
// 用法：node scripts/probe.mjs
import { COUNTRIES, HOME, HOST_LIMITS, USER_AGENT } from './lib/config.mjs';
import { createHttp } from './lib/http.mjs';
import { getRates } from './lib/rates.mjs';
import { queryUrl, itemsUrl, parsePrice, parseSingle, getTagNames, DATA_PRICE, DATA_OPTIONS, DATA_FULL } from './lib/steam.mjs';

const http = createHttp({ userAgent: USER_AGENT, hosts: structuredClone(HOST_LIMITS), timeoutMs: 60000, retries: 1, log: (m) => console.log('  · ' + m) });
let bad = 0;
const line = (ok, name, text) => {
  if (!ok) bad++;
  console.log(`${ok ? 'OK' : 'NG'}  ${name}：${text}`);
};
for (const c of COUNTRIES) {
  const t = Date.now();
  const r = await http.getJson(queryUrl({ cc: c.cc, lang: c.lang, count: 3, sort: 12, discounted: true, data: DATA_PRICE }));
  const res = r.json && r.json.response;
  const it = res && (res.store_items || []).find((x) => parsePrice(x));
  const price = it && parsePrice(it);
  line(!!price && c.sign.test(price.text), `${c.name} ${c.cc}`, price ? `特價 ${res.metadata.total_matching_records} 款，例如「${it.name}」${price.text}（−${price.c}%）${c.sign.test(price.text) ? '' : '← 幣別不符'}　${Date.now() - t}ms` : `HTTP ${r.status} ${r.error || ''}`);
}
{
  const t = Date.now();
  const r = await http.get(queryUrl({ cc: HOME, lang: 'tchinese', count: 1000, data: DATA_FULL }));
  line(r.ok, '一次 1000 款含詳細資料', `HTTP ${r.status}，${(r.text.length / 1e6).toFixed(1)}M 字，${Date.now() - t}ms`);
  const ids = (((r.ok && JSON.parse(r.text).response.store_items) || []).map((x) => x.appid)).slice(0, 100);
  const g = await http.getJson(itemsUrl({ cc: HOME, lang: 'tchinese', ids, data: DATA_PRICE }));
  line(g.ok && g.json.response.store_items.length === ids.length, '指定編號查 100 款', `HTTP ${g.status}，回 ${g.ok ? g.json.response.store_items.length : 0} 款`);
  // 垂死之光 2 常有比單買便宜的組合包，拿來確認「單買價」取得到
  const o = await http.getJson(itemsUrl({ cc: HOME, lang: 'tchinese', ids: [534380], data: DATA_OPTIONS }));
  const x = o.ok && o.json.response.store_items[0];
  line(!!(x && (x.purchase_options || []).length && parseSingle(x)), '每一種買法', x ? `「${x.name}」單買 ${(parseSingle(x) || {}).text}，共 ${(x.purchase_options || []).length} 種買法` : `HTTP ${o.status}`);
}
const tags = await getTagNames(http);
line(!!tags, '標籤中文名稱', tags ? `${Object.keys(tags).length} 個` : '抓不到');
const rates = await getRates(http, [...new Set(COUNTRIES.map((c) => c.cur))]);
line(!!rates, '匯率', rates ? `${rates.source} ${rates.date}　${Object.entries(rates.rates).slice(0, 5).map(([k, v]) => `${k}=${v}`).join(' ')}` : '抓不到');
console.log(bad ? `有 ${bad} 項異常` : '全部正常');
