// 推播通知的加密與簽章。範例數值出自 RFC 8291 第 5 節。
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { loadKeys, encrypt, authorize, open, okHost, send } from '../lib/push.mjs';

const un = (s) => Buffer.from(s, 'base64url');
const KEYS = loadKeys('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw.q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94');
const PHONE = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };

test('鑰匙：由私鑰算出公鑰；格式不對就說清楚', () => {
  assert.equal(KEYS.signPub, 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  assert.equal(KEYS.boxPub, PHONE.p256dh);
  for (const bad of ['', undefined, 'abc', 'a.b', 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw']) assert.throws(() => loadKeys(bad), /NOTIFY_KEY/);
});

test('通知內容照 RFC 8291 加密：跟標準的範例一模一樣', () => {
  const body = encrypt(PHONE, 'When I grow up, I want to be a watermelon', { salt: un('DGv6ra1nlYgDCS1FRnbzlw'), secret: un('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
  // 開頭：salt、每筆長度 4096、公鑰長度 65、公鑰
  assert.equal(body.subarray(0, 86).toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  // 用標準給的金鑰與 nonce 解開
  const d = crypto.createDecipheriv('aes-128-gcm', un('oIhVW04MRdy2XN9CiKLxTg'), un('4h_95klXJ5E_qnoN'));
  d.setAuthTag(body.subarray(-16));
  const text = Buffer.concat([d.update(body.subarray(86, -16)), d.final()]);
  assert.equal(text.subarray(0, -1).toString(), 'When I grow up, I want to be a watermelon');
  assert.equal(text.at(-1), 2);
  assert.notDeepEqual(encrypt(PHONE, 'x'), encrypt(PHONE, 'x'), '平常每次都用新的亂數');
});

test('寄件人簽章（VAPID）：對象、期限、聯絡網址都有，而且驗得過', () => {
  const now = 1798200000;
  const head = authorize(KEYS, 'https://web.push.apple.com/QOabc', { contact: 'https://jadequarry.github.io/steam-sale/', now });
  const [, jwt, k] = head.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, KEYS.signPub);
  const [h, c, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(un(h)), { typ: 'JWT', alg: 'ES256' });
  const claims = JSON.parse(un(c));
  assert.deepEqual([claims.aud, claims.sub], ['https://web.push.apple.com', 'https://jadequarry.github.io/steam-sale/']);
  assert.ok(claims.exp > now && claims.exp <= now + 86400);
  const pub = un(KEYS.signPub);
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + c), { key, dsaEncoding: 'ieee-p1363' }, un(s)));
});

test('只送到真正的推播服務，別的網址一律不理', () => {
  for (const u of ['https://web.push.apple.com/abc', 'https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-sg2p.notify.windows.com/w/?token=x']) assert.ok(okHost(u), u);
  for (const u of ['http://web.push.apple.com/abc', 'https://push.apple.com.evil.tw/x', 'https://evilpush.apple.com.tw/', 'https://example.com/', 'https://web.push.apple.com:8443/x', 'https://u:p@web.push.apple.com/', 'abc', '', null]) assert.ok(!okHost(u), String(u));
});

test('送出：標頭齊全，回報「送到了、已失效、下次再試」', async () => {
  const got = [];
  const reply = (status) => async (url, o) => (got.push({ url, ...o }), new Response(status === 201 ? null : '{"reason":"x"}', { status }));
  const sub = { endpoint: 'https://web.push.apple.com/QO1', ...PHONE };
  assert.equal(await send(KEYS, sub, { a: 1 }, { fetch: reply(201), contact: 'https://a.b/' }), 'ok');
  const h = got[0].headers;
  assert.deepEqual([got[0].method, h['content-encoding'], h.ttl, h.urgency], ['POST', 'aes128gcm', '43200', 'high']);
  assert.match(h.authorization, /^vapid t=/);
  for (const s of [404, 410]) assert.equal(await send(KEYS, sub, {}, { fetch: reply(s), contact: 'https://a.b/' }), 'gone');
  for (const s of [400, 403, 413, 429, 500, 503]) assert.equal(await send(KEYS, sub, {}, { fetch: reply(s), contact: 'https://a.b/' }), 'retry');
  assert.equal(await send(KEYS, sub, {}, { fetch: async () => { throw new Error('斷線'); }, contact: 'https://a.b/' }), 'retry');
  assert.equal(await send(KEYS, { ...sub, p256dh: '壞的' }, {}, { fetch: reply(201), contact: 'https://a.b/' }), 'gone', '登記的資料壞掉，再試也沒用');
});

test('寄件人的簽章：同一家推播服務共用一張，不會每寄一則就換新的', async () => {
  const k = loadKeys(['yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'].join('.'));
  const e = crypto.createECDH('prime256v1');
  const sub = (endpoint) => ({ endpoint, p256dh: e.generateKeys('base64url'), auth: crypto.randomBytes(16).toString('base64url') });
  const used = [];
  const f = async (url, o) => (used.push([new URL(url).host, o.headers.authorization]), new Response(null, { status: 201 }));
  for (const url of ['https://web.push.apple.com/a', 'https://web.push.apple.com/b', 'https://fcm.googleapis.com/fcm/send/c', 'https://web.push.apple.com/a']) assert.equal(await send(k, sub(url), {}, { fetch: f, contact: 'https://example.com/' }), 'ok');
  assert.equal(new Set(used.filter(([h]) => h === 'web.push.apple.com').map(([, a]) => a)).size, 1);
  assert.equal(new Set(used.map(([, a]) => a)).size, 2);
});
