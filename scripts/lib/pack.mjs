// 把 Steam 給的長網址縮短成幾個字存檔，網頁再用同樣的規則還原（還原的程式在 site/app.js 的「圖片網址」一段）。
// 十幾萬款遊戲，每款省幾十個字，手機要下載的量就差很多。

const b64 = (hex) => Buffer.from(hex, 'hex').toString('base64url');
export const unb64 = (s) => Buffer.from(s, 'base64url').toString('hex');
const HASH = /^[0-9a-f]{40}$/;

// 封面：「雜湊/capsule_231x87_tchinese.jpg」→「27 個字的雜湊~t」。檔名沒有雜湊時雜湊部分留空。
//   ~t ＝ _tchinese　~a3 ＝ _alt_assets_3　~a3t ＝ _alt_assets_3_tchinese　!… ＝ 不合規則的，原樣存
export function packAsset(path, stem) {
  const p = String(path || '').split('?')[0];
  if (!p) return '';
  const m = p.match(/^(?:([0-9a-f]{40})\/)?(.+)\.jpg$/);
  if (m && m[2].startsWith(stem)) {
    const s = m[2].slice(stem.length).match(/^(?:_alt_assets_(\d+))?(_tchinese)?$/);
    if (s) return (m[1] ? b64(m[1]) : '') + (s[1] || s[2] ? '~' + (s[1] ? 'a' + s[1] : '') + (s[2] ? 't' : '') : '');
  }
  return '!' + p;
}
export function unpackAsset(s, stem) {
  if (s[0] === '!') return s.slice(1);
  const [hash, mark = ''] = s.split('~');
  const m = mark.match(/^(?:a(\d+))?(t)?$/) || [];
  return (hash ? unb64(hash) + '/' : '') + stem + (m[1] ? '_alt_assets_' + m[1] : '') + (m[2] ? '_tchinese' : '') + '.jpg';
}

// 截圖：「steam/apps/編號/雜湊/ss_雜湊.jpg」→「+雜湊」；「steam/apps/編號/ss_雜湊.jpg」→「雜湊」；其他原樣存檔名
export function packShot(filename, appid) {
  const p = String(filename || '').split('?')[0];
  const m = p.match(/^steam\/apps\/(\d+)\/(?:([0-9a-f]{40})\/)?(.+)\.jpg$/);
  if (!m || Number(m[1]) !== appid) return '';
  const ss = m[3].startsWith('ss_') && HASH.test(m[3].slice(3)) ? m[3].slice(3) : '';
  if (ss && m[2] === ss) return '+' + b64(ss);
  if (ss && !m[2]) return b64(ss);
  return '!' + (m[2] ? m[2] + '/' : '') + m[3];
}
export function unpackShot(s, appid) {
  if (s[0] === '!') return `steam/apps/${appid}/${s.slice(1)}`;
  const h = unb64(s[0] === '+' ? s.slice(1) : s);
  return `steam/apps/${appid}/${s[0] === '+' ? h + '/' : ''}ss_${h}`;
}

// 預告片：[影片路徑, 封面路徑]。
//   影片「編號/底號/雜湊/時間/hls_264_master.m3u8」→「底號.雜湊.時間」
//   封面「影片編號/雜湊/movie_600x337.jpg」→「影片編號.雜湊」；「影片編號/movie.293x165.jpg」→「影片編號」
export function packTrailer(t, appid) {
  const hls = (t.adaptive_trailers || []).find((a) => a.encoding === 'hls_h264');
  const m = hls && String(hls.cdn_path).match(/^(\d+)\/(\d+)\/([0-9a-f]{40})\/(\d+)\/hls_264_master\.m3u8$/);
  if (!m || Number(m[1]) !== appid) return null;
  const p = String(t.screenshot_medium || '').match(/^(\d+)\/(?:([0-9a-f]{40})\/movie_600x337|movie\.293x165)\.jpg$/);
  return [`${m[2]}.${b64(m[3])}.${m[4]}`, p ? p[1] + (p[2] ? '.' + b64(p[2]) : '') : ''];
}
export function unpackTrailer([v, p], appid) {
  const [base, h, ts] = v.split('.');
  const dir = `${appid}/${base}/${unb64(h)}/${ts}/`;
  const [pid, ph] = p.split('.');
  return { hls: dir + 'hls_264_master.m3u8', clip: dir + 'microtrailer.mp4', poster: !p ? '' : ph ? `${pid}/${unb64(ph)}/movie_600x337.jpg` : `${pid}/movie.293x165.jpg` };
}

// 遊戲編號 → 放在哪個檔（網頁用同一條公式）
export const shardOf = (id, n) => Math.floor(id / 10) % n;
