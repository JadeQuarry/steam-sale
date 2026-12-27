// 設定檔：地區清單、資料來源網址、抓取上限。
// 想增減地區，改 COUNTRIES 即可（cc 是 Steam 商店用的國家代碼）。

// sign：Steam 回傳的價格文字該有的貨幣符號。對不上就代表這個地區換了幣別，程式會先不更新它，免得換算出錯。
// tag：畫面上顯示的代碼（沒寫就用 cc）。
// lang：順便向這個地區要哪一種語言的遊戲名稱（英文名、日文名、簡體名，搜尋時用得到）。
export const COUNTRIES = [
  { cc: 'TW', name: '臺灣', cur: 'TWD', lang: 'tchinese', sign: /NT\$/ },
  { cc: 'HK', name: '香港', cur: 'HKD', sign: /HK\$/ },
  { cc: 'JP', name: '日本', cur: 'JPY', lang: 'japanese', sign: /¥/ },
  { cc: 'KR', name: '韓國', cur: 'KRW', sign: /₩/ },
  { cc: 'CN', name: '中國', cur: 'CNY', lang: 'schinese', sign: /¥/ },
  { cc: 'SG', name: '新加坡', cur: 'SGD', sign: /S\$/ },
  { cc: 'MY', name: '馬來西亞', cur: 'MYR', sign: /RM/ },
  { cc: 'TH', name: '泰國', cur: 'THB', sign: /฿/ },
  { cc: 'PH', name: '菲律賓', cur: 'PHP', sign: /^(P|₱)/ },
  { cc: 'ID', name: '印尼', cur: 'IDR', sign: /Rp/ },
  { cc: 'VN', name: '越南', cur: 'VND', sign: /₫/ },
  { cc: 'IN', name: '印度', cur: 'INR', sign: /₹/ },
  { cc: 'US', name: '美國', cur: 'USD', lang: 'english', sign: /^\$/ },
  { cc: 'CA', name: '加拿大', cur: 'CAD', sign: /C(DN)?\$/ },
  { cc: 'MX', name: '墨西哥', cur: 'MXN', sign: /Mex\$/ },
  { cc: 'BR', name: '巴西', cur: 'BRL', sign: /R\$/ },
  { cc: 'AR', name: '阿根廷', cur: 'USD', sign: /^\$/ }, // Steam 在阿根廷與土耳其用美元計價
  { cc: 'CL', name: '智利', cur: 'CLP', sign: /CLP\$/ },
  { cc: 'CO', name: '哥倫比亞', cur: 'COP', sign: /COL\$/ },
  { cc: 'GB', name: '英國', cur: 'GBP', sign: /£/ },
  { cc: 'NL', tag: 'EU', name: '歐元區', cur: 'EUR', sign: /€/ }, // 歐元國家價格相同，用荷蘭查（德國因為分級規定會少掉約九千款）
  { cc: 'PL', name: '波蘭', cur: 'PLN', sign: /zł/ },
  { cc: 'UA', name: '烏克蘭', cur: 'UAH', sign: /₴/ },
  { cc: 'KZ', name: '哈薩克', cur: 'KZT', sign: /₸/ },
  { cc: 'TR', name: '土耳其', cur: 'USD', sign: /^\$/ },
  { cc: 'ZA', name: '南非', cur: 'ZAR', sign: /^R/ },
  { cc: 'AU', name: '澳洲', cur: 'AUD', sign: /A\$/ },
];
export const HOME = 'TW'; // 以哪一區為主：名稱、語言、好評率、詳細資料都用這一區的

// 價格的記法或算法改過，舊紀錄不能再接著用時，把這個數字加 1：下次更新會清掉舊紀錄（包含最低價）從頭抓。
export const DATA_VERSION = 2;

