// 發手機通知要用的加密與簽章，不靠任何套件。
//   寄出：內容照 RFC 8291 加密，只有收件的那支手機解得開；寄件人照 RFC 8292（VAPID）簽名。
//   登記：手機上傳的資料（通知位址、收藏清單）在手機上就先加密了，用 open() 解開。加密的那一半在 site/push.js。
// 鑰匙放在 GitHub 的 Secrets（NOTIFY_KEY），格式是「簽名用的私鑰.解開登記資料用的私鑰」。
// 這個專案的執行紀錄是公開的，所以任何地方都不要印出鑰匙、通知位址或收藏內容。
import crypto from 'node:crypto';

const un = (s) => Buffer.from(String(s || ''), 'base64url');
const b64 = (x) => Buffer.from(x).toString('base64url');
const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));

export function loadKeys(text) {
  const parts = String(text || '').trim().split('.');
  if (parts.length !== 2 || parts.some((x) => un(x).length !== 32)) throw new Error('NOTIFY_KEY 沒有設定，或格式不對');
  const [sign, box] = parts.map((d) => {
    const e = crypto.createECDH('prime256v1');
    e.setPrivateKey(un(d));
    return { d, e, pub: e.getPublicKey() };
  });
  const jwk = { kty: 'EC', crv: 'P-256', d: sign.d, x: b64(sign.pub.subarray(1, 33)), y: b64(sign.pub.subarray(33)) };
  return { signPub: b64(sign.pub), boxPub: b64(box.pub), sign: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), box: box.e, mark: hkdf(un(box.d), '', 'ssshop-notify-mark', 32) };
}

// 把手機登記的那一筆解開。id＝資料庫裡的文件編號，加密時就綁在一起，別人複製去用會解不開
export function open(keys, id, text) {
  const raw = un(text);
  const pub = raw.subarray(0, 65);
  const d = crypto.createDecipheriv('aes-256-gcm', hkdf(keys.box.computeSecret(pub), pub, 'ssshop-push-v1', 32), raw.subarray(65, 77));
  d.setAAD(Buffer.from(id));
  d.setAuthTag(raw.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(77, -16)), d.final()]).toString('utf8'));
}

// 存進公開紀錄的「已經通知過」記號：只看得出有幾筆，看不出是誰、哪一款遊戲
export const markOf = (keys, ...parts) => crypto.createHmac('sha256', keys.mark).update(parts.join('\n')).digest('base64url').slice(0, 16);

// 登記的位址可以是任何人填的，所以只送到各家瀏覽器真正的推播服務
const HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];
export function okHost(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && HOSTS.some((x) => x.test(u.hostname));
  } catch {
    return false;
  }
}

export function encrypt({ p256dh, auth }, text, { salt = crypto.randomBytes(16), secret } = {}) {
  const phone = un(p256dh);
  const me = crypto.createECDH('prime256v1');
  if (secret) me.setPrivateKey(secret);
  else me.generateKeys();
  const pub = me.getPublicKey();
  const ikm = hkdf(me.computeSecret(phone), un(auth), Buffer.concat([Buffer.from('WebPush: info\0'), phone, pub]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const size = Buffer.alloc(5);
  size.writeUInt32BE(4096);
  size[4] = pub.length;
  return Buffer.concat([salt, size, pub, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

export function authorize(keys, endpoint, { contact, now = Math.floor(Date.now() / 1000) }) {
  const part = (x) => b64(JSON.stringify(x));
  const text = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: new URL(endpoint).origin, exp: now + 12 * 3600, sub: contact });
  return `vapid t=${text}.${b64(crypto.sign('sha256', Buffer.from(text), { key: keys.sign, dsaEncoding: 'ieee-p1363' }))}, k=${keys.signPub}`;
}

// 蘋果規定簽章不要一直換新，所以同一次執行裡，同一家推播服務共用一張
const signed = new WeakMap();
function pass(keys, endpoint, contact) {
  if (!signed.has(keys)) signed.set(keys, new Map());
  const mine = signed.get(keys);
  const { origin } = new URL(endpoint);
  if (!mine.has(origin)) mine.set(origin, authorize(keys, endpoint, { contact }));
  return mine.get(origin);
}

// 送一則通知。回傳 ok＝送到推播服務了；gone＝這個登記已經失效，不用再送；retry＝這次沒成功，下次再試
// note 會收到沒成功的原因，只有服務的名稱和代碼，沒有位址
export async function send(keys, sub, message, { fetch: f = fetch, contact, ttl = 43200, note = () => {} }) {
  let body;
  try {
    body = encrypt(sub, JSON.stringify(message));
  } catch {
    return 'gone';
  }
  try {
    const r = await f(sub.endpoint, {
      method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(20000),
      headers: { authorization: pass(keys, sub.endpoint, contact), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(ttl), urgency: 'high' },
    });
    if (r.status >= 200 && r.status < 300) return 'ok';
    const why = await r.json().then((j) => String(j.reason || '').replace(/\W/g, '').slice(0, 40), () => '');
    note(`${new URL(sub.endpoint).hostname} 回覆 HTTP ${r.status} ${why}`.trim());
    return r.status === 404 || r.status === 410 ? 'gone' : 'retry';
  } catch {
    note(`${new URL(sub.endpoint).hostname} 連不上`);
    return 'retry';
  }
}
