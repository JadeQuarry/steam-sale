#!/usr/bin/env bash
# 由 .github/workflows/notify.yml 呼叫：取回「通知過了」的記號 → 檢查收藏、發通知 → 存回記號。
# 記號放在 notify 分支，永遠只有一筆提交；同時放一份只有數量的紀錄 last-run.txt。
# 環境變數：MODE（run 或 check）、FORCE、NOTIFY_KEY、GITHUB_TOKEN。
set -uo pipefail

REMOTE_URL="${REMOTE_URL:-https://x-access-token:${GITHUB_TOKEN:-}@github.com/${GITHUB_REPOSITORY:-}.git}"
NOTIFY_CMD="${NOTIFY_CMD:-node scripts/notify.mjs}"
DIR="$(mktemp -d)"
export STATE_FILE="$DIR/notify.json"

if [ "${MODE:-run}" = check ]; then
  exec $NOTIFY_CMD check
fi

git ls-remote --exit-code --heads "$REMOTE_URL" notify >/dev/null 2>&1
case $? in
  0) git clone -q --depth=1 --branch notify "$REMOTE_URL" "$DIR" 2>/dev/null || { echo '記號取回失敗，這次不發，免得把舊的特價重報。'; exit 1; } ;;
  2) echo '還沒有記號，這是第一次。' ;; # 確定連得上、只是沒有這個分支
  *) echo '連不上 GitHub，這次不發。'; exit 1 ;;
esac

before="$(cat "$STATE_FILE" 2>/dev/null)"
$NOTIFY_CMD 2>&1 | tee "$DIR/last-run.txt"
code=${PIPESTATUS[0]}
after="$(cat "$STATE_FILE" 2>/dev/null)"
[ "$before" = "$after" ] && exit "$code" # 半夜或出錯，記號沒有變，不用存
echo "時間：$(date -u +%FT%TZ)　event=${GITHUB_EVENT_NAME:-local}　run=${GITHUB_RUN_ID:-}　exit=$code" >> "$DIR/last-run.txt"

cd "$DIR" || exit 1
rm -rf .git
git init -q -b notify && git add notify.json last-run.txt &&
  git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -q -m "notify $(date -u +%F)" || exit 1
# 沒存成功的話，下次會把同一批再報一次，所以多試幾次
for i in 1 2 3 4; do
  git push -q -f "$REMOTE_URL" notify 2>/dev/null && { echo '記號已存回。'; exit "$code"; }
  sleep $((i * ${RETRY_SECONDS:-5}))
done
echo '::error::記號沒有存成功，下次可能會重複通知'
exit 1
