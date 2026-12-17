const assert = require('assert');
const S = require('../scheduler.js');
const I = require('../importer.js');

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
  assert.deepStrictEqual(cols, { name: 1, gender: 2, dates: 3, mode: 4, group: -1, note: -1 });
  const { people, problems } = I.readResponses(rows, cols, dates);
  assert.deepStrictEqual(people[0], { name: '小明', gender: 'M', backup: false, dates: at(0, 1) });
  assert.deepStrictEqual(people[1], { name: '小美', gender: 'F', backup: true, dates: at(2, 12) });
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
console.log('全部通過');
