// 用 Firebase 官方模擬器測安全規則。規則檔只有一份，放在 SSShop 專案（兩個網站共用同一個資料庫），這裡抓下來測。
// 只在 GitHub 那台暫時的機器上跑，不會連到真正的資料庫。執行方式：Actions →「更新特價資料」→ Run workflow，mode 選 rules。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const url = 'https://api.github.com/repos/JadeQuarry/eshop-sale/contents/firebase/firestore.rules';
const r = await fetch(url, { headers: { accept: 'application/vnd.github.raw+json', ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) } });
if (!r.ok) throw new Error(`抓不到規則檔：HTTP ${r.status}`);
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rules-'));
await fs.writeFile(path.join(dir, 'firestore.rules'), await r.text());
await fs.writeFile(path.join(dir, 'firebase.json'), JSON.stringify({ firestore: { rules: 'firestore.rules' }, emulators: { auth: { port: 9099 }, firestore: { port: 8080 }, ui: { enabled: false }, singleProjectMode: false } }));
// 新版工具需要 Java 25；機器上沒有的話改用支援 Java 21 的舊版
const new25 = process.env.JAVA_HOME_25_X64;
const java = new25 || process.env.JAVA_HOME_21_X64 || process.env.JAVA_HOME || '';
const tool = new25 ? 'firebase-tools@latest' : 'firebase-tools@14';
const env = { ...process.env, CI: '1', FIREBASE_CLI_DISABLE_UPDATE_CHECK: '1', ...(java ? { JAVA_HOME: java, PATH: `${java}/bin:${process.env.PATH}` } : {}) };
const p = spawnSync('npx', ['-y', tool, 'emulators:exec', '--project', 'demo-ssshop', '--config', path.join(dir, 'firebase.json'), '--only', 'auth,firestore', `node ${process.cwd()}/scripts/test/rules-live.mjs`], { stdio: 'inherit', env });
process.exit(p.status ?? 1);
