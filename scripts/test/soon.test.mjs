// 從開發者的公告判斷「免費遊戲快要改成付費」。例子照 2026 年 12 月 Steam 上真實公告的寫法，遊戲名稱改過。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readNews, pickSoon } from '../lib/soon.mjs';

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
    ['Patch notes', 'Switching sets will no longer consume free attempts. Cleaning up raiders will no longer be quite so free.'],
    ['Items', 'Some cosmetics are going paid only. Paid currency is now shown first.'],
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
