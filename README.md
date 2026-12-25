# SSShop PC by Justin

查看 Steam 的特價，並對照各地區的價格。跟任天堂版的 [SSShop](https://github.com/JadeQuarry/eshop-sale) 是一對，外觀與操作相同。個人使用的非官方工具，與 Valve 和 Steam 無關。

網址：https://jadequarry.github.io/steam-sale/

## 它怎麼運作

1. GitHub 每天自動執行兩次 `scripts/fetch.mjs`（台灣時間 02:23、14:23），向 Steam 抓 27 個地區的特價。Steam 的特價在台灣時間凌晨 2 點換檔（夏令時間為 1 點），所以排在換檔之後。
2. 抓完產生一批資料檔，連同 `site/` 裡的網頁一起發布到 GitHub Pages。
3. 你用手機或電腦開網址就能看。平常不需要做任何事。

## 清單怎麼分「熱門」和「全部」

Steam 大特賣時，光台灣區就有七萬多款在特價，很多幾乎沒人玩過。所以預設只列「熱門」：評論 100 則以上，或熱銷排行前 1000 名。切到「全部」才會再下載其餘的。門檻在 `scripts/lib/config.mjs` 的 `HOT_REVIEWS` 與 `HOT_RANK`。

## 常見狀況

| 狀況 | 怎麼處理 |
|---|---|
| 想立刻更新一次 | Actions →「更新特價資料」→ Run workflow |
| 網頁顯示「還沒有資料」 | 第一次更新還沒跑完，或更新失敗。到 Actions 看最新一次的結果 |
| 某個地區寫「上次的」 | 那個地區這次沒抓到，先沿用上一次的價格，下次會再試 |
| 更新失敗（紅色叉叉） | 網頁會維持上一次的資料，不會壞掉。點進去看「抓各地區價格並產生資料」那一步最後幾行的訊息 |
| 懷疑資料來源改版了 | Actions →「更新特價資料」→ Run workflow，mode 選 `probe`，會逐項列出 OK 或 NG |
| 排程自己停了 | GitHub 對長期沒有活動的專案會暫停排程，到 Actions 頁面按 Enable 即可 |

每次更新的紀錄也會存到 `log` 分支的 `last-run.txt`，不用登入就能看。

## 資料從哪來

| 資料 | 來源 |
|---|---|
| 價格、折扣、截止時間、名稱、好評率、語言、標籤、介紹、截圖、預告片 | Steam 商店的公開查詢介面（api.steampowered.com，不需要登入或金鑰） |
| 標籤的中文名稱 | Steam 商店 |
| 匯率 | 公開的每日匯率資料 |

這些介面不是 Steam 正式提供給外部使用的，哪天改版就得跟著調整程式。程式會表明自己的身分、放慢速度連線；如果被拒絕連線，不會偽裝硬闖。圖片與影片直接連到 Steam 的檔案，這裡不另存。

## 已知的限制

- **各地區價格只供參考**：Steam 不能跨區購買。條款禁止用 VPN 等方式假裝在別的國家，換地區要用當地的付款方式，而且三個月只能換一次。
- **價格是單買價**：組合包有時比單買還便宜，Steam 會把它當成最划算的買法；這裡一律列遊戲本身單買的價格。
- **史低**：只從第一次執行那天開始累積，滿 14 天後才會顯示「史低」標籤。更早的歷史低價請看遊戲頁面裡的 SteamDB 或 IsThereAnyDeal 連結。
- **沒特價的定價**：台灣區每 3 天整批更新一次；其他地區每次更新輪流選 2 個，大約一星期輪完一遍。特價中的每次都會更新。
- **隱藏成人向**：依 Steam 官方的「成人限定」「頻繁裸露」標示；只標了「部分裸露」的再看名稱判斷。標為成人的遊戲不會顯示圖片與影片。
- **只收錄遊戲本體**：沒有追加內容、軟體、原聲帶與免費遊戲。

## 玩家標籤

「評論」分頁可以替遊戲留標籤，所有打開網站的人都看得到。跟任天堂版共用同一個 Firebase 資料庫（專案 `ssshop-99e0d`），規則與管理方式也相同，請看 [SSShop 的說明](https://github.com/JadeQuarry/eshop-sale#玩家標籤)。Steam 遊戲的代碼以 `est` 開頭，不會跟任天堂的混在一起。

## 想自己調整

| 想做的事 | 改哪裡 |
|---|---|
| 讓某款遊戲可以用中文俗名搜尋到 | `scripts/aliases.txt` 加一行 |
| 增減地區、改地區順序 | `scripts/lib/config.mjs` 的 `COUNTRIES` |
| 改「熱門」的門檻 | `scripts/lib/config.mjs` 的 `HOT_REVIEWS`、`HOT_RANK` |
| 改更新時間 | `.github/workflows/update.yml` 的 `cron`（用的是 UTC 時間，台灣時間減 8 小時） |
| 開關玩家標籤 | `site/config.js` |
| 改畫面 | `site/index.html`、`site/style.css`、`site/app.js` |

## 在自己電腦上執行（非必要）

需要 Node.js 20 以上。

```
npm test                 # 跑自動測試（不會連網）
node scripts/probe.mjs   # 檢查每個資料來源連不連得上
npm run update           # 真的抓一次資料，輸出到 site/data
```

看畫面：在 `site` 資料夾裡執行 `python -m http.server 8000`，再用瀏覽器開 `http://localhost:8000`。

## 資料夾

```
site/                網頁（app 本體）；site/data 是自動產生的資料
scripts/
  fetch.mjs          主程式
  probe.mjs          檢查資料來源
  aliases.txt        台灣慣用譯名（搜尋用）
  lib/config.mjs     設定：地區、網址、各種上限
  lib/steam.mjs      向 Steam 要資料並整理
  lib/prices.mjs     各地區價格與最低價紀錄
  lib/build.mjs      產生網頁要讀的檔
  lib/pack.mjs       把長網址縮短存檔（還原的規則在 site/assets.js）
  lib/http.mjs       連線：限速、重試、逾時
  test/              自動測試與假的 Steam
  ci/run.sh          每次更新實際執行的步驟
.github/workflows/update.yml   每天自動更新的排程
```

追蹤紀錄（從哪天開始、台灣區最低價）存在 `state` 分支；可以重抓的大檔放在 GitHub 的快取。兩者都由排程自動維護，不用理它。
