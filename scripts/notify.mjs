#!/usr/bin/env node
// 收藏特價通知。由 scripts/ci/notify.sh 呼叫。
//   node scripts/notify.mjs check   只檢查鑰匙對不對，不發通知
//   node scripts/notify.mjs         檢查收藏、發通知，把記號寫回 STATE_FILE
// 環境變數：NOTIFY_KEY（鑰匙）、STATE_FILE（記號存在哪裡）、FORCE=1（半夜也照發，手動執行時用）
import fs from 'node:fs/promises';
import { loadKeys } from './lib/push.mjs';
import { run } from './lib/notify.mjs';
await import('../site/config.js');

const cfg = globalThis.SSSHOP_CONFIG;
const keys = loadKeys(process.env.NOTIFY_KEY);
const paired = keys.signPub === cfg.push.sign && keys.boxPub === cfg.push.box;
if (!paired) {
  console.log('NG  通知鑰匙跟網站上的公開鑰匙對不起來');
  process.exitCode = 1;
} else if (process.argv[2] === 'check') {
  console.log('OK  通知鑰匙跟網站上的公開鑰匙是一對');
} else {
  const file = process.env.STATE_FILE || 'notify-state/notify.json';
  let state = {};
  try {
    state = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e; // 檔案壞掉就停下來，不然會當成第一次、全部重報
  }
  const next = await run({ keys, cfg, state, force: process.env.FORCE === '1' });
  if (next) await fs.writeFile(file, JSON.stringify(next));
}
