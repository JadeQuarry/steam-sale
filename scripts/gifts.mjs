#!/usr/bin/env node
// 給「定時檢查」用：限時免費跟網站上的一樣就印出 same，有變動就印出 changed。
import { HOST_LIMITS, USER_AGENT } from './lib/config.mjs';
import { createHttp } from './lib/http.mjs';
import { giftsChanged } from './lib/gifts.mjs';

const { GITHUB_REPOSITORY: repo, GH_TOKEN: token } = process.env;
const r = await fetch(`https://api.github.com/repos/${repo}/contents/gifts.json?ref=state`, { headers: { accept: 'application/vnd.github.raw+json', 'user-agent': USER_AGENT, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
const last = r.ok ? await r.json() : null;
const http = createHttp({ userAgent: USER_AGENT, hosts: structuredClone(HOST_LIMITS), timeoutMs: 60000, log: (m) => console.error('  · ' + m) });
console.log((await giftsChanged(http, { last })) ? 'changed' : 'same');
