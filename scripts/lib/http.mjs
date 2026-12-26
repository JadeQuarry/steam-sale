// 連線工具：每個網站各自限速、失敗自動重試、逾時中斷。

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createHttp({
  fetchImpl = globalThis.fetch,
  userAgent = 'steam-sale-viewer',
  hosts = {},
  defaults = { concurrency: 2, gapMs: 300 },
  timeoutMs = 30000,
  retries = 3,
  sleep = realSleep,
  log = () => {},
} = {}) {
  const limiters = new Map();
  const stats = {}; // host -> { ok, fail, retry, blocks, codes: { 狀態碼: 次數 } }

  function limiterFor(host) {
    if (!limiters.has(host)) {
      limiters.set(host, { cfg: { ...defaults, ...(hosts[host] || {}) }, active: 0, queue: [], next: 0, strikes: 0, streak: 0, tripped: false });
    }
    return limiters.get(host);
  }
  // 對方明確表示「太快了」或「不給連」的狀態碼
  const isBlock = (status) => status === 403 || status === 429;
  const tripped = (host) => !!(limiters.get(host) && limiters.get(host).tripped);
  async function acquire(l) {
    if (l.active >= l.cfg.concurrency) await new Promise((res) => l.queue.push(res));
    else l.active++;
    const now = Date.now();
    const slot = Math.max(now, l.next);
    l.next = slot + l.cfg.gapMs;
    if (slot > now) await sleep(slot - now);
  }
  function release(l) {
    const nextWaiter = l.queue.shift();
    if (nextWaiter) nextWaiter(); // 直接把名額交給下一個
    else l.active--;
  }

  // 回傳 { status, ok, headers, text }；連不上或一直失敗時回傳 status 0
  // deny＝這個狀態碼對這個網址來說只是「沒有資料」，不是被限速，直接回傳就好
  async function get(url, { redirect = 'follow', headers = {}, deny = 0 } = {}) {
    const host = new URL(url).host;
    const l = limiterFor(host);
    const st = (stats[host] ||= { ok: 0, fail: 0, retry: 0, blocks: 0, codes: {} });
    let lastErr = '';
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (l.tripped) {
        st.fail++;
        return { status: 0, ok: false, headers: new Headers(), text: '', error: '這個網站這次已經停止連線', blocked: true };
      }
      await acquire(l);
      let res = null;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        res = await fetchImpl(url, {
          redirect,
          signal: ctrl.signal,
          headers: { 'user-agent': userAgent, accept: '*/*', 'accept-language': 'zh-TW,zh;q=0.9,en;q=0.8', ...headers },
        });
        const status = res.status;
        st.codes[status] = (st.codes[status] || 0) + 1;
        if (isBlock(status) && status !== deny) {
          // 被限速或被擋：這個網站全部暫停一段時間，之後放慢一半；連續幾次都這樣就不再連它
          st.blocks++;
          l.strikes++;
          l.streak = 0;
          const ra = Number(res.headers.get('retry-after'));
          const maxStrikes = l.cfg.maxStrikes ?? 3;
          if (st.blocks === 1) {
            let body = '';
            try {
              body = (await res.text()).replace(/\s+/g, ' ').slice(0, 200);
            } catch {}
            log(`${host} 回了 HTTP ${status}（retry-after=${res.headers.get('retry-after') || '無'}，server=${res.headers.get('server') || '無'}）：${body}`);
          }
          clearTimeout(timer);
          release(l);
          if (l.strikes > maxStrikes || attempt >= retries) {
            if (l.strikes > maxStrikes && !l.tripped) {
              l.tripped = true;
              log(`${host} 連續 ${l.strikes} 次拒絕連線，這次不再連它`);
            }
            st.fail++;
            return { status, ok: false, headers: res.headers, text: '', blocked: true };
          }
          const wait = Math.min(300000, Math.max(ra > 0 ? ra * 1000 : 0, (l.cfg.cooldownMs ?? 45000) * 2 ** (l.strikes - 1)));
          l.cfg.gapMs = Math.min(l.cfg.maxGapMs ?? 4000, Math.max(l.cfg.gapMs * 2, 200));
          l.next = Math.max(l.next, Date.now() + wait);
          st.retry++;
          log(`${host}：暫停 ${Math.round(wait / 1000)} 秒，之後每 ${l.cfg.gapMs} 毫秒才送一個請求`);
          await sleep(wait);
          continue;
        }
        if (status === 429 || status >= 500) {
          lastErr = 'HTTP ' + status;
          const ra = Number(res.headers.get('retry-after'));
          if (attempt < retries) {
            st.retry++;
            clearTimeout(timer);
            release(l);
            await sleep(Math.min(60000, ra > 0 ? ra * 1000 : 1000 * 3 ** attempt));
            continue;
          }
        }
        const text = redirect === 'manual' && status >= 300 && status < 400 ? '' : await res.text();
        clearTimeout(timer);
        release(l);
        if (status >= 400 && status !== 404 && st.codes[status] === 1) log(`${host} 第一次回 HTTP ${status}：${text.replace(/\s+/g, ' ').slice(0, 160)}`);
        if (status >= 200 && status < 400) {
          st.ok++;
          if (++l.streak >= 300 && l.strikes > 0) {
            l.strikes--; // 順利一陣子了，把之前的警告消掉一次（速度不調回去）
            l.streak = 0;
          }
        } else st.fail++;
        return { status, ok: status >= 200 && status < 300, headers: res.headers, text };
      } catch (e) {
        clearTimeout(timer);
        release(l);
        lastErr = String(e && e.message ? e.message : e);
        if (attempt < retries) {
          st.retry++;
          await sleep(1000 * 3 ** attempt);
          continue;
        }
      }
    }
    st.fail++;
    log(`連線失敗 ${host}：${lastErr}`);
    return { status: 0, ok: false, headers: new Headers(), text: '', error: lastErr };
  }

  async function getJson(url, opts) {
    const r = await get(url, opts);
    if (!r.ok) return { ...r, json: null };
    try {
      return { ...r, json: JSON.parse(r.text) };
    } catch {
      return { ...r, ok: false, json: null, error: 'JSON 解析失敗' };
    }
  }

  return { get, getJson, stats, tripped };
}

// 小工具
export const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

// 同時最多跑 n 個工作（實際速度仍受每個網站的限速控制）
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
