// 接力（scripts/ci/relay.sh）：用假的 gh 指令測，不會連網。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const file = (p) => fileURLToPath(new URL(p, import.meta.url));
const NOW = 1798300000;
const ME = 500;
// 假的 gh：預約的指令記下來；查詢就把 RUNS 照真正的 --jq 篩一遍
const GH = `#!/usr/bin/env bash
echo "$*" >> "$OUT"
case "$*" in
  *dispatches*) n=$(grep -c dispatches "$OUT"); [ "$n" -gt "$FAIL" ] ;;
  *runs*) [ "$RUNS" = down ] && exit 1; while [ $# -gt 1 ]; do shift; [ "$1" = --jq ] && { jq -r "$2" <<< "$RUNS"; exit; }; done ;;
esac
`;
const one = (id, status = 'waiting', title = '接力檢查') => ({ id, status, display_title: title });
// relay＝幾秒前預約的（null＝排程或手動執行的）；runs＝GitHub 上現在的執行紀錄；fail＝前幾次預約會失敗
function go({ relay = null, runs = [], fail = 0 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-'));
  fs.writeFileSync(path.join(dir, 'gh'), GH, { mode: 0o755 });
  const out = path.join(dir, 'out');
  fs.writeFileSync(out, '');
  const r = spawnSync('bash', [file('../ci/relay.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, OUT: out, FAIL: String(fail), RETRY_SECONDS: '0', NOW: String(NOW), GITHUB_RUN_ID: String(ME), GITHUB_REPOSITORY: 'me/demo',
    RELAY: relay === null ? '' : typeof relay === 'number' ? String(NOW - relay) : relay, RUNS: runs === 'down' ? 'down' : JSON.stringify({ workflow_runs: [one(ME, 'in_progress', relay === null ? '定時檢查' : '接力檢查'), ...runs] }) } });
  const asked = fs.readFileSync(out, 'utf8').split('\n').filter((x) => x.includes('dispatches'));
  fs.rmSync(dir, { recursive: true });
  assert.equal(r.status, 0, r.stderr); // 接不上也不算失敗，免得一直寄信
  return { n: asked.length, asked, text: r.stdout + r.stderr };
}

test('接力：等到時間的那一棒，預約下一棒', () => {
  const r = go({ relay: 1805 });
  assert.equal(r.n, 1);
  assert.match(r.asked[0], /repos\/me\/demo\/actions\/workflows\/clock\.yml\/dispatches/);
  assert.ok(r.asked[0].includes('ref=main') && r.asked[0].includes(`inputs[relay]=${NOW}`), r.asked[0]);
});

test('接力：沒有等到時間（還沒設定等待 30 分鐘）就停下來，不會一直重跑', () => {
  for (const s of [0, 20, 599]) {
    const r = go({ relay: s });
    assert.equal(r.n, 0, `${s} 秒`);
    assert.match(r.text, /wait-30-min/, '要說去哪裡設定');
  }
  for (const s of ['1', 'abc', String(NOW + 60)]) assert.equal(go({ relay: s }).n, 0, `奇怪的記號 ${s}`);
  assert.equal(go({ relay: 600 }).n, 1);
});

test('排程或手動執行的：沒有人在等才開始接力，已經有的話不多開一條', () => {
  assert.equal(go().n, 1, '接力斷掉了，重新接上');
  assert.equal(go({ runs: [one(400, 'completed'), one(410, 'in_progress', '定時檢查')] }).n, 1, '跑完的接力、別的定時檢查都不算');
  for (const s of ['waiting', 'queued', 'pending', 'requested', 'in_progress']) assert.equal(go({ runs: [one(400, s)] }).n, 0, s);
});

test('不小心有兩條接力時：只留比較新的那條，不會越來越多，也不會兩條都停', () => {
  assert.equal(go({ relay: 1800, runs: [one(600)] }).n, 0, '有比我新的，我就不接了');
  assert.equal(go({ relay: 1800, runs: [one(400), one(410, 'in_progress')] }).n, 1, '我是最新的，由我接下去');
});

test('查不到或叫不動：接力的那一棒照樣接下去；排程來的不冒險多開；多試幾次還是不行就留給排程', () => {
  assert.equal(go({ relay: 1800, runs: 'down' }).n, 1);
  assert.equal(go({ runs: 'down' }).n, 0);
  assert.equal(go({ relay: 1800, fail: 2 }).n, 3, '前兩次失敗，第三次成功');
  assert.equal(go({ relay: 1800, fail: 5 }).n, 6, 'GitHub 出狀況兩三分鐘，撐得過去');
  const r = go({ relay: 1800, fail: 9 });
  assert.equal(r.n, 6);
  assert.match(r.text, /::warning::/);
});

test('clock.yml：名稱、環境、記號要跟 relay.sh 對得起來', () => {
  const yml = fs.readFileSync(file('../../.github/workflows/clock.yml'), 'utf8');
  assert.match(yml, /^run-name: \$\{\{ inputs\.relay && '接力檢查' \|\| '定時檢查' \}\}$/m);
  assert.match(yml, /name: wait-30-min\n\s+deployment: false/);
  assert.match(yml, /RELAY: \$\{\{ inputs\.relay \}\}/);
  assert.ok(yml.indexOf('bash scripts/ci/relay.sh') < yml.indexOf('bash scripts/ci/clock.sh'), '先預約下一次再檢查，檢查卡住也不會斷');
});
