// 從開發者的公告判斷「免費遊戲快要改成付費」。例子照 2026 年 12 月 Steam 上真實公告的寫法，遊戲名稱改過。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readNews, pickSoon, findSoon } from '../lib/soon.mjs';
import { createHttp } from '../lib/http.mjs';

const at = (d) => Date.parse(d + 'T12:00:00Z') / 1000;
const read = (title, text = '', date = '2026-12-20') => readNews({ title, contents: text, date: at(date), gid: '9' });

test('看得懂：標題或內文說要改成付費，並找出日期', () => {
  for (const [title, text, when, date] of [
    ['Pug Runner is going paid on December 24th 2026', 'Starting December 24th 2026, it will cost $2.99 on Steam. If you add it to your library before then, it is yours to keep forever.', '2026-12-24', '2026-12-07'],
    ['Going paid to play December 24th 2026.', 'Claim your free copy now.', '2026-12-24', '2026-12-07'],
    ['Fortress 1.0 drops 15 December – grab it free before it goes paid', 'So, on 15 December Fortress finally leaves Early Access.', '2026-12-15', '2026-12-11'],
    ['Fortress 0.9.4 is live', 'Free until 13 December 2026. On 14 December Steam switches Fortress to paid, and 1.0 follows on 15 December at $6.99. Claim it before the switch and it stays in your library.', '2026-12-14', '2026-12-09'],
    ['Big Update Coming! Going Paid Soon', 'A lot is changing, including our switch to paid. We will let you know the day the update goes live.', ''],
    ['A second chance', 'From December 29 the game will no longer be free. Everyone who has it keeps it.', '2026-12-29'],
    ['Price change', 'On Jan. 12th, 2027 we are transitioning to a paid model.', '2027-01-12'],
    ['Leaving early access', 'The game becomes a paid title on 1/12/2027 or 12/01/2027 depending on where you live. After that it is not free any more.', ''],
    ["What's next", "I'm tentatively planning to make Cyber Robo a paid game on December 29, 2026. The expected price is $1.99 USD. Everyone who gets the game for free before the switch will keep the full game.", '2026-12-29', '2026-12-22'],
    ['Last days to get Crime Land for free! And MOUSE MEMORY is 88%!', "Hurry up, because Crime Land is free for just a few more days!After December 31, I will try to turn Crime Land into a paid game. So get it while it's free now. Players who get it during its free period will keep it.What is the next update?The version 0.2 has a small neighbourhood with a building and a car, and every time you play the animals are in other places. It should release before the transition to a paid game.", '2026-12-31'],
    ['MyKind is leaving Early Access and going back to being a paid game', 'The update is coming in January, and MyKind leaves Early Access with it.', ''],
    ['The rebuild', "The update is coming on January 20. It's also the day MyKind stops being free. If it is already in your library, you keep it.", '2027-01-20'],
    ['Thank you all', 'After the holidays we will be returning to a paid model. Until January 8, 2027 it is still free to claim.', '2027-01-08'],
    ['Back on Track', "As part of this new chapter, Zombie Yard is planned to return to its original paid model no earlier than one week after this announcement, pending Valve's approval.", ''],
    ["Summer's end become pay to play", 'It happens on January 3rd because I need to pay my bills. Existing users keep it.', '2027-01-03'],
    ['Steam Paid Transition', 'The Steam version of this game is scheduled to switch from free to paid soon on the existing store page.', ''],
    ['重要公告', '本遊戲將於 1 月 12 日起改為付費販售，在那之前加入收藏庫的玩家可以永久保留。', '2027-01-12'],
    ['关于收费的说明', '游戏将在2027年1月5日转为付费，已领取的玩家不受影响。', '2027-01-05'],
    ['お知らせ', '2027年1月20日より有料化いたします。', '2027-01-20'],
  ]) {
    const r = read(title, text, date);
    assert.ok(r, `沒看出來：${title}`);
    assert.equal(r.w, when, title);
  }
});

