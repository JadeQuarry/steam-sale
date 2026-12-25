// 玩家標籤：大家在「評論」分頁留下的標籤，存在 Firebase 的 Firestore 資料庫裡。
// 直接呼叫 Firebase 的網路介面，不用另外載入它的程式庫。安全規則在 firebase/firestore.rules。
//
// 資料長這樣：tags/{遊戲代碼}_{玩家代碼} = { g: 遊戲代碼, t: [標籤, …最多 5 個], at: 時間 }
// 一位玩家在一款遊戲只有一筆，所以同一個人重複按也只算一次。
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

  class TagError extends Error {
    constructor(kind, detail) {
      super(detail || kind);
      this.kind = kind; // full＝已經 5 個；bad＝字數或內容不行；quota＝今天的免費用量用完；denied＝被規則擋下；setup＝Firebase 還沒開好；net＝連不上
    }
  }

  function firebase({ apiKey, projectId, store, fetch: f = (...a) => fetch(...a), auth = 'https://identitytoolkit.googleapis.com', token = 'https://securetoken.googleapis.com', db = 'https://firestore.googleapis.com' }) {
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
      recent: () => query({ orderBy: [{ field: { fieldPath: 'at' }, direction: 'DESCENDING' }], limit: 60 }),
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
