#!/usr/bin/env node
// 收藏特價通知。用法：node scripts/notify.mjs check（只檢查鑰匙，不發通知）
import { loadKeys } from './lib/push.mjs';
await import('../site/config.js');

const { push } = globalThis.SSSHOP_CONFIG;
const keys = loadKeys(process.env.NOTIFY_KEY);
const ok = keys.signPub === push.sign && keys.boxPub === push.box;
console.log(ok ? 'OK  通知鑰匙跟網站上的公開鑰匙是一對' : 'NG  通知鑰匙跟網站上的公開鑰匙對不起來');
process.exitCode = ok ? 0 : 1;
