// 定時檢查（scripts/ci/clock.sh）：用假的 gh 指令測，不會連網。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SH = fileURLToPath(new URL('../ci/clock.sh', import.meta.url));
const at = (s) => Date.parse(`${s}:00+08:00`) / 1000; // 臺灣時間
// 假的 gh：把收到的指令記下來，照環境變數回答
const GH = `#!/usr/bin/env bash
echo "$*" >> "$OUT"
case "$*" in
  *last-full.txt*) case "$LAST" in none) echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;; down) echo 'gh: Bad Gateway (HTTP 502)' >&2; exit 1 ;; *) echo "$LAST" ;; esac ;;
  *update.yml/runs*) [ "$RUN" = down ] && exit 1; echo "$RUN" ;;
  *dispatches*) [ -z "$BLOCK" ] || exit 1 ;;
esac
`;
// 回傳這次請「更新特價資料」做什麼（auto＝完整更新、light＝只更新限時免費），沒有就是空的
function tick(now, last, { run = 'completed success 2026-12-25T00:00:00Z', light = '', block = '', slots = '02:05 10:00 18:00' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clock-'));
  fs.writeFileSync(path.join(dir, 'gh'), GH, { mode: 0o755 });
  const out = path.join(dir, 'out');
  fs.writeFileSync(out, '');
  const r = spawnSync('bash', [SH], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, OUT: out, LAST: String(typeof last === 'string' && /^\d{4}-/.test(last) ? at(last) : last), RUN: run, BLOCK: block, NOW: String(at(now)), SLOTS: slots, GITHUB_REPOSITORY: 'me/demo', LIGHT_CMD: light } });
  const asked = fs.readFileSync(out, 'utf8').split('\n').filter((x) => x.includes('dispatches')).map((x) => (x.match(/inputs\[mode\]=(\w+)/) || [])[1]);
  fs.rmSync(dir, { recursive: true });
  return { asked, code: r.status, text: r.stdout + r.stderr };
}

test('一天三個時段：輪到了、而且這個時段還沒更新過才更新', () => {
  for (const [now, last, want, why] of [
    ['2026-12-27T02:20', '2026-12-26T18:30', 'auto', '凌晨換檔後的第一次'],
    ['2026-12-27T03:10', '2026-12-27T02:20', '', '凌晨更新過了'],
    ['2026-12-27T01:50', '2026-12-26T18:30', '', '還沒到凌晨 2 點 05 分，算前一個時段'],
    ['2026-12-27T09:59', '2026-12-27T02:20', '', '還沒到早上 10 點'],
    ['2026-12-27T10:01', '2026-12-27T02:20', 'auto', '早上 10 點到了'],
    ['2026-12-27T13:40', '2026-12-27T02:20', 'auto', '排程晚到也補得上'],
    ['2026-12-27T18:05', '2026-12-27T13:40', 'auto', '早上那次晚了，傍晚照常'],
    ['2026-12-27T23:59', '2026-12-27T18:05', '', '晚上不用再更新'],
    ['2026-12-28T00:10', '2026-12-27T18:05', '', '過了半夜 12 點，還是算傍晚那一段'],
    ['2026-12-29T12:00', '2026-12-27T18:05', 'auto', '中間漏掉好幾次，只補一次'],
    ['2026-12-27T12:00', 'none', 'auto', '從來沒更新過'],
    ['2026-12-27T12:00', '亂碼', 'auto', '記號壞掉'],
  ]) {
    const r = tick(now, last);
    assert.deepEqual(r.asked, want ? [want] : [], `${why}：${r.text}`);
    assert.equal(r.code, 0, why);
  }
});

test('正在更新就不重複；剛剛才失敗的等一下再試，不會一直重來', () => {
  const now = '2026-12-27T10:30';
  const last = '2026-12-27T02:20';
  for (const s of ['in_progress null', 'queued null', 'waiting null', 'pending null']) assert.deepEqual(tick(now, last, { run: `${s} 2026-12-27T02:00:00Z` }).asked, [], s);
  assert.deepEqual(tick(now, last, { run: 'completed failure 2026-12-27T01:50:00Z' }).asked, [], '40 分鐘前失敗');
  assert.deepEqual(tick(now, last, { run: 'completed failure 2026-12-27T00:30:00Z' }).asked, ['auto'], '兩小時前失敗，再試一次');
  assert.deepEqual(tick(now, last, { run: 'completed cancelled 2026-12-27T02:20:00Z' }).asked, ['auto'], '被取消的不算失敗');
  assert.deepEqual(tick(now, last, { run: '' }).asked, ['auto'], '還沒有任何紀錄');
});

test('連不上 GitHub：這次不動作，也不會誤以為沒更新過', () => {
  for (const o of [['down', {}], ['2026-12-27T02:20', { run: 'down' }]]) {
    const r = tick('2026-12-27T10:30', ...o);
    assert.deepEqual(r.asked, []);
    assert.equal(r.code, 0);
  }
  assert.notEqual(tick('2026-12-27T10:30', '2026-12-27T02:20', { block: '1' }).code, 0, '叫不動更新程式時要看得出來');
});

test('還沒輪到完整更新：限時免費有變動才更新那一部分', () => {
  const [now, last] = ['2026-12-27T12:00', '2026-12-27T10:10'];
  assert.deepEqual(tick(now, last, { light: 'echo changed' }).asked, ['light']);
  assert.deepEqual(tick(now, last, { light: 'echo same' }).asked, []);
  assert.deepEqual(tick(now, last, { light: 'false' }).asked, [], '查不到就當作沒變');
  assert.deepEqual(tick('2026-12-27T18:10', last, { light: 'echo changed' }).asked, ['auto'], '輪到完整更新時就不用分開做');
  assert.deepEqual(tick(now, last, { light: 'echo changed', run: 'in_progress null 2026-12-27T04:00:00Z' }).asked, [], '正在更新');
});
