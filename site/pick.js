// 選擇國家：遊戲頁的價格清單要列出哪些國家。選好的只存在這台裝置，沒選過就是全部。
// SSShop 和 SSShop PC 用同一份檔案，改了要兩邊一起更新。
(() => {
  'use strict';
  // countries＝全部國家 [{ cc, name }]；h＝網頁畫東西用的；changed()＝選好的有變動時要做的事
  function create({ store, countries, h, changed = () => {} }) {
    const ALL = countries.map((c) => c.cc);
    // 空的＝沒有選，全部都列。全部都選也算沒有選，之後新增國家才不會漏掉
    const tidy = (list) => {
      const some = ALL.filter((cc) => list.includes(cc));
      return new Set(some.length === ALL.length ? [] : some);
    };
    const was = store.get('pick', null);
    let on = tidy(Array.isArray(was) ? was : []);
    const has = (cc) => !on.size || on.has(cc);
    const list = () => (on.size ? [...on] : null);

    // 一款遊戲的價格清單。rows＝各國價格，由便宜排到貴（每筆的 c 是國家）；draw(要列的) 把它畫出來
    // 回傳 [按鈕, 選國家的面板, 清單]，要擺在哪裡由網頁決定
    function view(rows, draw) {
      let draft = null; // 面板上正在點選的；沒打開就是 null
      let all = false; // 這次先看全部，選好的不變
      const hint = h('p', { role: 'status' });
      const chips = new Map(countries.map((c) => [c.cc, h('button', { type: 'button', class: 'pick', onclick: () => tap(c.cc) }, c.name)]));
      const btn = h('button', { type: 'button', class: 'pickbtn', onclick: () => { draft = draft ? null : new Set(on.size ? on : ALL); paint(); } });
      const panel = h('div', { class: 'pickbox' }, hint,
        h('div', { class: 'picks', role: 'group', 'aria-label': '要顯示的國家' }, [...chips.values()]),
        h('div', { class: 'pickfoot' },
          h('button', { type: 'button', onclick: () => set(ALL) }, '全部選取'),
          h('button', { type: 'button', onclick: () => set([]) }, '全部取消'),
          h('button', { type: 'button', class: 'go', onclick: done }, '完成')));
      const body = h('div', { class: 'picklist' });

      // 每點一下就存起來，沒按「完成」就離開也不會白選
      function set(next) {
        draft = new Set(next);
        on = tidy([...draft]);
        store.set('pick', list());
        all = false;
        paint();
        changed();
      }
      function tap(cc) {
        const next = new Set(draft);
        if (!next.delete(cc)) next.add(cc);
        set(next);
      }
      function done() {
        draft = null;
        paint();
        btn.focus({ preventScroll: true });
        btn.scrollIntoView({ block: 'nearest' }); // 面板收起來之後，畫面不要停在清單中間
      }
      function paint() {
        btn.textContent = on.size ? `選擇國家（${on.size}）` : '選擇國家';
        btn.classList.toggle('on', on.size > 0);
        btn.setAttribute('aria-expanded', String(!!draft));
        panel.hidden = !draft;
        if (draft) {
          hint.textContent = draft.size ? '點一下選取或取消，選好的會記在這台裝置。' : '點你想看的國家。一個都沒選的話，會列出全部。';
          for (const [cc, b] of chips) b.setAttribute('aria-pressed', String(draft.has(cc)));
        }
        const mine = rows.filter((x) => has(x.c.cc));
        const rest = rows.length - mine.length;
        body.replaceChildren(
          all || mine.length || !rows.length ? draw(all ? rows : mine) : h('p', { class: 'state picknone', text: '你選的國家都沒有販售這款遊戲。' }),
          !rest ? '' : h('div', { class: 'pickleft' },
            h('span', { text: all ? `這次列出全部 ${rows.length} 個國家` : `只列出你選的國家，另外 ${rest} 個沒顯示` }),
            h('button', { type: 'button', onclick: () => { all = !all; paint(); body.querySelector('.pickleft button').focus({ preventScroll: true }); } }, all ? '只看選好的' : '看全部')));
      }
      paint();
      return [btn, panel, body];
    }
    return { has, list, view };
  }

  globalThis.SSPick = { create };
})();
