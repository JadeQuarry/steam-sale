// 玩家標籤：大家在「評論」分頁留下的標籤，存在 Firebase 的 Firestore 資料庫裡。
// 直接呼叫 Firebase 的網路介面，不用另外載入它的程式庫。
// 跟任天堂版 SSShop 共用同一個資料庫，安全規則只有一份，放在 SSShop 專案的 firebase/firestore.rules。
//
// 資料長這樣：tags/{遊戲代碼}_{玩家代碼} = { g: 遊戲代碼, t: [標籤, …最多 5 個], at: 時間 }
// 一位玩家在一款遊戲只有一筆，所以同一個人重複按也只算一次。
// 另外有兩筆管理者的設定，所有人都讀得到，只有管理者能改（任天堂版存在 config/site、config/games，兩邊互不影響）：
//   config/pcsite  = { off: 關掉的標籤, notice: 公告, block: 擋字清單, cats: 分類標籤, start: 「全部特價」的預設地區和排序 }
//   config/pcgames = { g: { 遊戲代碼: { n: 名稱, a: 成人向 1／不是 0, h: 隱藏, r: 推薦短評, c: 分類標籤 } } }
//                    g 裡面的 mk_{廠商代號} 是廠商黑名單，只記代號、不記名稱
// 管理員名單兩個網站共用：admins/{裝置代碼} = { note: 名稱, by: 由哪一台加的, at: 時間 }
(() => {
  'use strict';
  const MAX_CHARS = 12; // 一個標籤最多幾個字
  const MAX_MINE = 5; // 一位玩家在一款遊戲最多留幾個

  // 整理玩家打的字：去掉開頭的 #、看不見的字元與多餘的空白；不能用的回傳空字串
  function clean(text) {
    const s = String(text || '').normalize('NFKC')
      .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
      .replace(/[<>]/g, '').replace(/^[\s#＃]+/, '').replace(/\s+/g, ' ').trim();
    return [...s].length > MAX_CHARS ? '' : s;
  }
  // 大小寫不同視為同一個標籤
  const same = (t) => clean(t).toLowerCase();

  // 把資料庫裡的每一筆（一位玩家一筆）整理成：標籤、幾個人留、我有沒有留
  function tally(docs, uid) {
    const map = new Map();
    for (const d of [...docs].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
      for (const raw of d.t) {
        const t = clean(raw);
        if (!t) continue;
        const k = same(t);
        if (!map.has(k)) map.set(k, { t, who: new Set() });
        map.get(k).who.add(d.uid);
      }
    }
    return [...map.values()].map((x) => ({ t: x.t, n: x.who.size, mine: !!uid && x.who.has(uid) })).sort((a, b) => b.n - a.n);
  }

  // 一般資料 ↔ Firestore 的寫法
  const enc = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) }
    : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v || {}).map(([k, x]) => [k, enc(x)])) } });
  const dec = (v) => ('stringValue' in v ? v.stringValue : 'booleanValue' in v ? v.booleanValue : 'integerValue' in v ? Number(v.integerValue) : 'timestampValue' in v ? v.timestampValue
    : 'arrayValue' in v ? (v.arrayValue.values || []).map(dec) : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)])) : null);

  class TagError extends Error {
    constructor(kind, detail) {
      super(detail || kind);
      this.kind = kind; // full＝已經 5 個；bad＝字數或內容不行；quota＝今天的免費用量用完；denied＝被規則擋下；setup＝Firebase 還沒開好；net＝連不上
    }
  }

  function firebase({ apiKey, projectId, store, docs: [SITE, GAMES] = ['pcsite', 'pcgames'], fetch: f = (...a) => fetch(...a), auth = 'https://identitytoolkit.googleapis.com', token = 'https://securetoken.googleapis.com', db = 'https://firestore.googleapis.com' }) {
    const root = `projects/${projectId}/databases/(default)/documents`;
    const cache = new Map(); // 這次開啟期間看過的遊戲
    let user = store.get('tagUser', null); // { uid, refresh, id, exp }
    let signing = null;
    let admin = store.get('tagAdmin', false); // 只影響畫面上有沒有刪除鈕，真正的權限由資料庫規則判斷

    async function call(url, body, headers, method = 'POST') {
      let r;
      try {
        r = await f(url, { method, headers: { ...(typeof body === 'string' ? { 'content-type': 'application/x-www-form-urlencoded' } : body ? { 'content-type': 'application/json' } : {}), ...headers }, body: typeof body === 'string' ? body : body ? JSON.stringify(body) : undefined, referrerPolicy: 'origin' });
      } catch {
        throw new TagError('net');
      }
      let j = null;
      try {
        j = await r.json();
      } catch {
        /* 沒有內容 */
      }
      if (r.ok) return j;
      const e = (j && (Array.isArray(j) ? j[0] && j[0].error : j.error)) || {};
      const err = new TagError(r.status === 429 ? 'quota' : r.status === 401 || r.status === 403 ? 'denied' : r.status === 404 ? 'missing' : r.status >= 500 ? 'net' : 'setup', e.message || String(r.status));
      err.status = r.status;
      throw err;
    }

    const keep = (uid, refresh, id, sec) => {
      user = { uid, refresh, id, exp: Date.now() + Number(sec) * 1000 };
      store.set('tagUser', user);
      return user;
    };
    // 第一次留標籤時，自動建立一個不用填任何資料的匿名身分，存在這台裝置裡
    function signIn() {
      if (user && user.id && user.exp - Date.now() > 60000) return Promise.resolve(user);
      if (!signing) {
        signing = (async () => {
          if (user && user.refresh) {
            try {
              const j = await call(`${token}/v1/token?key=${apiKey}`, `grant_type=refresh_token&refresh_token=${encodeURIComponent(user.refresh)}`);
              return keep(j.user_id, j.refresh_token, j.id_token, j.expires_in);
            } catch (e) {
              if (e.kind === 'net' || e.kind === 'quota') throw e;
              admin = false; // 舊身分失效了（例如被刪除），換一個新的
            }
          }
          const j = await call(`${auth}/v1/accounts:signUp?key=${apiKey}`, { returnSecureToken: true });
          return keep(j.localId, j.refreshToken, j.idToken, j.expiresIn);
        })().finally(() => { signing = null; });
      }
      return signing;
    }
    const bearer = async () => ({ authorization: 'Bearer ' + (await signIn()).id });

    const parse = (rows) => (Array.isArray(rows) ? rows : []).filter((x) => x.document).map(({ document: d }) => {
      const id = d.name.split('/').pop();
      const v = d.fields || {};
      return { id, g: (v.g && v.g.stringValue) || '', uid: id.slice(id.indexOf('_') + 1), t: ((v.t && v.t.arrayValue && v.t.arrayValue.values) || []).map((x) => x.stringValue || ''), at: (v.at && v.at.timestampValue) || '' };
    });
    const query = async (q) => parse(await call(`${db}/v1/${root}:runQuery?key=${apiKey}`, { structuredQuery: { from: [{ collectionId: 'tags' }], ...q } }));
    const put = (g, uid, t) => ({
      update: { name: `${root}/tags/${g}_${uid}`, fields: { g: { stringValue: g }, t: { arrayValue: { values: t.map((x) => ({ stringValue: x })) } } } },
      updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
    });
    const del = (id) => ({ delete: `${root}/tags/${id}` });
    const commit = async (writes) => call(`${db}/v1/${root}:commit?key=${apiKey}`, { writes }, await bearer());

    // codes：這款遊戲在各地區的代碼（配對日後有變動時，舊代碼底下的標籤還是找得到）；第一個是目前的主代碼
    async function load(codes) {
      if (!cache.has(codes[0])) {
        cache.set(codes[0], await query({ where: { fieldFilter: { field: { fieldPath: 'g' }, op: 'IN', value: { arrayValue: { values: codes.map((c) => ({ stringValue: c })) } } } }, limit: 300 }));
      }
      return cache.get(codes[0]);
    }
    // 把「我的標籤」整筆換成新的；散在舊代碼底下的順便併到主代碼
    async function setMine(codes, change) {
      const docs = await load(codes);
      const me = await signIn();
      const mine = docs.filter((d) => d.uid === me.uid);
      const now = [];
      for (const t of mine.flatMap((d) => d.t)) if (!now.some((x) => same(x) === same(t))) now.push(t);
      const next = change(now);
      if (next === now && mine.every((d) => d.g === codes[0])) return tally(docs, me.uid);
      const writes = mine.filter((d) => d.g !== codes[0] || !next.length).map((d) => del(d.id));
      if (next.length) writes.push(put(codes[0], me.uid, next));
      if (writes.length) await commit(writes);
      const rest = docs.filter((d) => d.uid !== me.uid);
      if (next.length) rest.push({ id: `${codes[0]}_${me.uid}`, g: codes[0], uid: me.uid, t: next, at: new Date().toISOString() });
      cache.set(codes[0], rest);
      return tally(rest, me.uid);
    }

    return {
      list: async (codes) => tally(await load(codes), user && user.uid),
      add(codes, text) {
        const t = clean(text);
        if (!t) return Promise.reject(new TagError('bad'));
        return setMine(codes, (now) => {
          if (now.some((x) => same(x) === same(t))) return now;
          if (now.length >= MAX_MINE) throw new TagError('full');
          return [...now, t];
        });
      },
      remove: (codes, text) => setMine(codes, (now) => now.filter((x) => same(x) !== same(text))),
      // ── 以下只有管理者用得到（資料庫的 admins 裡有這台裝置的代碼才算） ──
      isAdmin: () => admin,
      async checkAdmin() {
        const me = await signIn();
        try {
          await call(`${db}/v1/${root}/admins/${me.uid}?key=${apiKey}`, null, await bearer(), 'GET');
          admin = true;
        } catch (e) {
          if (e.kind === 'net' || e.kind === 'quota') throw e;
          admin = false;
        }
        store.set('tagAdmin', admin);
        return { uid: me.uid, admin };
      },
      // 最近留下的標籤，只要代碼開頭是 prefix 的。兩個網站的標籤放在一起，所以除了照時間讀最新的 60 筆，也把這個網站的整批讀回來再挑
      async recent(prefix) {
        const g = (op, stringValue) => ({ fieldFilter: { field: { fieldPath: 'g' }, op, value: { stringValue } } });
        const sets = await Promise.all([
          query({ orderBy: [{ field: { fieldPath: 'at' }, direction: 'DESCENDING' }], limit: 60 }),
          query({ where: { compositeFilter: { op: 'AND', filters: [g('GREATER_THAN_OR_EQUAL', prefix), g('LESS_THAN', prefix + '~')] } }, limit: 300 }),
        ]);
        const all = new Map(sets.flat().filter((d) => d.g.startsWith(prefix)).map((d) => [d.id, d]));
        return [...all.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 60);
      },
      // 把某個標籤從這款遊戲整個拿掉（所有人留的都刪）
      async purge(codes, text) {
        const docs = await load(codes);
        const hit = docs.filter((d) => d.t.some((x) => same(x) === same(text)));
        const left = (d) => d.t.filter((x) => same(x) !== same(text));
        for (let i = 0; i < hit.length; i += 100) await commit(hit.slice(i, i + 100).map((d) => (left(d).length ? put(d.g, d.uid, left(d)) : del(d.id))));
        const next = docs.map((d) => (hit.includes(d) ? { ...d, t: left(d) } : d)).filter((d) => d.t.length);
        cache.set(codes[0], next);
        return tally(next, user && user.uid);
      },
      forget: () => cache.clear(),
      // ── 收藏特價通知的登記：push/{pc_ 或 sw_}{裝置代碼} = { d: 加密過的內容, at: 時間 }，加密在 push.js 就做好了 ──
      whoami: async () => (await signIn()).uid,
      putPush: (id, d) => commit([{ update: { name: `${root}/push/${id}`, fields: { d: { stringValue: d } } }, updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }] }]),
      dropPush: (id) => commit([{ delete: `${root}/push/${id}` }]),
      // ── 全站設定與單款遊戲的標記：所有人讀得到，只有管理者改得動 ──
      async getSite() {
        const rows = await call(`${db}/v1/${root}:batchGet?key=${apiKey}`, { documents: [`${root}/config/${SITE}`, `${root}/config/${GAMES}`] });
        const out = {};
        for (const { found } of rows || []) if (found) out[found.name.split('/').pop()] = dec({ mapValue: { fields: found.fields } });
        return { site: out[SITE] || {}, games: (out[GAMES] && out[GAMES].g) || {} }; // 還沒設定過就是空的
      },
      // 只改有給的那幾項，其他設定不動
      setSite: (patch) => commit([{
        update: { name: `${root}/config/${SITE}`, fields: enc(patch).mapValue.fields },
        updateMask: { fieldPaths: Object.keys(patch) },
        updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
      }]),
      // changes：{ 遊戲代碼: 標記內容，或 null（拿掉） }，沒提到的遊戲不動
      setGames: (changes) => commit([{
        update: { name: `${root}/config/${GAMES}`, fields: { g: enc(Object.fromEntries(Object.entries(changes).filter(([, v]) => v))) } },
        updateMask: { fieldPaths: Object.keys(changes).map((k) => 'g.' + k) },
        updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
      }]),
      // ── 管理員名單：已經是管理員的裝置才讀得到、改得動 ──
      async admins() {
        const j = await call(`${db}/v1/${root}/admins?pageSize=100&key=${apiKey}`, null, await bearer(), 'GET');
        return ((j && j.documents) || []).map((d) => {
          const id = d.name.split('/').pop();
          const v = dec({ mapValue: { fields: d.fields || {} } });
          return { uid: id, note: typeof v.note === 'string' ? v.note : '', at: d.createTime || '', me: !!user && id === user.uid };
        });
      },
      addAdmin: async (uid, note) => commit([{
        update: { name: `${root}/admins/${uid}`, fields: enc({ note, by: (await signIn()).uid }).mapValue.fields },
        updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: false },
      }]),
      removeAdmin: (uid) => commit([{ delete: `${root}/admins/${uid}` }]),
    };
  }

  // 預覽用：不連資料庫，標籤只存在目前這個畫面
  function demo() {
    const games = new Map();
    const get = (c) => {
      if (!games.has(c[0])) games.set(c[0], [{ uid: 'a', t: ['適合聚會', '畫面可愛'], at: '1' }, { uid: 'b', t: ['適合聚會'], at: '2' }, { uid: 'c', t: ['適合聚會', '畫面可愛', '一玩就停不下來'], at: '3' }]);
      return games.get(c[0]);
    };
    const change = async (c, fn) => {
      const docs = get(c);
      let me = docs.find((d) => d.uid === 'me');
      if (!me) docs.push((me = { uid: 'me', t: [], at: '9' }));
      me.t = fn(me.t);
      return tally(docs, 'me');
    };
    return {
      demo: true,
      list: async (c) => tally(get(c), 'me'),
      add: async (c, text) => {
        const t = clean(text);
        if (!t) throw new TagError('bad');
        return change(c, (now) => {
          if (now.some((x) => same(x) === same(t))) return now;
          if (now.length >= MAX_MINE) throw new TagError('full');
          return [...now, t];
        });
      },
      remove: (c, text) => change(c, (now) => now.filter((x) => same(x) !== same(text))),
      isAdmin: () => false,
    };
  }

  globalThis.SSTags = { MAX_CHARS, MAX_MINE, clean, tally, TagError, firebase, demo };
})();
