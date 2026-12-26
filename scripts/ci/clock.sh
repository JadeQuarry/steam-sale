#!/usr/bin/env bash
# 由 .github/workflows/clock.yml 呼叫：看現在要不要更新，要的話就請「更新特價資料」去做。
# 一天更新三次，SLOTS 是每一次的起點（臺灣時間）。每半小時來看一次（怎麼準時來，寫在 relay.sh）：
# 這個時段還沒更新過，先到的那一次就更新；更新過了就直接結束。所以晚到或漏掉一次，下一次都補得回來。
# SSShop 和 SSShop PC 用的是同一份檔案，改了要兩邊一起更新。
# 環境變數：SLOTS、GH_TOKEN、GITHUB_REPOSITORY；LIGHT_CMD＝還沒輪到時要另外檢查的事（印出 changed 就只更新那一部分）。
set -uo pipefail

SLOTS="${SLOTS:-02:00 10:00 18:00}"
REPO="${GITHUB_REPOSITORY:?}"
RETRY_AFTER="${RETRY_AFTER:-5400}" # 上次更新失敗的話，隔幾秒再試
now="${NOW:-$(date +%s)}"
hm() { TZ=Asia/Taipei date -d "@$1" +'%m/%d %H:%M'; }

# 現在這個時段是從什麼時候開始的
start=0
for back in 1 0; do
  day="$(TZ=Asia/Taipei date -d "@$((now - back * 86400))" +%F)"
  for s in $SLOTS; do
    t="$(date -d "$day $s +0800" +%s)"
    if [ "$t" -le "$now" ] && [ "$t" -gt "$start" ]; then start="$t"; fi
  done
done

# 上次完整更新的時間記在 state 分支。連不上跟「還沒有記號」要分清楚，不然會一直重複更新
if ! last="$(gh api -H 'Accept: application/vnd.github.raw+json' "repos/$REPO/contents/last-full.txt?ref=state" 2>/tmp/clock-err)"; then
  if ! grep -q 'HTTP 404' /tmp/clock-err; then
    echo "連不上 GitHub，下次再看。"
    exit 0
  fi
  last=0
fi
[[ "$last" =~ ^[0-9]+$ ]] || last=0

if [ "$last" -ge "$start" ]; then
  echo "這個時段（$(hm "$start") 起）在 $(hm "$last") 更新過了。"
  [ -n "${LIGHT_CMD:-}" ] || exit 0
  what=light
else
  what=auto
fi

# 正在更新，或剛剛才失敗的，都先不動
if ! run="$(gh api "repos/$REPO/actions/workflows/update.yml/runs?branch=main&per_page=1" --jq '.workflow_runs[0] | select(.) | "\(.status) \(.conclusion) \(.updated_at)"')"; then
  echo "連不上 GitHub，下次再看。"
  exit 0
fi
read -r status result ended <<< "$run"
if [ -n "$status" ] && [ "$status" != completed ]; then
  echo "正在更新，這次不用做。"
  exit 0
fi
if [ "$result" = failure ] && [ $((now - $(date -d "$ended" +%s))) -lt "$RETRY_AFTER" ]; then
  echo "剛剛沒有更新成功，晚一點再試。"
  exit 0
fi

if [ "$what" = light ]; then
  got="$($LIGHT_CMD | tee /dev/stderr | tail -n 1)"
  [ "$got" = changed ] || exit 0
fi

if ! gh api -X POST "repos/$REPO/actions/workflows/update.yml/dispatches" -f ref=main -f "inputs[mode]=$what"; then
  echo "::error::叫不動更新程式"
  exit 1
fi
echo "已經請「更新特價資料」開始做（$what）。"
