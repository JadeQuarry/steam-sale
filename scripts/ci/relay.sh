#!/usr/bin/env bash
# 由 .github/workflows/clock.yml 呼叫：預約半小時後的下一次檢查，讓「定時檢查」自己一次接一次跑下去（接力）。
# GitHub 的排程常常晚到好幾個小時，偶爾還會漏掉，所以不靠它準時；只當備用，接力斷掉時由它重新接上。
# 等的半小時是 GitHub 專案設定裡 wait-30-min 這個環境的等待時間（Settings → Environments），等的時候不佔機器。
# SSShop 和 SSShop PC 用的是同一份檔案，改了要兩邊一起更新。
# 環境變數：RELAY（這一棒是幾點預約的；排程或手動執行的是空的）、GH_TOKEN、GITHUB_REPOSITORY、GITHUB_RUN_ID。
set -uo pipefail

CLOCK="repos/${GITHUB_REPOSITORY:?}/actions/workflows/clock.yml"
ME="${GITHUB_RUN_ID:?}"
RELAY="${RELAY:-}"
MIN_WAIT="${MIN_WAIT:-600}" # 至少要等到這麼多秒才接下去，免得沒設定等待時間時一直重跑
now="${NOW:-$(date +%s)}"

if [ -n "$RELAY" ] && { ! [[ "$RELAY" =~ ^[0-9]{10}$ ]] || [ $((now - RELAY)) -lt "$MIN_WAIT" ]; }; then
  echo '這一棒沒有等到時間，先停在這裡，等 GitHub 的排程來接。'
  echo '請看 GitHub 專案的 Settings → Environments → wait-30-min，等待時間要設成 30 分鐘。'
  exit 0
fi

# 已經有下一棒在等就不用再預約。不小心有兩條接力時，只留比較新的那條
filter="[.workflow_runs[] | select(.display_title == \"接力檢查\" and .status != \"completed\" and .id != $ME)"
[ -z "$RELAY" ] || filter="$filter | select(.id > $ME)"
if others="$(gh api "$CLOCK/runs?branch=main&per_page=50" --jq "$filter] | length")"; then
  if [ "$others" != 0 ]; then
    echo '已經有下一棒在等了。'
    exit 0
  fi
elif [ -z "$RELAY" ]; then
  echo '連不上 GitHub，下次再接。' # 不知道有沒有人在等，寧可不接，也不要多開一條
  exit 0
fi

# 叫不動就隔久一點再試，總共撐兩三分鐘
for wait in 5 10 20 40 80 0; do
  if gh api -X POST "$CLOCK/dispatches" -f ref=main -f "inputs[relay]=$now"; then
    echo '已經預約半小時後的下一次檢查。'
    exit 0
  fi
  sleep "${RETRY_SECONDS:-$wait}"
done
echo '::warning::沒有預約成功，等 GitHub 的排程來接。'
