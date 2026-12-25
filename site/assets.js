// 對照表與還原規則：圖片網址、好評等級、語言與功能的中文名稱。
// 縮短網址的那一半在 scripts/lib/pack.mjs，兩邊的規則要一致（自動測試會檢查）。
(() => {
  'use strict';
  const hex = (s) => {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    let o = '';
    for (let i = 0; i < bin.length; i++) o += bin.charCodeAt(i).toString(16).padStart(2, '0');
    return o;
  };
  // Steam 的圖片放在好幾台主機上，內容相同；第一台連不上就換第二台
  const HOSTS = ['https://shared.akamai.steamstatic.com/store_item_assets/', 'https://shared.fastly.steamstatic.com/store_item_assets/'];
  const VIDEO = 'https://video.akamai.steamstatic.com/store_trailers/';

  function asset(s, stem) {
    if (s[0] === '!') return s.slice(1);
    const [hash, mark = ''] = s.split('~');
    const m = mark.match(/^(?:a(\d+))?(t)?$/) || [];
    return (hash ? hex(hash) + '/' : '') + stem + (m[1] ? '_alt_assets_' + m[1] : '') + (m[2] ? '_tchinese' : '') + '.jpg';
  }
  const assetUrls = (id, s, stem) => HOSTS.map((h) => `${h}steam/apps/${id}/${asset(s || '', stem)}`);
  function shot(id, s) {
    if (s[0] === '!') return `steam/apps/${id}/${s.slice(1)}`;
    const h = hex(s[0] === '+' ? s.slice(1) : s);
    return `steam/apps/${id}/${s[0] === '+' ? h + '/' : ''}ss_${h}`;
  }
  // big＝放大檢視用的尺寸
  const shotUrls = (id, s, big) => HOSTS.map((h) => `${h}${shot(id, s)}.${big ? '1920x1080' : '600x338'}.jpg`);
  function trailer(id, [v, p]) {
    const [base, h, ts] = v.split('.');
    const dir = `${id}/${base}/${hex(h)}/${ts}/`;
    const [pid, ph] = String(p || '').split('.');
    return { hls: VIDEO + dir + 'hls_264_master.m3u8', clip: VIDEO + dir + 'microtrailer.mp4', poster: !p ? '' : `${HOSTS[0]}steam/apps/${ph ? `${pid}/${hex(ph)}/movie_600x337.jpg` : `${pid}/movie.293x165.jpg`}` };
  }
  const shardOf = (id, n) => Math.floor(id / 10) % n;

  // 遊戲的各種標示都記在一個數字裡，每一位代表一項（要跟 scripts/lib/steam.mjs 的 F 一致）
  const F = { TC: 1, SC: 2, VOICE: 4, DECK: 8, PARTY: 32, ADULT: 64, LOCAL: 128, ONLINE: 256, SINGLE: 512, PAD: 1024, MAC: 2048, LINUX: 4096, EARLY: 8192, VR: 16384, NOTW: 32768, FREE: 65536, IAP: 131072 };
  const deckOf = (f) => (f >> 3) & 3;

  // Steam 的好評等級：看好評率與評論數（少於 10 則不評等）
  function rating(q, n) {
    if (n < 10) return { text: n ? '評論不足 10 則' : '還沒有評論', kind: 'none' };
    if (q >= 95 && n >= 500) return { text: '壓倒性好評', kind: 'good' };
    if (q >= 80 && n >= 50) return { text: '極度好評', kind: 'good' };
    if (q >= 80) return { text: '好評', kind: 'good' };
    if (q >= 70) return { text: '大多好評', kind: 'good' };
    if (q >= 40) return { text: '褒貶不一', kind: 'mixed' };
    if (q >= 20) return { text: '大多負評', kind: 'bad' };
    if (n >= 500) return { text: '壓倒性負評', kind: 'bad' };
    if (n >= 50) return { text: '極度負評', kind: 'bad' };
    return { text: '負評', kind: 'bad' };
  }

  // 語言代碼＝陣列的第幾個
  const LANGS = ['英文', '德文', '法文', '義大利文', '韓文', '西班牙文（西班牙）', '簡體中文', '繁體中文', '俄文', '泰文', '日文', '葡萄牙文（葡萄牙）', '波蘭文', '丹麥文', '荷蘭文', '芬蘭文', '挪威文', '瑞典文', '匈牙利文', '捷克文', '羅馬尼亞文', '土耳其文', '葡萄牙文（巴西）', '保加利亞文', '希臘文', '阿拉伯文', '烏克蘭文', '西班牙文（拉丁美洲）', '越南文', '簡體中文（中國版）', '印尼文', '馬來文'];
  const hasBit = (mask, i) => Math.floor((mask || 0) / 2 ** i) % 2 === 1;

  // 分類的官方中文名稱（Steam 商店的「功能」）
  const CATS = {
    2: '單人', 1: '多人', 20: '大型多人線上', 49: '玩家對戰', 36: '線上玩家對戰', 47: '區域網路玩家對戰', 37: '同螢幕玩家對戰', 9: '合作', 38: '線上合作', 48: '區域網路合作', 39: '同螢幕合作', 24: '共享／分割螢幕', 27: '跨平台連線',
    22: 'Steam 成就', 23: 'Steam 雲端存檔', 62: '親友同享', 30: 'Steam 工作坊', 29: 'Steam 交換卡片', 44: '遠端同樂', 41: '可在手機上遠端暢玩', 42: '可在平板上遠端暢玩', 43: '可在電視上遠端暢玩', 61: 'HDR', 17: '包含關卡編輯器', 8: 'Valve 防作弊系統', 35: '有遊戲內購買', 53: '支援 VR', 54: '僅限 VR', 31: '支援 VR',
    28: '完整支援手把', 18: '部分支援手把', 60: '建議使用手把', 57: 'DualSense 手把', 55: 'DUALSHOCK 手把',
  };
  const PLAY_CATS = [2, 1, 20, 49, 36, 47, 37, 9, 38, 48, 39, 24, 27];
  const FEAT_CATS = [22, 23, 62, 30, 29, 44, 41, 42, 43, 61, 53, 54, 17, 8, 35];
  const PAD_CATS = [28, 18, 60, 57, 55];
  // 內容提醒（Steam 的內容描述）
  const WARN = { 1: '部分裸露或性相關內容', 2: '頻繁的暴力或血腥場面', 3: '成人限定的性內容', 4: '頻繁的裸露或性相關內容', 5: '一般成人內容' };
  const CSRR = { G: '普遍級（0+）', P: '保護級（6+）', P6: '保護級（6+）', C12: '輔導級（12+）', PG12: '輔導級（12+）', C15: '輔導級（15+）', PG15: '輔導級（15+）', R: '限制級（18+）' };

  globalThis.SSSteam = { HOSTS, asset, assetUrls, shot, shotUrls, trailer, shardOf, F, deckOf, rating, LANGS, hasBit, CATS, PLAY_CATS, FEAT_CATS, PAD_CATS, WARN, CSRR };
})();
