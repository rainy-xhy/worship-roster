// 解析 Google 表單回覆（從試算表整塊複製，或下載的 CSV）
(function (root) {
  function parseTable(text) {
    text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const delim = text.split('\n')[0].includes('\t') ? '\t' : ',';
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === '') quoted = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    row.push(cell); rows.push(row);
    return rows.filter(r => r.some(c => c.trim()));
  }

  function guessColumns(header) {
    const find = re => header.findIndex(h => re.test(h));
    return {
      name: find(/姓名|名字|稱呼|name/i),
      gender: find(/性別|gender/i),
      dates: find(/日期|哪幾天|哪些天|哪天|可以.*(服事|主日)|date/i),
      mode: find(/補位|服事方式|意願/),
      group: find(/小組|group/i),
      note: find(/注意|備註|note/i),
      want: find(/次數|幾次|想服事/),
      stamp: find(/時間戳記|timestamp/i)
    };
  }

  const parseGender = v => /女|姊|姐|^\s*f/i.test(v) ? 'F' : /男|弟兄|^\s*m/i.test(v) ? 'M' : null;

  function parseBackup(value, header) {
    const v = value.trim();
    if (!v || /不|否|^no/i.test(v)) return false;
    if (/補位/.test(v)) return true;
    return /補位/.test(header) && /是|可|願意|yes|^y$/i.test(v);
  }

  // "1/3, 1/10（日）, 2027/2/7, 3月7日" → 對應到本季日期
  function parseDates(value, seasonDates) {
    const found = new Set(), unknown = [];
    const re = /(?:(\d{4})\s*[\/\-.年]\s*)?(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})/g;
    let m;
    while ((m = re.exec(value))) {
      const tail = '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
      const hit = seasonDates.find(d => d.endsWith(tail) && (!m[1] || d.startsWith(m[1])));
      if (hit) found.add(hit); else unknown.push(m[0]);
    }
    return { dates: [...found].sort(), unknown };
  }

  // "都可以" → null；"2次, 3次" → {min:2,max:3}；"1次" → {min:1,max:1}
  function parseWant(value) {
    const v = (value || '').trim();
    if (!v || /都可以|不限|隨意|皆可/.test(v)) return null;
    const nums = [...v.matchAll(/(\d+)\s*(?:次|天|週|周)?/g)].map(m => Number(m[1]));
    return nums.length ? { min: Math.min(...nums), max: Math.max(...nums) } : null;
  }

  // 表單日期沒寫年份：以回覆時間（時間戳記）推斷。月份比回覆月份小就是隔年
  function stampYM(text) {
    const m = (text || '').match(/(\d{4})[\/\-.](\d{1,2})/);
    return m ? { y: Number(m[1]), m: Number(m[2]) } : null;
  }
  // 掃過所有回覆，回傳填到的完整日期（YYYY-MM-DD，排序、不重複）
  function findDates(rows, cols, fallbackYear) {
    const set = new Set();
    rows.slice(1).forEach(r => {
      const st = cols.stamp >= 0 ? stampYM(r[cols.stamp]) : null;
      const re = /(?:(\d{4})\s*[\/\-.年]\s*)?(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})/g;
      let m;
      const text = r[cols.dates] || '';
      while ((m = re.exec(text))) {
        const mo = Number(m[2]), da = Number(m[3]);
        if (mo < 1 || mo > 12 || da < 1 || da > 31) continue;
        const y = m[1] ? Number(m[1]) : st ? st.y + (mo < st.m ? 1 : 0) : fallbackYear;
        set.add(`${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`);
      }
    });
    return [...set].sort();
  }

  // 同一人填兩次，以後面那次為準（並提醒）
  function readResponses(rows, cols, seasonDates) {
    const people = new Map(), problems = [];
    rows.slice(1).forEach((r, i) => {
      const name = (r[cols.name] || '').trim();
      if (!name) return;
      const raw = r[cols.dates] || '';
      const gender = cols.gender >= 0 ? parseGender(r[cols.gender] || '') : null;
      const pass = /pass|先不|這[一]?季不|休息/i.test(raw);
      const flex = /隨意安排|都可以排|全部都可以/.test(raw);
      let { dates, unknown } = parseDates(raw, seasonDates);
      if (flex) dates = seasonDates.slice();
      if (unknown.length) problems.push(`${name}：這些日期不在本季：${unknown.join('、')}`);
      if (pass && flex) problems.push(`${name}：同時勾了「先 pass」和「可以隨意安排」，先當作 pass，請確認`);
      if (pass && dates.length && !flex) problems.push(`${name}：勾了 pass 又填了日期，先當作 pass，請確認`);
      if (!pass && !dates.length) problems.push(`${name}：沒有讀到任何可服事日期`);
      const backup = cols.mode >= 0 && parseBackup(r[cols.mode] || '', rows[0][cols.mode] || '');
      const want = cols.want >= 0 ? parseWant(r[cols.want]) : null;
      const person = { name, backup, pass, flex, dates: pass ? [] : dates, want };
      if (gender) person.gender = gender;
      for (const k of ['group', 'note']) {
        let v = cols[k] >= 0 ? (r[cols[k]] || '').trim() : '';
        if (k === 'group' && /^(無|沒有|none)$/i.test(v)) v = '';
        if (v) person[k] = v;
      }
      if (people.has(name)) problems.push(`${name}：填了兩次，以最後一次為準（第 ${i + 2} 列）。前一次填的日期：${people.get(name).dates.map(d => +d.slice(5, 7) + '/' + +d.slice(8)).join('、') || '無'}`);
      people.set(name, person);
    });
    const noGender = [...people.values()].filter(p => !p.gender).map(p => p.name);
    return { people: [...people.values()], problems, noGender };
  }

  // 其他服事（講員、樂器…）。兩種貼法都可以：
  //  ① 試算表整塊：第一列「日期、講員、鼓、吉他…」，每列一個日期，格子裡是人名
  //  ② 一行一筆：「4/3 講員 王牧師」
  function parseExtras(text, seasonDates) {
    const entries = [], unknown = [];
    const names = v => v.split(/[、,，\/＆&+]|\s{2,}|\n/).map(x => x.trim()).filter(Boolean);
    const add = (dateText, role, who) => {
      const { dates, unknown: bad } = parseDates(dateText, seasonDates);
      if (!dates.length) { if (bad.length || dateText.trim()) unknown.push(dateText.trim()); return; }
      names(who).forEach(name => entries.push({ date: dates[0], role: role.trim(), name }));
    };
    const rows = parseTable(text);
    if (rows.length >= 2 && /日期|date/i.test(rows[0][0]) && rows[0].length >= 2) {
      rows.slice(1).forEach(r => r.slice(1).forEach((cell, j) => { if (cell.trim()) add(r[0], rows[0][j + 1], cell); }));
    } else {
      text.replace(/\r\n?/g, '\n').split('\n').forEach(line => {
        const m = line.trim().match(/^(\S+)\s+(\S+)\s+(.+)$/);
        if (m) add(m[1], m[2], m[3]);
        else if (line.trim()) unknown.push(line.trim());
      });
    }
    return { entries, unknown: [...new Set(unknown)] };
  }

  // 「其他位置」服事表：第一列是日期（1月2日…），第一欄是項目（聚會主題、講員、KB1、音控、歌曲1…）
  // 項目欄留白代表接續上一個項目（例如助唱有好幾列）。skip：不要匯入的項目（vocal 自己排）
  function parseWeekSheet(rows, seasonStart, skip = ['助唱']) {
    const head = rows.findIndex(r => /DATE|日期|項目/i.test(r[0] || '') && r.slice(1).some(c => /\d+\s*月\s*\d+/.test(c)));
    if (head < 0) return null;
    const year = Number(seasonStart.slice(0, 4));
    const dates = rows[head].map((c, i) => {
      const m = i && c.match(/(\d{1,2})\s*月\s*(\d{1,2})|(\d{1,2})\/(\d{1,2})/);
      if (!m) return null;
      const mo = Number(m[1] || m[3]), da = Number(m[2] || m[4]);
      let d = `${year}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
      if (d < seasonStart) d = `${year + 1}-${d.slice(5)}`;
      return d;
    });
    const weeks = {}, entries = [], roles = [];
    dates.forEach(d => { if (d) weeks[d] = { songs: [] }; });
    const none = /^(none|n\/a|na|無|沒有|-|—|待定|tbd)$/i;
    let carry = '', lastSong = null;
    rows.slice(head + 1).forEach(r => {
      if (!r.some(c => c.trim())) { carry = ''; return; }
      const label = (r[0] || '').trim() || carry;
      carry = label;
      dates.forEach((d, i) => {
        if (!d) return;
        const cell = (r[i] || '').trim();
        const w = weeks[d];
        if (/聚會主題/.test(label)) { if (cell) w.theme = cell; return; }
        if (/團練時段/.test(label)) { if (cell) w.practice = cell; return; }
        if (/聚會時間/.test(label)) { if (cell) w.time = cell; return; }
        if (/^連結$/.test(label)) { if (cell && w.songs.length) w.songs[w.songs.length - 1][1] = cell; return; }
        if (/歌曲\d*|回應詩歌|公告歌曲|開歌/.test(label)) {
          if (cell) w.songs.push([/歌曲\d/.test(label) ? cell : `${label.replace(/審歌$/, '')}：${cell}`, '']);
          return;
        }
        if (/總彩排|地點|服事提醒/.test(label) || skip.includes(label)) return;
        if (none.test(cell)) return;
        cell.split(/[\/／、,，]/).map(x => x.trim()).filter(x => x && !none.test(x)).forEach(name => {
          entries.push({ date: d, role: label, name });
          if (!roles.includes(label)) roles.push(label);
        });
      });
    });
    const hasTime = rows.some(r => /聚會時間/.test(r[0] || ''));
    Object.values(weeks).forEach(w => { w.noService = hasTime && !w.time; });
    return { weeks, entries, roles, dates: dates.filter(Boolean) };
  }

  // 解析團員從填寫頁傳回的訊息；可以一次貼很多則（含 LINE 的時間與暱稱）
  function parseReplies(text) {
    const people = new Map();
    text.replace(/\r\n?/g, '\n').split('【青崇服事回覆】').slice(1).forEach(block => {
      const body = block.split('【完】')[0];
      const field = label => ((body.match(new RegExp('^\\s*' + label + '[：:](.*)$', 'm')) || [])[1] || '').trim();
      const name = field('姓名');
      const season = field('場次').match(/(\d{4})\/(\d{2})\/(\d{2})~(\d{4})\/(\d{2})\/(\d{2})/);
      if (!name || !season) return;
      const note = ((body.match(/注意事項[：:]([\s\S]*)$/) || [])[1] || '').trim();
      people.set(name, {
        name, gender: parseGender(field('性別')), group: field('小組'), note,
        backup: /補位/.test(field('服事方式')), datesText: field('可以的日期'),
        start: `${season[1]}-${season[2]}-${season[3]}`, end: `${season[4]}-${season[5]}-${season[6]}`
      });
    });
    return [...people.values()];
  }

  const api = { parseWeekSheet, parseExtras, parseWant, findDates, parseReplies, parseTable, guessColumns, parseGender, parseBackup, parseDates, readResponses };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Importer = api;
})(this);
