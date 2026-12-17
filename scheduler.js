// 排班核心：不碰畫面，瀏覽器與 Node 測試共用。
// member: { id, name, gender: 'M'|'F', backup: boolean, dates: ['2027-01-03', ...] }
(function (root) {
  const W = {
    short: 10000,      // 每少一人（低於最少人數 2 人）
    never: 4000,       // 整季沒排到
    sameGender: 1500,  // 整週同一性別
    consecutive: 600,  // 同一人連兩週
    full: 450,         // 超過個人上限（可服事天數的約七成）
    third: 300,        // 沒湊到 3 人
    fair: 250,         // 偏離平均次數（平方）
    backupTie: 10,     // 條件相同時，正式同工優先
    backupUse: 200     // 「缺人才用補位」模式下動用一次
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

  // 一個人合理的次數上限：只有 1、2 天就都可以排；天數多的不全排，也不算連週排法
  function limit(dates, m) {
    let days = 0, apart = 0, last = -2;
    dates.forEach((d, w) => {
      if (!m.dates.includes(d)) return;
      days++;
      if (w - last > 1) { apart++; last = w; }
    });
    return days <= 2 ? days : Math.min(apart, Math.ceil(days * 0.7));
  }

  // 平均目標：把名額平分給大家，上限低的人拿到自己的上限，剩下的再分給其他人
  function targets(dates, members, balanceBackup) {
    const caps = members.map(m => (m.backup && !balanceBackup ? 0 : limit(dates, m)));
    const slots = Math.min(dates.length * 3, caps.reduce((a, b) => a + b, 0));
    let lo = 0, hi = dates.length;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (caps.reduce((a, c) => a + Math.min(c, mid), 0) < slots) lo = mid; else hi = mid;
    }
    return caps.map(c => Math.min(c, hi));
  }

  // dates: 排序好的日期；locked: { date: [id] } 這些週原封不動；before: 本季前一週服事的人
  // pinned: { date: [id] } 預先指定的人，一定保留，其餘名額照常自動排
  function generate({ dates, members, locked = {}, pinned = {}, backupAtLeastOnce = true, before = [], seed = 1, iterations = 120000 }) {
    const n = members.length, weeks = dates.length;
    const index = new Map(members.map((m, i) => [m.id, i]));
    const avail = dates.map(d => members.map((m, i) => (m.dates.includes(d) ? i : -1)).filter(i => i >= 0));
    const isLocked = dates.map(d => Object.prototype.hasOwnProperty.call(locked, d));
    const fixed = dates.map(d => (pinned[d] || []).map(id => index.get(id)).filter(i => i !== undefined));
    const start = () => dates.map((d, w) => isLocked[w] ? locked[d].map(id => index.get(id)).filter(i => i !== undefined) : fixed[w].slice());
    const free = dates.map((_, w) => w).filter(w => !isLocked[w] && avail[w].length);
    const cap = members.map(m => limit(dates, m));
    const goal = targets(dates, members, backupAtLeastOnce);

    function weekCost(s, w) {
      let c = 0;
      const t = s[w];
      if (!isLocked[w]) {
        if (t.length < MIN) c += W.short * (MIN - t.length);
        if (t.length < TARGET) c += W.third * (TARGET - Math.max(t.length, MIN));
      }
      if (t.length >= 2 && t.every(i => members[i].gender === members[t[0]].gender)) c += W.sameGender;
      return c;
    }
    function memberCost(s, i) {
      const m = members[i];
      let c = 0, count = 0, prev = before.includes(m.id);
      for (let w = 0; w < weeks; w++) {
        const on = s[w].includes(i);
        if (on) { count++; if (prev) c += W.consecutive; }
        prev = on;
      }
      const onlyWhenShort = m.backup && !backupAtLeastOnce;
      if (count === 0 && !onlyWhenShort && m.dates.some(d => dates.includes(d))) c += W.never;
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

  // 與最近一次服事（前或後，不含本週）相隔幾週
  function distance(schedule, dates, w, id, before = []) {
    for (let k = 1; k < dates.length; k++) {
      if (w - k === -1 && before.includes(id)) return k;
      if ((schedule[dates[w - k]] || []).includes(id) || (schedule[dates[w + k]] || []).includes(id)) return k;
    }
    return Infinity;
  }

  // 備用名單：該日有填可以且未排到。順序：少數性別 > 越久沒服事 > 本季次數少
  function substitutes(schedule, dates, members, date, before = []) {
    const w = dates.indexOf(date);
    const team = schedule[date] || [];
    const g = { M: 0, F: 0 };
    team.forEach(id => { const m = members.find(x => x.id === id); if (m) g[m.gender]++; });
    const minority = g.M < g.F ? 'M' : g.F < g.M ? 'F' : null;
    const count = countServices(schedule, dates);
    return members
      .filter(m => m.dates.includes(date) && !team.includes(m.id))
      .map(m => ({ member: m, minority: m.gender === minority, distance: distance(schedule, dates, w, m.id, before), count: count[m.id] || 0 }))
      .sort((a, b) => (b.minority - a.minority)
        || (a.distance === b.distance ? 0 : b.distance > a.distance ? 1 : -1)
        || (a.count - b.count)
        || a.member.name.localeCompare(b.member.name, 'zh-Hant'));
  }

  function weekWarnings(schedule, dates, members, date, before = []) {
    const w = dates.indexOf(date);
    const team = (schedule[date] || []).map(id => members.find(m => m.id === id)).filter(Boolean);
    const out = [];
    if (team.length < MIN) out.push(team.length ? '只有 1 人' : '沒有人');
    if (team.length >= 2 && team.every(m => m.gender === team[0].gender)) out.push(team[0].gender === 'M' ? '全部是男生' : '全部是女生');
    team.forEach(m => {
      if (!m.dates.includes(date)) out.push(m.name + ' 表單填這天不行');
      if ((w ? schedule[dates[w - 1]] || [] : before).includes(m.id)) out.push(m.name + ' 連續兩週');
    });
    return out;
  }

  const api = { limit, generate, substitutes, weekWarnings, countServices, distance };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Scheduler = api;
})(this);
