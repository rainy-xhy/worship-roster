// 排班核心：不碰畫面，瀏覽器與 Node 測試共用。
// member: { id, name, gender: 'M'|'F'|'', backup, pass, level: 1~4, want: {min,max}|null,
//           with: { 對方id: 'prefer'|'need' }, dates: ['2027-01-03', ...] }
(function (root) {
  const W = {
    short: 10000,      // 每少一人（低於最少人數 2 人）
    never: 4000,       // 整季沒排到
    sameGender: 1500,  // 整週同一性別
    consecutive: 1800, // 同一人連兩週
    full: 450,         // 超過個人上限（可服事天數的約七成）
    third: 300,        // 沒湊到 3 人
    fair: 250,         // 偏離平均次數（平方）
    backupTie: 10,     // 條件相同時，正式同工優先
    backupUse: 200,    // 「缺人才用補位」模式下動用一次
    over: 3000,        // 超過本人填的「想服事次數」上限（每多一次）
    under: 300,        // 少於本人填的「想服事次數」下限（每少一次）
    need: 5000,        // 「一定要和某人同週」的人，單獨被排
    prefer: 150,       // 希望同週的兩人，一個上場、另一個明明可以卻沒上場
    level: 35,         // 每週總分偏離（人數 × 平均分）的平方；4 分可以頂兩個 2 分
    mentor: 900        // 有 1 分新手、同週卻沒有 3 分以上的人帶
  };
  const TARGET = 3, MIN = 2;

  function rng(seed) {
    let a = seed >>> 0 || 1;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const DAY = 864e5;
  const t = d => { const [y, m, x] = d.split('-').map(Number); return Date.UTC(y, m - 1, x); };
  const gapDays = (a, b) => Math.round((t(b) - t(a)) / DAY);
  const lv = m => m.level || 3;
  const shiftDay = (d, n) => new Date(t(d) + n * DAY).toISOString().slice(0, 10);

  // 一個人最多能排幾次而不連兩週（以實際日期判斷，中間跳過的週六不算連續）
  function apartCount(dates, m) {
    let days = 0, apart = 0, last = null;
    dates.forEach(d => {
      if (!m.dates.includes(d)) return;
      days++;
      if (last === null || gapDays(last, d) > 7) { apart++; last = d; }
    });
    return { days, apart };
  }

  // 一個人合理的次數上限：自己填了想服事次數就以它為準；只有 1、2 天就都可以排；天數多的不全排
  function limit(dates, m) {
    if (m.pass) return 0;
    const { days, apart } = apartCount(dates, m);
    if (m.want && m.want.max != null) return Math.min(m.want.max, days <= 2 ? days : apart);
    return days <= 2 ? days : Math.min(apart, Math.ceil(days * 0.7));
  }

  // 平均目標：把名額平分給大家；上限低的拿自己的上限，填了下限的至少拿到下限
  function targets(dates, members, balanceBackup) {
    const caps = members.map(m => (m.backup && !balanceBackup ? 0 : limit(dates, m)));
    const floors = members.map((m, i) => (m.want && m.want.min != null ? Math.min(m.want.min, caps[i]) : 0));
    const slots = Math.min(dates.length * 3, caps.reduce((a, b) => a + b, 0));
    const at = x => caps.reduce((a, c, i) => a + Math.max(floors[i], Math.min(c, x)), 0);
    let lo = 0, hi = dates.length;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (at(mid) < slots) lo = mid; else hi = mid;
    }
    return caps.map((c, i) => Math.max(floors[i], Math.min(c, hi)));
  }

  // dates: 排序好的日期；locked: { date: [id] } 這些週原封不動；before: 本季前一週服事的人
  // pinned: { date: [id] } 預先指定的人，一定保留，其餘名額照常自動排
  // extra: { date: [id] } 同一天在做其他服事（講員、樂器…）的人：當天不排，前後週也盡量不排
  function generate({ dates, members: raw, locked = {}, pinned = {}, extra = {}, backupAtLeastOnce = true, before = [], seed = 1, iterations = 120000 }) {
    const members = raw.map(m => (m.pass ? { ...m, dates: [] } : m));
    const n = members.length, weeks = dates.length;
    const index = new Map(members.map((m, i) => [m.id, i]));
    const busy = dates.map(d => new Set((extra[d] || []).map(id => index.get(id)).filter(i => i !== undefined)));
    const avail = dates.map((d, w) => members.map((m, i) => (m.dates.includes(d) && !busy[w].has(i) ? i : -1)).filter(i => i >= 0));
    // 與上一週是否真的相隔 7 天（第一週與 before 視為相鄰）
    const adj = dates.map((d, w) => (w === 0 ? true : gapDays(dates[w - 1], d) === 7));
    // 其他服事在前後一週的人
    const nearExtra = dates.map((d, w) => new Set([...(w > 0 && adj[w] ? busy[w - 1] : []), ...(w + 1 < weeks && adj[w + 1] ? busy[w + 1] : [])]));
    const isLocked = dates.map(d => Object.prototype.hasOwnProperty.call(locked, d));
    const fixed = dates.map(d => (pinned[d] || []).map(id => index.get(id)).filter(i => i !== undefined));
    const start = () => dates.map((d, w) => isLocked[w] ? locked[d].map(id => index.get(id)).filter(i => i !== undefined) : fixed[w].slice());
    const free = dates.map((_, w) => w).filter(w => !isLocked[w] && avail[w].length);
    const cap = members.map(m => limit(dates, m));
    const goal = targets(dates, members, backupAtLeastOnce);
    const active = members.filter(m => m.dates.some(d => dates.includes(d)));
    const mean = active.length ? active.reduce((a, m) => a + lv(m), 0) / active.length : 3;
    // 同週設定：need = 我一定要和對方同週；prefer = 盡量同週（兩邊都算）
    const needs = members.map(() => []), likes = members.map(() => []);
    members.forEach((m, i) => Object.entries(m.with || {}).forEach(([id, kind]) => {
      const j = index.get(id);
      if (j === undefined) return;
      if (kind === 'need') needs[i].push(j);
      else { likes[i].push(j); likes[j].push(i); }
    }));

    function weekCost(s, w) {
      let c = 0;
      const team = s[w];
      if (!isLocked[w]) {
        if (team.length < MIN) c += W.short * (MIN - team.length);
        if (team.length < TARGET) c += W.third * (TARGET - Math.max(team.length, MIN));
      }
      const known = team.map(i => members[i].gender).filter(Boolean);
      if (team.length >= 2 && known.length === team.length && known.every(g => g === known[0])) c += W.sameGender;
      if (team.length) {
        const sum = team.reduce((a, i) => a + lv(members[i]), 0);
        c += W.level * (sum - mean * team.length) ** 2;
        if (team.some(i => lv(members[i]) === 1) && !team.some(i => lv(members[i]) >= 3)) c += W.mentor;
      }
      team.forEach(i => {
        needs[i].forEach(j => { if (!team.includes(j)) c += W.need; });
        likes[i].forEach(j => { if (!team.includes(j) && avail[w].includes(j)) c += W.prefer; });
      });
      return c;
    }
    function memberCost(s, i) {
      const m = members[i];
      let c = 0, count = 0, prev = before.includes(m.id);
      for (let w = 0; w < weeks; w++) {
        const on = s[w].includes(i);
        if (on) {
          count++;
          if (prev && adj[w]) c += W.consecutive;
          if (nearExtra[w].has(i)) c += W.consecutive;
        }
        prev = on;
      }
      const onlyWhenShort = m.backup && !backupAtLeastOnce;
      const w = m.want || {};
      const noServe = w.max === 0;
      if (count === 0 && !onlyWhenShort && !noServe && m.dates.some(d => dates.includes(d))) c += W.never;
      if (w.max != null) c += W.over * Math.max(0, count - w.max);
      if (w.min != null && count > 0) c += W.under * Math.max(0, Math.min(w.min, cap[i]) - count);
      if (onlyWhenShort) c += W.backupUse * count + 20 * count * count;
      else {
        c += W.fair * (count - goal[i]) ** 2 + W.full * Math.max(0, count - cap[i]);
        if (m.backup) c += W.backupTie * count;
      }
      return c;
    }

    let best = null, bestCost = Infinity;
    const restarts = 4;
    for (let r = 0; r < restarts; r++) {
      const rand = rng(seed * 1009 + r);
      const pick = a => a[Math.floor(rand() * a.length)];
      const s = start();
      const wc = s.map((_, w) => weekCost(s, w));
      const mc = members.map((_, i) => memberCost(s, i));
      let cost = wc.reduce((a, b) => a + b, 0) + mc.reduce((a, b) => a + b, 0);
      const per = Math.floor(iterations / restarts);

      for (let it = 0; it < per && free.length; it++) {
        const temp = 800 * Math.pow(0.002, it / per);
        const w = pick(free);
        const changes = [[w, s[w].slice()]];
        const touched = new Set();
        const kind = rand();
        const outside = avail[w].filter(i => !s[w].includes(i));
        if (kind < 0.3) {                                   // 加人
          if (s[w].length >= TARGET || !outside.length) continue;
          const i = pick(outside); s[w].push(i); touched.add(i);
        } else if (kind < 0.4) {                            // 移除
          if (!s[w].length) continue;
          const k = Math.floor(rand() * s[w].length);
          if (fixed[w].includes(s[w][k])) continue;
          touched.add(s[w][k]); s[w].splice(k, 1);
        } else if (kind < 0.75) {                           // 換人
          if (!s[w].length || !outside.length) continue;
          const k = Math.floor(rand() * s[w].length), i = pick(outside);
          if (fixed[w].includes(s[w][k])) continue;
          touched.add(s[w][k]).add(i); s[w][k] = i;
        } else {                                            // 兩週互換
          const v = pick(free);
          if (v === w || !s[w].length || !s[v].length) continue;
          const a = Math.floor(rand() * s[w].length), b = Math.floor(rand() * s[v].length);
          const x = s[w][a], y = s[v][b];
          if (x === y || fixed[w].includes(x) || fixed[v].includes(y) || s[w].includes(y) || s[v].includes(x) || !avail[w].includes(y) || !avail[v].includes(x)) continue;
          changes.push([v, s[v].slice()]);
          s[w][a] = y; s[v][b] = x; touched.add(x).add(y);
        }
        let delta = 0;
        const newW = changes.map(([v]) => weekCost(s, v));
        changes.forEach(([v], k) => { delta += newW[k] - wc[v]; });
        const newM = [...touched].map(i => [i, memberCost(s, i)]);
        newM.forEach(([i, c]) => { delta += c - mc[i]; });
        if (delta <= 0 || rand() < Math.exp(-delta / temp)) {
          cost += delta;
          changes.forEach(([v], k) => { wc[v] = newW[k]; });
          newM.forEach(([i, c]) => { mc[i] = c; });
        } else {
          changes.forEach(([v, old]) => { s[v] = old; });
        }
        if (cost < bestCost) { bestCost = cost; best = s.map(t => t.slice()); }
      }
      if (cost < bestCost) { bestCost = cost; best = s.map(t => t.slice()); }
    }

    if (!best) best = start();
    const out = {};
    dates.forEach((d, w) => { out[d] = isLocked[w] ? locked[d].slice() : best[w].map(i => members[i].id); });
    return out;
  }

  function countServices(schedule, dates) {
    const c = {};
    dates.forEach(d => (schedule[d] || []).forEach(id => { c[id] = (c[id] || 0) + 1; }));
    return c;
  }

  // 與最近一次服事（前或後，不含本週，含其他服事）相隔幾週
  function distance(schedule, dates, w, id, before = [], extra = {}) {
    let best = Infinity;
    const me = dates[w];
    const see = d => {
      const k = Math.round(Math.abs(gapDays(d, me)) / 7);
      if (k >= 1 && k < best) best = k;
    };
    dates.forEach(d => { if (d !== me && ((schedule[d] || []).includes(id) || (extra[d] || []).includes(id))) see(d); });
    if (before.includes(id)) see(shiftDay(dates[0], -7));
    return best;
  }

  // 備用名單：該日有填可以且未排到。順序：少數性別 > 越久沒服事 > 本季次數少
  function substitutes(schedule, dates, members, date, before = [], extra = {}) {
    const w = dates.indexOf(date);
    const team = schedule[date] || [];
    const g = { M: 0, F: 0 };
    team.forEach(id => { const m = members.find(x => x.id === id); if (m && g[m.gender] !== undefined) g[m.gender]++; });
    const minority = g.M < g.F ? 'M' : g.F < g.M ? 'F' : null;
    const count = countServices(schedule, dates);
    return members
      .filter(m => !m.pass && m.dates.includes(date) && !team.includes(m.id) && !(extra[date] || []).includes(m.id))
      .map(m => ({ member: m, minority: m.gender === minority, distance: distance(schedule, dates, w, m.id, before, extra), count: count[m.id] || 0 }))
      .sort((a, b) => (b.minority - a.minority)
        || (a.distance === b.distance ? 0 : b.distance > a.distance ? 1 : -1)
        || (a.count - b.count)
        || a.member.name.localeCompare(b.member.name, 'zh-Hant'));
  }

  function weekWarnings(schedule, dates, members, date, before = [], extra = {}) {
    const w = dates.indexOf(date);
    const ids = schedule[date] || [];
    const team = ids.map(id => members.find(m => m.id === id)).filter(Boolean);
    const out = [];
    if (team.length < MIN) out.push(team.length ? '只有 1 人' : '沒有人');
    const known = team.map(m => m.gender).filter(Boolean);
    if (team.length >= 2 && known.length === team.length && known.every(x => x === known[0])) out.push(known[0] === 'M' ? '全部是男生' : '全部是女生');
    if (team.some(m => lv(m) === 1) && !team.some(m => lv(m) >= 3)) out.push('有 1 分新手，但同週沒有 3 分以上的人帶');
    const prevDate = w > 0 && gapDays(dates[w - 1], date) === 7 ? dates[w - 1] : null;
    const nextDate = w + 1 < dates.length && gapDays(date, dates[w + 1]) === 7 ? dates[w + 1] : null;
    team.forEach(m => {
      if (m.pass) out.push(m.name + ' 這季先 pass');
      else if (!m.dates.includes(date)) out.push(m.name + ' 表單填這天不行');
      if ((w === 0 ? before : prevDate ? schedule[prevDate] || [] : []).includes(m.id)) out.push(m.name + ' 連續兩週');
      if ((extra[date] || []).includes(m.id)) out.push(m.name + ' 這天已有其他服事');
      else if ((prevDate && (extra[prevDate] || []).includes(m.id)) || (nextDate && (extra[nextDate] || []).includes(m.id))) out.push(m.name + ' 鄰週有其他服事');
      Object.entries(m.with || {}).forEach(([id, kind]) => {
        const o = members.find(x => x.id === id);
        if (kind === 'need' && o && !ids.includes(id)) out.push(m.name + ' 要和 ' + o.name + ' 同週');
      });
    });
    return out;
  }

  const api = { limit, generate, substitutes, weekWarnings, countServices, distance };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Scheduler = api;
})(this);
