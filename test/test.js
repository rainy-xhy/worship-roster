const assert = require('assert');
const S = require('../scheduler.js');
const I = require('../importer.js');
const D = require('../demo.js');

const dates = [];
for (let d = new Date(Date.UTC(2027, 0, 2)); dates.length < 13; d.setUTCDate(d.getUTCDate() + 7)) dates.push(d.toISOString().slice(0, 10));
const at = (...k) => k.map(i => dates[i]);
const P = (id, gender, ds, backup = false) => ({ id, name: id, gender, dates: ds, backup });

function stats(schedule, members) {
  const count = S.countServices(schedule, dates);
  const warns = dates.flatMap(d => S.weekWarnings(schedule, dates, members, d));
  dates.forEach(d => {
    const t = schedule[d];
    assert(new Set(t).size === t.length, '人數或重複錯誤');
  });
  return { count, warns };
}

// 一般情境
const members = [
  P('男1', 'M', dates), P('男2', 'M', dates), P('男3', 'M', at(0, 2, 4, 6, 8, 10)), P('男4', 'M', at(5)),
  P('女1', 'F', dates), P('女2', 'F', dates), P('女3', 'F', at(1, 3, 5, 7, 9, 11)), P('女4', 'F', dates), P('女5', 'F', at(7, 8)),
  P('補男', 'M', dates, true), P('補女', 'F', dates, true)
];
for (let seed = 1; seed <= 20; seed++) {
  const t0 = Date.now();
  const s = S.generate({ dates, members, seed });
  const { count, warns } = stats(s, members);
  assert.deepStrictEqual(warns, [], 'seed ' + seed + ': ' + warns);
  dates.forEach(d => assert.strictEqual(s[d].length, 3));
  members.forEach(m => assert(count[m.id] >= 1, m.id + ' 沒排到 seed ' + seed));
  const full = ['男1', '男2', '女1', '女2', '女4'].map(id => count[id]);
  assert(Math.max(...full) - Math.min(...full) <= 2, 'seed ' + seed + ' 次數差太多 ' + full);
  if (seed === 1) console.log('一般情境', Date.now() - t0, 'ms', count);
}