export const URLS = {
  query: 'https://api.steampowered.com/IStoreQueryService/Query/v1/', // 依條件列出遊戲（一次最多 1000 款）
  items: 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/', // 指定編號查遊戲
  players: 'https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/', // 一款遊戲現在幾個人在玩
  weekly: 'https://api.steampowered.com/IStoreTopSellersService/GetWeeklyTopSellers/v1/', // 每週熱銷前一百名（可以查過去的）
  topPlayed: 'https://api.steampowered.com/ISteamChartsService/GetGamesByConcurrentPlayers/v1/', // 在線人數前一百名
  news: 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/', // 一款遊戲的公告
  tags: 'https://store.steampowered.com/tagdata/populartags/tchinese', // 標籤的官方中文名稱
  rates: [
    'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/twd.json',
    'https://latest.currency-api.pages.dev/v1/currencies/twd.json',
    'https://open.er-api.com/v6/latest/TWD',
  ],
};

// 每個網站同時連幾條線、每次間隔多久（毫秒）
export const HOST_LIMITS = {
  'api.steampowered.com': { concurrency: 4, gapMs: 150 },
  'store.steampowered.com': { concurrency: 1, gapMs: 1500 },
};

// 各種上限（都可以用環境變數覆蓋，名稱同 key）
export const LIMITS = {
  PAGE_SIZE: 1000, // 一頁幾款
  PAGE_STEP: 990, // 每頁往後移幾款。刻意重疊 10 款：翻頁途中有遊戲上下架時才不會漏掉
  FETCH_MINUTES: 80, // 每次更新最多花幾分鐘抓資料，沒輪到的地區沿用上次的
  FULL_DAYS: 3, // 臺灣區每隔幾天把所有遊戲（含沒特價的）連同詳細資料整批更新一次
  FULL_PER_RUN: 2, // 其他地區每次更新輪流選幾個，把沒特價的定價也更新一遍（第一次執行會全部抓齊）。一天更新三次，四五天輪完
  RANK_TOP: 600, // 關注排行每天記到第幾名
  RANK_SEED_WEEKS: 9, // 第一次執行時，用官方每週熱銷補過去幾週的名次
  RANK_PAGES: 10, // 熱銷排行抓幾頁（一頁 1000 款）
  ITEM_LOOKUPS: 4000, // 每次最多逐一查幾款（新遊戲的詳細資料、確認特價是否真的結束）
  HISTORY_MIN_DAYS: 14, // 追蹤滿幾天後才顯示「史低」標籤
  HOT_REVIEWS: 100, // 評論數達到多少算「熱門」（清單預設只列熱門的）
  HOT_RANK: 1000, // 熱銷排行前幾名也算熱門（剛上市、評論還不多的新遊戲）
  FIRST_CHUNK: 1500, // 清單的第一個檔放幾款（最先載入，愈小愈快看到畫面）
  FREE_POOL: 350, // 免費遊戲的候選：熱銷排行與評論數各取前幾名，再逐一查在線人數
  FREE_KEEP: 300, // 「免費」分頁最多列幾款
  FREE_GOOD: 70, // 好評率幾 % 以上才算推薦
  NEWS_REVIEWS: 10, // 評論數達到多少的免費遊戲，才讀公告看是不是快改成付費
  NEWS_LOOKUPS: 6000, // 每次更新最多讀幾款的公告（約 15 分鐘；一天三次，一天左右讀完一輪）
  BULK_MIN: 15000, // 特價款數超過多少才算「大特賣進行中」
  MAKER_SHARDS: 128, // 廠商對照（哪家廠商有哪些遊戲）分成幾個檔
  SHARDS: 1024, // 遊戲頁面的資料分成幾個檔，點進遊戲時才讀其中一個
  MAX_SHOTS: 10, // 每款最多留幾張截圖
  MAX_VIDEOS: 3, // 每款最多留幾部預告片
  MAX_TAGS: 12, // 每款最多留幾個標籤
};

export function limit(name, env = process.env) {
  const v = env[name];
  return v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : LIMITS[name];
}

// 誠實表明身分的 User-Agent：被擋下時不偽裝成瀏覽器硬闖。
export const USER_AGENT =
  process.env.STEAM_UA ||
  `Mozilla/5.0 (compatible; steam-sale-viewer/1.0; personal price viewer${
    process.env.GITHUB_REPOSITORY ? '; +https://github.com/' + process.env.GITHUB_REPOSITORY : ''
  })`;
