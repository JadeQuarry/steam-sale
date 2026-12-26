#!/usr/bin/env bash
# 由 .github/workflows/update.yml 呼叫，每次更新實際要做的事都在這裡。
# 環境變數：MODE（update、auto、light、probe 或 rules，說明在 update.yml）、ARGS（臨時調整上限，例如 FETCH_MINUTES=30）、GITHUB_TOKEN。
set -uo pipefail

MODE="${MODE:-update}"
REMOTE_URL="${REMOTE_URL:-https://x-access-token:${GITHUB_TOKEN:-}@github.com/${GITHUB_REPOSITORY:-}.git}"
FETCH_CMD="${FETCH_CMD:-npm run -s update}"
PROBE_CMD="${PROBE_CMD:-node scripts/probe.mjs}"
BOT_NAME='github-actions[bot]'
BOT_MAIL='41898282+github-actions[bot]@users.noreply.github.com'

WORK="$(mktemp -d)"
LOG="$WORK/log/last-run.txt"
mkdir -p "$WORK/log" state cache
# 只更新限時免費的紀錄另外放一個檔，完整更新的那一份才不會被蓋掉
if [ "$MODE" = light ]; then LOG="$WORK/log/last-light.txt"; fi
if git fetch -q --depth=1 origin log 2>/dev/null; then git archive FETCH_HEAD | tar -x -C "$WORK/log"; fi
: > "$LOG"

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
  push_orphan "$WORK/log" log "log $(date -u +%FT%TZ)" || echo "::warning::這次的紀錄沒有存成功"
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

# 例行的更新（auto、light）不做來源檢查；手動執行或程式有更動時才做。
if [ "$MODE" = probe ] || [ "$MODE" = update ]; then
  say ""
  say "── 檢查資料來源 ──"
  $PROBE_CMD 2>&1 | tee -a "$LOG"
fi
if [ "$MODE" = probe ]; then exit 0; fi

say ""
now="$(date +%s)" # 這次更新從什麼時候開始，最後記到 last-full.txt，定時檢查（clock.sh）會看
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

# 只更新限時免費：價格沿用快取裡的。快取不見了就改做完整更新
if [ "$MODE" = light ]; then
  if [ -s cache/base.json ] && [ -s cache/detail.txt ]; then export ONLY=gifts
  else
    say "沒有快取，這次改做完整更新。"
    MODE=auto
  fi
fi

say ""
say "── 抓各地區價格並產生資料 ──"
$FETCH_CMD 2>&1 | tee -a "$LOG"
if [ "${PIPESTATUS[0]}" -ne 0 ]; then exit 1; fi
say "網頁資料：$(find site/data -type f | wc -l) 個檔，共 $(du -sh site/data | cut -f1)"

# 只更新限時免費的、有用進階參數的，都不算這個時段的完整更新
if [ "$MODE" != light ] && [ -z "${ARGS:-}" ]; then echo "$now" > state/last-full.txt; fi

say ""
say "── 存回狀態 ──"
if push_orphan state state "state $(date -u +%F)"; then
  say "已存回"
else
  say "存回失敗"
  exit 1
fi

# 告訴 workflow 可以發布網站了。
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "deploy=1" >> "$GITHUB_OUTPUT"
  if [ "$MODE" != light ]; then echo "cache=1" >> "$GITHUB_OUTPUT"; fi # 價格有重抓，快取才需要存
fi
say "資料已備妥，接著發布網站。"