// 人很少：寧可 2 人，也不連兩週
const few = [P('a', 'M', dates), P('b', 'F', dates), P('c', 'M', dates), P('d', 'F', dates)];
{
  const s = S.generate({ dates, members: few });
  const { warns } = stats(s, few);
  assert.deepStrictEqual(warns, []);
  dates.forEach(d => assert.strictEqual(s[d].length, 2));
}
// 只有 2 人：連續無法避免，但每週仍要 2 人
{
  const two = few.slice(0, 2), s = S.generate({ dates, members: two });
  dates.forEach(d => assert.strictEqual(s[d].length, 2));
}
// 沒人可以、全部同性別、鎖定週
{
  const men = [P('a', 'M', at(0, 1)), P('b', 'M', at(0, 1))];
  const s = S.generate({ dates, members: men, locked: { [dates[0]]: ['a'] } });
  assert.deepStrictEqual(s[dates[0]], ['a']);
  assert.deepStrictEqual(s[dates[5]], []);
}
// 備用順序：少數性別 > 越久沒服事 > 次數少
{
  const ms = ['m1', 'm2', 'f1', 'f2', 'f3', 'm3'].map(id => P(id, id[0] === 'm' ? 'M' : 'F', dates));
  const sch = { [dates[0]]: ['f3'], [dates[4]]: ['f2'], [dates[5]]: ['m1', 'm2', 'f1'] };
  const order = S.substitutes(sch, dates, ms, dates[5]).map(x => x.member.id);
  assert.deepStrictEqual(order, ['f3', 'f2', 'm3']);
}
// 匯入
{
  const rows = I.parseTable('時間戳記,姓名,性別,可以服事的日期,服事方式\r\n2026/12/1,"小明",男,"1/2, 1/9, 4/4",一般服事\r\n2026/12/2,小美,女,"1/16（六）, 3月27日",只補位\r\n');
  const cols = I.guessColumns(rows[0]);
  assert.deepStrictEqual(cols, { name: 1, gender: 2, dates: 3, mode: 4, group: -1, note: -1, want: -1, stamp: 0 });
  const { people, problems } = I.readResponses(rows, cols, dates);
  assert.deepStrictEqual(people[0], { name: '小明', backup: false, pass: false, flex: false, dates: at(0, 1), want: null, gender: 'M' });
  assert.deepStrictEqual(people[1], { name: '小美', backup: true, pass: false, flex: false, dates: at(2, 12), want: null, gender: 'F' });
  assert.strictEqual(problems.length, 1);
  assert.strictEqual(I.parseBackup('不可以', '可以補位嗎'), false);
  assert.strictEqual(I.parseTable('姓名\t性別\nA\t男').length, 2);
}
// 「每人至少一次」優先於「避免全同性別」
{
  const ms = [P('a', 'M', at(0)), P('b', 'M', at(0)), P('c', 'M', at(0)), P('f', 'F', at(1))];
  const s = S.generate({ dates, members: ms });
  assert.strictEqual(['a', 'b', 'c'].filter(id => s[dates[0]].includes(id)).length, 3);
}
// 上一季最後一週服事過的人，本季第一週先休息
{
  const s = S.generate({ dates, members: few, before: ['a', 'b'] });
  assert.deepStrictEqual(s[dates[0]].slice().sort(), ['c', 'd']);
  assert.strictEqual(S.weekWarnings({ [dates[0]]: ['a', 'd'] }, dates, few, dates[0], ['a']).length, 1);
}
// 預先指定：一定保留、自動補滿，且前後週避開同一人
for (let seed = 1; seed <= 10; seed++) {
  const pinned = { [dates[3]]: ['男1', '女1'], [dates[6]]: ['男1', '男2', '女1', '女2'] };
  const s = S.generate({ dates, members, pinned, seed });
  assert(pinned[dates[3]].every(id => s[dates[3]].includes(id)));
  assert.strictEqual(s[dates[3]].length, 3);
  assert.deepStrictEqual(s[dates[6]].slice().sort(), pinned[dates[6]].slice().sort());
  assert.deepStrictEqual(stats(s, members).warns, [], 'seed ' + seed);
}
// 該週沒有任何人填可以時，指定的人仍要留著
{
  const s = S.generate({ dates: at(0), members: [P('x', 'M', [])], pinned: { [dates[0]]: ['x'] } });
  assert.deepStrictEqual(s[dates[0]], ['x']);
}
// 次數平均：補位跟大家一樣，天數多的人不會每一天都被排
for (let seed = 1; seed <= 20; seed++) {
  const ms = D.members(dates), s = S.generate({ dates, members: ms, seed });
  const { count, warns } = stats(s, ms);
  const flex = ms.filter(m => m.dates.length >= 6 && !m.want);
  const n = flex.map(m => count[m.id]);
  assert.deepStrictEqual(warns, [], 'seed ' + seed + ' ' + warns);
  assert(Math.max(...n) - Math.min(...n) <= 1, 'seed ' + seed + ' ' + flex.map(m => m.name + count[m.id]));
  flex.forEach(m => assert(count[m.id] < m.dates.length, m.name + ' 全部天數都被排'));
  if (seed === 1) console.log(ms.map(m => `${m.name}${m.backup ? '(補)' : ''} ${count[m.id]}/${m.dates.length}`).join('  '), '人數', dates.map(d => s[d].length).join(''));
}
// 團員回覆訊息（含 LINE 複製出來的雜訊、多行注意事項、重填）
{
  const one = (name, days, extra = '') => `14:02 ${name} 【青崇服事回覆】\n場次：2027/01/02~2027/03/27\n姓名：${name}\n性別：女\n小組：路得小組\n服事方式：只補位\n可以的日期：${days}\n注意事項：${extra}\n【完】\n`;
  const r = I.parseReplies('2026/12/20（日）\n' + one('小美', '1/2') + one('小美', '1/9、1/16', '第一行\n第二行') + '15:00 別人 收到！');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].note, '第一行\n第二行');
  assert.strictEqual(r[0].backup, true);
  assert.deepStrictEqual(I.parseDates(r[0].datesText, dates).dates, at(1, 2));
}

