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
      note: find(/注意|備註|note/i)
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

  // 同一人填兩次，以後面那次為準
  function readResponses(rows, cols, seasonDates) {
    const people = new Map(), problems = [];
    rows.slice(1).forEach((r, i) => {
      const name = (r[cols.name] || '').trim();
      if (!name) return;
      const gender = parseGender(r[cols.gender] || '');
      if (!gender) problems.push(`${name}：看不出性別（第 ${i + 2} 列），先當作男生，請到「人員」修改`);
      const { dates, unknown } = parseDates(r[cols.dates] || '', seasonDates);
      if (unknown.length) problems.push(`${name}：這些日期不在本季：${unknown.join('、')}`);
      if (!dates.length) problems.push(`${name}：沒有讀到任何可服事日期`);
      const backup = cols.mode >= 0 && parseBackup(r[cols.mode] || '', rows[0][cols.mode] || '');
      const person = { name, gender: gender || 'M', backup, dates };
      for (const k of ['group', 'note']) { const v = cols[k] >= 0 ? (r[cols[k]] || '').trim() : ''; if (v) person[k] = v; }
      people.set(name, person);
    });
    return { people: [...people.values()], problems };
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

  const api = { parseReplies, parseTable, guessColumns, parseGender, parseBackup, parseDates, readResponses };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Importer = api;
})(this);