test('不會誤判：遊戲裡的東西要錢、付費追加內容、續作或完整版要錢、保證一直免費', () => {
  for (const [title, text] of [
    ['Cosmic Carnival is here', "There's plenty to explore, and all it will cost you is your sanity itself!"],
    ['Version Update', 'Weapons will cost 3,000, providing more options. Your first trade will cost 350 points.'],
    ['New Season', 'Upgrade to the Premium Season Pass, or go Super Premium for even more rewards.'],
    ['Event', 'The new hero can be obtained for free through the event. Play for free until Nov 11 at 10AM PT.'],
    ['New story', 'We are adding paid DLC next month. The base game stays free to play forever.'],
    ['Our promise', 'The game will never go paid. It is not becoming a paid game.'],
    ['Going free', 'Home Builder is going free, and existing owners get Premium for free.'],
    ['Demo', 'The free demo is out now, and it is free until the full game launches on March 4, 2027.'],
    ['Sequel', 'Robo 2 will cost $5.99 USD when it launches in Q1 2027.'],
    ['Hotfix', 'Fixed a bug where the merchant stops being free to move. Going back to paid lodging restores your health. You are returning to paid work after the war.'],
    ['Fixes', 'The 500 shards for making an account are actually paid now, and paid on signing in. A new town could not change hero until it had paid for a bar.'],
    ['Going free', 'We have decided to change Backpack Hunter from a paid title to a free game on Steam. The change will be permanent.'],
    ['Prologue', 'The level in the demo will not be included in the full game. The full game will be a paid game.'],
    ['About', 'The game will not be paid to win. Special attention is paid to sound design. She is about to become the highest paid player in the world.'],
    ['Patch notes', 'Switching sets will no longer consume free attempts. Cleaning up raiders will no longer be quite so free.'],
    ['Items', 'Some cosmetics are going paid only. Paid currency is now shown first.'],
    ['New cards', 'Ledger of Small Debts, Making Ends Meet, Ratchet, Trade-In, Paid in Advance, Rite of Return. Paid in Full makes every card count.'],
    ['更新公告', '付費道具調整：開始販售新的付費造型。本遊戲永久免費，不會改為付費。'],
  ]) assert.equal(read(title, text), null, `誤判了：${title}`);
});

test('同一款有好幾則公告：看最新說的；後來說不改了就不算；太舊的不算', () => {
  const now = at('2026-12-26');
  const n = (title, contents, date) => ({ title, contents, date: at(date), gid: date });
  const paid = (d) => `The game is going paid on ${d}.`;
  assert.deepEqual(pickSoon([n('Delay', paid('January 20'), '2026-12-22'), n('News', paid('January 5'), '2026-12-01')], now), { w: '2027-01-20', u: '2026-12-22', t: at('2026-12-22') });
  assert.equal(pickSoon([n('We listened', 'We changed our mind: the game will stay free.', '2026-12-22'), n('News', paid('January 5'), '2026-12-01')], now), null);
  assert.equal(pickSoon([n('Old', 'We are going paid soon.', '2026-06-01')], now), null, '半年前說的「快要」不算');
  assert.equal(pickSoon([n('Old', paid('November 1'), '2026-10-20')], now), null, '說好的日子過了很久還是免費，當作沒改');
  assert.equal(pickSoon([n('Recent', paid('December 24'), '2026-12-10')], now).w, '', '剛過日期但還沒收費：照樣列，不寫日期');
  assert.equal(pickSoon([n('Patch', 'Fixed bugs.', '2026-12-22')], now), null);
});

test('有些遊戲的公告沒有公開（403）：跳過就好，不能當成被限速而停止連線；整個都 403 才停', async () => {
  const all = new Map(Array.from({ length: 80 }, (_, k) => [k + 1, { n: `免${k}`, r: 100 }]));
  const go = async (hidden, last = {}) => {
    let asked = 0;
    const http = createHttp({ sleep: async () => {}, hosts: {}, defaults: { concurrency: 4, gapMs: 0 }, fetchImpl: async (url) => {
      const id = Number(new URL(url).searchParams.get('appid'));
      asked++;
      if (hidden(id)) return new Response('{}', { status: 403 });
      return new Response(JSON.stringify({ appnews: { newsitems: id === 80 ? [{ title: 'Going paid on January 5', contents: '', date: at('2026-12-20'), gid: 'x' }] : [] } }));
    } });
    const r = await findSoon(http, { all, last, nowSec: at('2026-12-26'), lim: (k) => ({ NEWS_REVIEWS: 10, NEWS_LOOKUPS: 1000 })[k] });
    return { ...r, asked, stopped: http.tripped('api.steampowered.com') };
  };
  const a = await go((id) => id % 5 === 0 && id < 80);
  assert.deepEqual([Object.keys(a.hits), a.asked, a.stopped], [['80'], 80, false]);
  assert.equal(Object.keys(a.at).length, 80, '沒有公開公告的也算讀過了，不用一直重試');
  const b = await go(() => true, { hits: { 80: { w: '2027-01-05', u: 'x', t: 1 } } });
  assert.deepEqual(Object.keys(b.hits), ['80'], '讀不到時沿用上次的');
  assert.ok(b.asked < 50 && !b.stopped, `很快就停（${b.asked} 次）`);
});