// ===== 評分、同週、想服事次數、pass、其他服事 =====
const L = (id, g, lv, ds, extra = {}) => ({ id, name: id, gender: g, level: lv, dates: ds, backup: false, ...extra });
// 評分：每週「總分」盡量接近（4 分的人可以搭兩個 2 分），仍以 3 人為主
for (let seed = 1; seed <= 10; seed++) {
  const ms = [L('a', 'M', 4, dates), L('b', 'F', 4, dates), L('c', 'M', 1, dates), L('d', 'F', 1, dates), L('e', 'M', 3, dates), L('f', 'F', 2, dates), L('g', 'M', 2, dates), L('h', 'F', 3, dates)];
  const s = S.generate({ dates, members: ms, seed });
  const sum = dates.map(d => s[d].reduce((a, id) => a + ms.find(m => m.id === id).level, 0));
  assert(Math.max(...sum) - Math.min(...sum) <= 3, '總分不平均 ' + sum);
  dates.forEach(d => assert.strictEqual(s[d].length, 3));
  dates.forEach(d => assert.deepStrictEqual(S.weekWarnings(s, dates, ms, d).filter(w => /新手/.test(w)), [], '1 分沒人帶'));
}
// 一定要同週：妹妹出現時姊姊一定在；姊姊可以單獨
for (let seed = 1; seed <= 10; seed++) {
  const ms = members.map(m => ({ ...m }));
  ms.find(m => m.id === '女5').with = { 女1: 'need' };
  ms.find(m => m.id === '女5').dates = dates;
  const s = S.generate({ dates, members: ms, seed });
  dates.forEach(d => { if (s[d].includes('女5')) assert(s[d].includes('女1'), '妹妹沒有姊姊 ' + d); });
  assert(dates.some(d => s[d].includes('女5')));
}
// 希望同週（可選）：兩人盡量同一週
{
  const ms = members.map(m => ({ ...m }));
  ms.find(m => m.id === '男1').with = { 女2: 'prefer' };
  const s = S.generate({ dates, members: ms });
  const both = dates.filter(d => s[d].includes('男1') && s[d].includes('女2')).length;
  assert(both >= 3, '希望同週卻從沒同週');
}
// 想服事次數：最多是上限、2～3 次不排到 4、pass 不排
for (let seed = 1; seed <= 10; seed++) {
  const ms = members.map(m => ({ ...m }));
  ms.find(m => m.id === '男1').want = { min: 1, max: 1 };
  ms.find(m => m.id === '男2').want = { min: 2, max: 3 };
  ms.find(m => m.id === '女2').pass = true;
  const s = S.generate({ dates, members: ms, seed });
  const c = S.countServices(s, dates);
  assert.strictEqual(c['男1'], 1);
  assert(c['男2'] >= 2 && c['男2'] <= 3, '男2 ' + c['男2']);
  assert(!c['女2'], 'pass 的人被排了');
  assert(!S.substitutes(s, dates, ms, dates[0]).some(x => x.member.id === '女2'), 'pass 的人在備用名單');
}
// 其他服事：同日不排、前後週盡量避開、跳過的週六不算連續
for (let seed = 1; seed <= 5; seed++) {
  const extra = { [dates[4]]: ['男1', '女1'] };
  const s = S.generate({ dates, members, extra, seed });
  assert(!s[dates[4]].includes('男1') && !s[dates[4]].includes('女1'));
  [3, 5].forEach(w => ['男1', '女1'].forEach(id => assert(!s[dates[w]].includes(id), id + ' 排在其他服事鄰週')));
  assert(S.weekWarnings({ ...s, [dates[4]]: ['男1'] }, dates, members, dates[4], [], extra).some(w => /其他服事/.test(w)));
}
{
  const gap = ['2027-01-02', '2027-01-23'];  // 中間隔了兩週，不算連續
  const ms = [P('a', 'M', gap), P('b', 'F', gap)];
  const s = S.generate({ dates: gap, members: ms });
  assert.deepStrictEqual(S.weekWarnings(s, gap, ms, gap[1]), []);
}
// 真實表單格式（虛構內容）：pass、社青、次數範圍、重複填寫
{
  const csv = '時間戳記,姓名,小組,這一季可以服事的日期,這一季想服事的次數\n' +
    '2026/12/14 下午 12:43:52,甲,無,"我這一季可能要先pass QQ, 我是社青，可以隨意安排，再安排休假",\n' +
    '2026/12/14 下午 1:02:07,乙,大專,"1/23, 2/13",1次\n' +
    '2026/12/15 下午 11:37:51,丙,大專,"1/9, 1/16, 2/13","2次, 3次"\n' +
    '2026/12/16 上午 9:26:38,丁,迦勒,我是社青，可以隨意安排，再安排休假,都可以\n' +
    '2026/12/17 上午 6:35:13,乙,大專,"3/13, 3/20",1次\n';
  const rows = I.parseTable(csv), cols = I.guessColumns(rows[0]);
  const found = I.findDates(rows, cols, 2027);
  assert.deepStrictEqual(found, ['2027-01-09', '2027-01-16', '2027-01-23', '2027-02-13', '2027-03-13', '2027-03-20']);
  const { people, problems, noGender } = I.readResponses(rows, cols, found);
  const by = n => people.find(p => p.name === n);
  assert(by('甲').pass && by('甲').dates.length === 0);
  assert.deepStrictEqual(by('丙').want, { min: 2, max: 3 });
  assert.strictEqual(by('丁').dates.length, found.length);
  assert.strictEqual(by('丁').want, null);
  assert.deepStrictEqual(by('乙').dates, ['2027-03-13', '2027-03-20']);
  assert(problems.some(p => p.startsWith('乙：填了兩次')) && problems.some(p => p.startsWith('甲：')));
  assert.strictEqual(noGender.length, 4);
  assert.deepStrictEqual(I.parseWant('1次, 2次'), { min: 1, max: 2 });
  assert.strictEqual(I.parseWant('都可以'), null);
}
// 其他位置服事表（轉置格式、虛構內容）
{
  const csv = 'DATE/項目,1月2日,1月9日,1月30日\n聚會主題,路加1,路加2,營會\n團練時段,13:30,13:30,暫停\n聚會時間,16:30-18:00,16:30-18:00,\n講員,甲牧師,乙牧師,\n助唱,小明,小華,\n,小美,,\nKB1,阿強,N/A,\n後台副總招,阿明/阿華,NONE,\n歌曲1,愛,恩典,\n連結,http://a,,\n回應詩歌,,,\n';
  const r = I.parseWeekSheet(I.parseTable(csv), '2027-01-01');
  assert.deepStrictEqual(r.dates, ['2027-01-02', '2027-01-09', '2027-01-30']);
  assert.strictEqual(r.weeks['2027-01-30'].noService, true);
  assert.strictEqual(r.weeks['2027-01-02'].theme, '路加1');
  assert.deepStrictEqual(r.weeks['2027-01-02'].songs, [['愛', 'http://a']]);
  assert.deepStrictEqual(r.roles, ['講員', 'KB1', '後台副總招']);
  assert(!r.entries.some(e => ['小明', '小華', '小美', 'N', 'A', 'NONE'].includes(e.name)), '助唱或空值被匯入');
  assert.strictEqual(r.entries.filter(e => e.role === '後台副總招').length, 2);
}
console.log('全部通過');
