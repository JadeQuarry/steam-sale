#!/usr/bin/env bash
# 由 .github/workflows/update.yml 呼叫，每次更新實際要做的事都在這裡。
# 環境變數：MODE（update、probe 或 rules）、ARGS（臨時調整上限，例如 FETCH_MINUTES=30）、GITHUB_TOKEN。
set -uo pipefail

MODE="${MODE:-update}"
REMOTE_URL="${REMOTE_URL:-https://x-access-token:${GITHUB_TOKEN:-}@github.com/${GITHUB_REPOSITORY:-}.git}"
FETCH_CMD="${FETCH_CMD:-npm run -s update}"
PROBE_CMD="${PROBE_CMD:-node scripts/probe.mjs}"
DAY_START="${DAY_START:-02:00}" # 新的一天從臺灣時間幾點算起（Steam 的特價凌晨 2 點換檔）
BOT_NAME='github-actions[bot]'
BOT_MAIL='41898282+github-actions[bot]@users.noreply.github.com'

WORK="$(mktemp -d)"
LOG="$WORK/log/last-run.txt"
mkdir -p "$WORK/log" state cache

say() { printf '%s\n' "$*" | tee -a "$LOG"; }

# 把一個資料夾的內容存成某個分支「唯一的一筆」提交，分支不會越長越大。
# 這裡的輸出不寫進紀錄檔，因為紀錄檔是公開的。
push_orphan() {
  local dir="$1" branch="$2" msg="$3"
  (
    cd "$dir" || exit 1
    rm -rf .git
    git init -q -b "$branch" &&
      git add -A &&
      git -c user.name="$BOT_NAME" -c user.email="$BOT_MAIL" commit -q -m "$msg" &&
      git push -q -f "$REMOTE_URL" "$branch"
  )
}

# 不論成功或失敗，都把這次的紀錄放到 log 分支，事後才查得到原因。
finish() {
  local code=$?
  trap - EXIT
  if [ -n "${TICK:-}" ]; then
    pkill -P "$TICK" 2>/dev/null
    kill "$TICK" 2>/dev/null
    wait "$TICK" 2>/dev/null
  fi
  say "結束：exit $code　$(date -u +%FT%TZ)"
  # 跳過的那幾次不存紀錄，才不會蓋掉今天真正更新的那一份
  [ -n "${SKIP:-}" ] || push_orphan "$WORK/log" log "log $(date -u +%FT%TZ)" || echo "::warning::這次的紀錄沒有存成功"
  exit "$code"
}
trap finish EXIT

# 更新要跑一陣子：每隔幾分鐘先把目前的紀錄存一次，中途也看得到進度
(
  exec </dev/null >/dev/null 2>&1
  while sleep "${TICK_SECONDS:-120}"; do
    push_orphan "$WORK/log" log "log（進行中）$(date -u +%FT%TZ)"
  done
) &
TICK=$!

say "開始：$(date -u +%FT%TZ)　event=${GITHUB_EVENT_NAME:-local}　mode=$MODE　run=${GITHUB_RUN_ID:-}　sha=${GITHUB_SHA:-}"

if [ "$MODE" = rules ]; then
  say ""
  say "── 測試資料庫的安全規則 ──"
  node scripts/ci/check-rules.mjs 2>&1 | tee -a "$LOG"
  exit "${PIPESTATUS[0]}"
fi

# 排程的例行更新不做來源檢查；手動執行或程式有更動時才做。
if [ "$MODE" = probe ] || [ "${GITHUB_EVENT_NAME:-}" != schedule ]; then
  say ""
  say "── 檢查資料來源 ──"
  $PROBE_CMD 2>&1 | tee -a "$LOG"
fi
if [ "$MODE" = probe ]; then exit 0; fi

say ""
say "── 取回上次的狀態 ──"
if git ls-remote --exit-code --heads origin state >/dev/null 2>&1; then
  if git fetch -q --depth=1 origin state && git archive FETCH_HEAD | tar -x -C state; then
    say "已取回（狀態 $(find state -type f | wc -l) 個檔，快取 $(find cache -type f | wc -l) 個檔 $(du -sh cache | cut -f1)）"
  else
    say "取回失敗"
    exit 1
  fi
else
  say "還沒有存過狀態，這是第一次。"
fi

# 一天只更新一次。GitHub 的排程常常晚到幾個小時，偶爾還會漏掉，所以同一個早上排了好幾個時間：
# 今天已經完整更新過的話，後面幾次就直接結束，不重抓、也不重新發布。
now="$(date +%s)"
if [ "${GITHUB_EVENT_NAME:-}" = schedule ]; then
  last="$(cat state/last-full.txt 2>/dev/null)"
  today="$(date -d "$(TZ=Asia/Taipei date +%F) $DAY_START +0800" +%s)"
  if [ "$today" -gt "$now" ]; then today=$((today - 86400)); fi
  if [[ "$last" =~ ^[0-9]+$ ]] && [ "$last" -ge "$today" ]; then
    SKIP=1
    echo "今天 $(TZ=Asia/Taipei date -d "@$last" +%H:%M) 已經完整更新過，這次跳過。"
    exit 0
  fi
fi

say ""
say "── 自我檢查 ──"
npm test 2>&1 | tail -n 9 | tee -a "$LOG"
if [ "${PIPESTATUS[0]}" -ne 0 ]; then exit 1; fi

# 進階參數可以暫時調整各種上限（只接受 config.mjs 裡有的名稱與數字）
for kv in ${ARGS:-}; do
  if [[ "$kv" =~ ^[A-Z_]+=[0-9]+$ ]] && grep -q "^  ${kv%%=*}:" scripts/lib/config.mjs; then
    export "${kv?}"
    say "臨時調整：$kv"
  fi
done

say ""
say "── 抓各地區價格並產生資料 ──"
$FETCH_CMD 2>&1 | tee -a "$LOG"
if [ "${PIPESTATUS[0]}" -ne 0 ]; then exit 1; fi
say "網頁資料：$(find site/data -type f | wc -l) 個檔，共 $(du -sh site/data | cut -f1)"

# 有用進階參數的是臨時的小更新，不算今天的完整更新
if [ -z "${ARGS:-}" ]; then echo "$now" > state/last-full.txt; fi

say ""
say "── 存回狀態 ──"
if push_orphan state state "state $(date -u +%F)"; then
  say "已存回"
else
  say "存回失敗"
  exit 1
fi

# 告訴 workflow 可以發布網站了。
if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "deploy=1" >> "$GITHUB_OUTPUT"; fi
say "資料已備妥，接著發布網站。"
