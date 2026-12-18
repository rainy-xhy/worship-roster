// 示範資料（全部是虛構人物），依目前本季日期產生
(function (root) {
  // [姓名, 性別, 小組, 只補位, 可服事的週次判斷, 注意事項, 使用前累計]
  const PEOPLE = [
    ['王大衛', 'M', '迦勒小組', false, () => true, '', 34],
    ['陳約書亞', 'M', '迦勒小組', false, i => i % 2 === 0, '單數週要帶兒童主日學', 18],
    ['林以諾', 'M', '約瑟小組', false, i => i < 7, '二月中之後出差', 12],
    ['張提摩太', 'M', '約瑟小組', false, i => i === 3 || i === 8, '外地讀書，只有放假能回來', 3],
    ['李恩慈', 'F', '以斯帖小組', false, () => true, '音域偏低，高音歌曲請先討論', 41],
    ['黃以琳', 'F', '以斯帖小組', false, i => i % 3 !== 0, '', 27],
    ['吳喜樂', 'F', '路得小組', false, i => i % 4 !== 1, '需要提早一週拿到歌單', 9],
    ['劉馨香', 'F', '路得小組', false, i => i > 4, '剛加入，先搭配資深同工', 0],
    ['周恩典', 'F', '以斯帖小組', false, i => i === 6, '', 5],
    ['許保羅', 'M', '迦勒小組', true, () => true, '臨時補位請至少三天前告知', 22],
    ['蔡小恩', 'F', '路得小組', true, i => i % 2 === 1, '', 7]
  ];

  const LEVEL = [4, 3, 2, 2, 4, 3, 2, 1, 2, 3, 2];
  const WANT = { 1: { min: 2, max: 3 }, 6: { min: 1, max: 3 } };
  // 序號對序號：[誰, 對方, 'need'|'prefer']
  const WITH = [[8, 4, 'need'], [7, 5, 'prefer']];

  function members(dates) {
    const list = PEOPLE.map(([name, gender, group, backup, can, note, base], k) =>
      ({ id: 'demo' + k, name, gender, group, backup, note, base, level: LEVEL[k], want: WANT[k] || null, pass: false, with: {}, dates: dates.filter((_, i) => can(i)) }));
    WITH.forEach(([a, b, kind]) => { list[a].with['demo' + b] = kind; });
    return list;
  }

  // 模擬上一季的服事紀錄
  function history(pastDates, Scheduler) {
    const everyone = PEOPLE.map((p, k) => ({ id: 'demo' + k, gender: p[1], backup: p[3], level: LEVEL[k], dates: pastDates }));
    return Scheduler.generate({ dates: pastDates, members: everyone, seed: 7 });
  }

  const api = { members, history };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Demo = api;
})(this);
