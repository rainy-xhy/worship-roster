const KEY = 'worship-roster-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const G = { M: '男', F: '女' };

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const md = s => { const d = fromIso(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const shift = (s, days) => { const d = fromIso(s); d.setDate(d.getDate() + days); return iso(d); };

function saturdays(start, end) {
  const out = [], d = fromIso(start), last = fromIso(end);
  d.setDate(d.getDate() + (6 - d.getDay() + 7) % 7); // 青崇在星期六
  while (d <= last && out.length < 60) { out.push(iso(d)); d.setDate(d.getDate() + 7); }
  return out;
}

function defaultState() {
  const now = new Date();
  const q = Math.floor(now.getMonth() / 3) + 1; // 下一季
  const start = iso(new Date(now.getFullYear(), q * 3, 1));
  const end = iso(new Date(now.getFullYear(), q * 3 + 3, 0));
  // schedule 是本季；history 是以前各季
  return { start, end, dates: saturdays(start, end), members: [], schedule: {}, history: {}, locked: {}, pinned: {}, events: {}, generated: false, day: 6, backupOnce: true, seed: 1 };
}

let state = defaultState();
// 舊版資料是以週日排的，整批往前一天改成週六
function upgrade(saved) {
  if (saved.day !== 6) {
    const move = d => fromIso(d).getDay() === 0 ? shift(d, -1) : d;
    const moveKeys = o => Object.fromEntries(Object.entries(o || {}).map(([d, v]) => [move(d), v]));
    saved.dates = (saved.dates || []).map(move);
    ['schedule', 'history', 'locked'].forEach(k => { saved[k] = moveKeys(saved[k]); });
    (saved.members || []).forEach(m => { m.dates = m.dates.map(move); });
    saved.generated = Object.values(saved.schedule).some(t => t.length);
    saved.day = 6;
  }
  return Object.assign(defaultState(), saved);
}
try { const saved = JSON.parse(localStorage.getItem(KEY)); if (saved) state = upgrade(saved); } catch (e) { console.error(e); }
let tab = state.members.length ? 'table' : 'data';
let importRows = null;
let importFile = '';
let preset = null;
let animate = true;
let query = '';
let draft = null;

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { alert('儲存失敗，請先到「設定」匯出備份。'); }
}
const member = id => state.members.find(m => m.id === id);
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const isPinned = (d, id) => (state.pinned[d] || []).includes(id);
const before = () => state.dates.length ? state.history[shift(state.dates[0], -7)] || [] : [];
const subsFor = d => Scheduler.substitutes(state.schedule, state.dates, state.members, d, before());

// 一個人的所有服事日期（歷史＋本季），由舊到新
function servedDates(id) {
  return Object.entries({ ...state.history, ...state.schedule })
    .filter(([, team]) => team.includes(id)).map(([d]) => d).sort();
}
function tally(m) {
  const all = servedDates(m.id), year = state.start.slice(0, 4);
  return {
    season: all.filter(d => state.dates.includes(d)).length,
    year: all.filter(d => d.startsWith(year)).length,
    total: all.length + (m.base || 0),
    all
  };
}

const ICONS = {
  table: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c.5-4 3-6 6-6s5.500 2 6 6M16 5a3.500 3.500 0 010 6.500M17.500 14.500c2 .8 3.200 2.700 3.500 5.500"/>',
  data: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.500"/><circle cx="8" cy="17" r="2.500"/>'
};

function render() {
  $('#nav').innerHTML = [['table', '服事表'], ['people', '人員'], ['data', '設定']]
    .map(([k, t]) => `<button data-act="tab" data-v="${k}" class="${tab === k ? 'on' : ''}"><svg viewBox="0 0 24 24">${ICONS[k]}</svg>${t}</button>`).join('');
  $('#main').className = animate ? 'enter' : '';
  animate = false;
  $('#main').innerHTML = { table: viewTable, people: viewPeople, data: viewData }[tab]() + FOOTER;
}

const head = (title, sub) => `<header><div><small>青崇敬拜團</small><h1>${title}</h1><p>${sub}</p></div><span class="pals">${Art.pals()}</span></header>`;
const FOOTER = '<footer><span>新竹靈糧堂</span><span>青崇敬拜團專用</span></footer>';
const season = () => state.dates.length ? `${state.start.slice(0, 4)} 年 ${md(state.dates[0])} – ${md(state.dates[state.dates.length - 1])}・${state.dates.length} 週` : '尚未設定日期';
const avatar = m => `<span class="avatar ${m.gender}">${esc([...m.name].slice(-1)[0] || '?')}</span>`;

function viewTable() {
  let h = head('vocal 服事表', season());
  if (!state.members.length) return h + `<div class="card"><h2>還沒有人員</h2>
    <p class="sub">可以先載入示範資料試用，或到「設定」匯入表單回覆。</p>
    <button class="btn primary" data-act="demo">載入示範資料</button>
    <button class="btn" data-act="tab" data-v="data">匯入表單回覆</button></div>`;

  h += `<div class="card"><div class="row">
    <button class="btn primary grow" data-act="generate">${state.generated ? '重新排班' : '開始排班'}</button>
    ${state.generated ? '<button class="btn grow" data-act="share">分享</button>' : ''}</div>
    <button class="btn stack" data-act="preset">提前設定服事表</button>
    <div class="sub stack">指定的人排班時一定保留；鎖定的週次整週不變。點人名可換人。</div></div>`;

  const count = Scheduler.countServices(state.schedule, state.dates);
  const max = Math.max(1, ...Object.values(count));
  const zero = state.members.filter(m => !count[m.id]);
  if (state.generated) h += `<div class="card"><details><summary style="padding:0">本季次數統計 ▾</summary>${[...state.members]
    .sort((a, b) => (count[b.id] || 0) - (count[a.id] || 0))
    .map(m => `<div class="bar"><span class="n">${esc(m.name)}</span><span class="track"><span class="fill" style="width:${(count[m.id] || 0) / max * 100}%"></span></span><b>${count[m.id] || 0}</b></div>`).join('')}</details>
    ${zero.length ? `<div class="warn">還沒排到：${zero.map(m => esc(m.name) + (m.dates.some(d => state.dates.includes(d)) ? (m.backup ? '（補位）' : '') : '（沒有可服事日期）')).join('、')}</div>` : ''}</div>`;

  const today = iso(new Date());
  const next = state.dates.find(d => d >= today);
  state.dates.forEach(d => {
    const team = (state.schedule[d] || []).map(member).filter(Boolean);
    const warns = Scheduler.weekWarnings(state.schedule, state.dates, state.members, d, before());
    const subs = subsFor(d);
    const pill = (s, i) => `<button class="pill" data-act="useSub" data-date="${d}" data-id="${s.member.id}"><i class="${s.member.gender}">${i + 1}</i>${esc(s.member.name)}${s.member.backup ? ' <span class="sub">補</span>' : ''}${s.distance === 1 ? ' <span class="sub">連週</span>' : ''}</button>`;
    h += `<div class="card week ${d === next ? 'next' : ''}">
      <div class="week-head"><span class="cal"><i>${fromIso(d).getMonth() + 1} 月</i><b>${fromIso(d).getDate()}</b></span>
      <div class="grow"><span class="sub">週六青崇${d === next ? '・下一場' : ''}</span>${state.events[d] ? `<br><span class="event">${esc(state.events[d])}</span>` : ''}</div>
      <button class="mini ${state.locked[d] ? 'on' : ''}" data-act="lock" data-date="${d}">${state.locked[d] ? '已鎖定' : '鎖定'}</button></div>
      ${team.map(m => `<button class="member" data-act="edit" data-date="${d}" data-id="${m.id}">${avatar(m)}
        <span class="grow"><span class="name">${esc(m.name)}</span><br><span class="sub">${G[m.gender]}${m.group ? '・' + esc(m.group) : ''}${m.backup ? '・補位' : ''}${isPinned(d, m.id) ? ' <span class="pin">指定</span>' : ''}</span></span><span class="go">換人</span></button>`).join('')}
      <button class="add" data-act="edit" data-date="${d}">＋ 加人</button>
      ${warns.length && (state.generated || team.length) ? `<div class="warn">${warns.filter(w => state.generated || !/只有 1 人|沒有人|全部是/.test(w)).map(esc).join('；') || '排班時會自動補滿'}</div>` : ''}
      <div class="subs" ${state.generated ? '' : 'hidden'}><div class="sub" style="margin-bottom:8px">備用（依適合順序）</div>
      <div class="row wrap">${subs.slice(0, 3).map(pill).join('') || '<span class="sub">沒有其他人填這天可以</span>'}</div>
      ${subs.length > 3 ? `<details><summary>其他 ${subs.length - 3} 位 ▾</summary><div class="row wrap">${subs.slice(3).map((s, i) => pill(s, i + 3)).join('')}</div></details>` : ''}</div>
    </div>`;
  });
  return h;
}

function peopleList() {
  const groups = new Map();
  state.members
    .filter(m => (m.name + (m.group || '')).toLowerCase().includes(query.toLowerCase()))
    .forEach(m => { const g = m.group || '未分組'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(m); });
  return [...groups].sort((a, b) => a[0].localeCompare(b[0], 'zh-Hant')).map(([g, list]) =>
    `<h3>${esc(g)}（${list.length}）</h3><div class="card" style="padding:6px 16px">${list.map(m => {
      const t = tally(m);
      return `<button class="member" data-act="person" data-id="${m.id}">${avatar(m)}
        <span class="grow"><span class="name">${esc(m.name)}</span> ${m.backup ? '<span class="tag">補位</span>' : ''} ${m.note ? '<span class="tag">有注意事項</span>' : ''}
        <br><span class="sub">本季 ${t.season}・${state.start.slice(0, 4)} 年 ${t.year}・總計 ${t.total}</span></span><span class="go">›</span></button>`;
    }).join('')}</div>`).join('') || '<div class="card sub">沒有符合的人</div>';
}

function viewPeople() {
  return head('人員', `共 ${state.members.length} 人`) + `
    <div class="row" style="margin-bottom:4px"><input class="grow" id="search" type="search" placeholder="搜尋姓名或小組" value="${esc(query)}">
    <button class="btn primary" style="width:auto" data-act="person">＋ 新增</button></div>
    <div id="list">${peopleList()}</div>`;
}

function viewData() {
  let h = head('設定', '日期、匯入與備份') + `
  <div class="card"><h2>本季青崇（週六）</h2>
    <label>開始</label><input type="date" id="start" value="${state.start}">
    <label>結束</label><input type="date" id="end" value="${state.end}">
    <button class="btn stack" data-act="setSeason">套用日期</button>
    <p class="sub">點日期可刪除那一週。換季時，舊的服事表會自動存進歷史紀錄。</p>
    <div class="days">${state.dates.map(d => `<button data-act="removeDate" data-date="${d}">${md(d)}</button>`).join('')}</div>
    <button class="btn" data-act="copyDates">複製日期（貼到 Google 表單）</button></div>

  <div class="card"><h2>給大家填的表單</h2>
    <p class="sub">季末傳給團員，勾選下一季哪些週六可以服事。</p>
    <label>下一季開始</label><input type="date" id="fstart" value="${nextSeason().start}">
    <label>下一季結束</label><input type="date" id="fend" value="${nextSeason().end}">
    <button class="btn green stack" data-act="formShare">傳表單連結到 LINE</button>
    <button class="btn" data-act="formCopy">複製表單連結</button>
    <button class="btn" data-act="formPreview">預覽表單</button></div>

  <div class="card"><h2>收回覆</h2>
    <p class="sub">在 LINE 把大家傳回來的訊息複製（可以一次多選），整段貼在這裡。</p>
    <textarea id="replies" placeholder="【青崇服事回覆】……"></textarea>
    <button class="btn primary stack" data-act="importReplies">匯入回覆</button></div>

  <div class="card"><h2>用 Google 表單或 CSV 匯入</h2>
    <details><summary style="padding-top:0">Google 表單怎麼出題 ▾</summary><p class="sub">
      ① 姓名（簡答）<br>② 性別（單選：男／女）<br>③ 可以服事的日期（核取方塊，選項用「複製日期」貼上）<br>
      ④ 服事方式（單選：一般服事／只補位）<br>⑤ 小組、注意事項（簡答，選填）<br>
      填完後開啟回覆試算表，連標題列全選複製，貼到下面。</p></details>
    <label class="btn primary file">選擇 CSV 檔<input type="file" id="csv" accept=".csv,.tsv,.txt"></label>
    <div class="filename">${importFile ? `已選擇：<b>${esc(importFile)}</b>` : '<span class="sub">尚未選擇檔案</span>'}</div>
    <details><summary>或直接貼上試算表內容 ▾</summary>
    <textarea id="paste" placeholder="把試算表內容（含標題列）貼在這裡"></textarea>
    <button class="btn stack" data-act="readPaste">讀取貼上的內容</button></details>`;
  if (importRows) {
    const cols = Importer.guessColumns(importRows[0]);
    const select = (k, label, optional) => `<label>${label}</label><select id="col-${k}">
      <option value="-1">${optional ? '（沒有這欄）' : '請選擇'}</option>
      ${importRows[0].map((t, i) => `<option value="${i}" ${cols[k] === i ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    const ready = cols.name >= 0 && cols.gender >= 0 && cols.dates >= 0;
    const names = ready ? importRows.slice(1).map(r => (r[cols.name] || '').trim()).filter(Boolean) : [];
    h += `<div class="${ready ? 'ok' : 'warn'}">${ready ? `讀到 ${names.length} 筆回覆：${esc(names.join('、'))}<br><b>按下面的「匯入」才會加進名單。</b>` : '認不出欄位，請手動選擇姓名、性別、日期欄'}</div>
      <details ${ready ? '' : 'open'}><summary>欄位對應 ▾</summary>
      ${select('name', '姓名欄')}${select('gender', '性別欄')}${select('dates', '可服事日期欄')}${select('mode', '補位欄', true)}${select('group', '小組欄', true)}${select('note', '注意事項欄', true)}</details>
      <button class="btn primary stack" id="confirm-import" data-act="doImport">匯入</button>`;
  }
  return h + `</div>
  <div class="card"><h2>補位的人怎麼排</h2>
    <div class="seg"><button data-act="backupOnce" data-v="1" class="${state.backupOnce ? 'on' : ''}">跟大家平均</button>
    <button data-act="backupOnce" data-v="" class="${state.backupOnce ? '' : 'on'}">缺人才用補位</button></div></div>
  <div class="card"><h2>資料</h2><p class="sub">資料只存在這支手機，建議每季排完備份一次。</p>
    <button class="btn" data-act="demo">載入示範資料</button>
    <button class="btn" data-act="backup">匯出備份檔</button>
    <label class="btn file stack">還原備份<input type="file" id="restore" accept=".json"></label>
    <button class="btn danger stack" data-act="reset">清除全部資料</button></div>`;
}

// 早於新開始日的存進歷史；落在新範圍內的歷史拿回來
function applySeason(start, end) {
  const dates = saturdays(start, end);
  const all = { ...state.history, ...state.schedule };
  state.schedule = {}; state.history = {};
  Object.entries(all).forEach(([d, team]) => {
    if (d < start) state.history[d] = team;
    else if (dates.includes(d)) state.schedule[d] = team;
  });
  [state.locked, state.pinned, state.events].forEach(o => Object.keys(o).forEach(d => { if (!dates.includes(d)) delete o[d]; }));
  state.generated = state.generated && Object.values(state.schedule).some(t => t.length);
  Object.assign(state, { start, end, dates });
}

// 目前本季的下一季
function nextSeason() {
  const d = fromIso(state.end);
  d.setDate(d.getDate() + 1);
  return { start: iso(d), end: iso(new Date(d.getFullYear(), d.getMonth() + 3, d.getDate() - 1)) };
}

function formUrl() {
  const dates = saturdays($('#fstart').value || nextSeason().start, $('#fend').value || nextSeason().end);
  if (!dates.length) { alert('日期範圍不正確'); return null; }
  const base = location.hostname.endsWith('github.io') ? new URL('form.html', location.href).href.split('#')[0]
    : 'https://rainy-xhy.github.io/worship-roster/form.html';
  return { dates, hash: '#d=' + dates.map(d => d.replace(/-/g, '')).join('.'), get url() { return base + this.hash; } };
}
const invite = url => `平安！請填下一季青崇 vocal 可以服事的時間，填完記得按「用 LINE 傳送」回傳給我 🙏\n${url}`;

function openSheet(title, html, action = '') {
  const s = $('#sheet');
  s.innerHTML = `<div class="sheet-head"><h2>${title}</h2>${action}<button class="mini" data-act="close">關閉</button></div>${html}`;
  if (!s.open) s.showModal();
  s.scrollTop = 0;
}
const closeSheet = () => $('#sheet').close();

function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  document.body.append(t);
  setTimeout(() => t.remove(), 1800);
}

function editSlot(date, oldId) {
  const team = state.schedule[date] || [];
  const others = state.members.filter(m => !team.includes(m.id) && !m.dates.includes(date));
  const option = (m, info) => `<button class="member" data-act="assign" data-date="${date}" data-old="${oldId || ''}" data-id="${m.id}">${avatar(m)}
    <span class="grow"><span class="name">${esc(m.name)}</span><br><span class="sub">${info}</span></span></button>`;
  openSheet(`${md(date)}　${oldId ? '換掉 ' + esc(member(oldId).name) : '加人'}`, `
    ${oldId && member(oldId).note ? `<div class="warn">${esc(member(oldId).name)}：${esc(member(oldId).note)}</div>` : ''}
    ${subsFor(date).map(s => option(s.member, `本季 ${s.count} 次${s.distance === 1 ? '・鄰週有服事' : ''}${s.member.note ? '・' + esc(s.member.note) : ''}`)).join('') || '<p class="sub">沒有其他人填這天可以</p>'}
    ${others.length ? `<details><summary>表單填這天不行的人 ▾</summary>${others.map(m => option(m, '這天不行')).join('')}</details>` : ''}
    ${oldId ? `<button class="btn stack" data-act="togglePin" data-date="${date}" data-id="${oldId}">${isPinned(date, oldId) ? '取消指定' : '指定（重排時保留）'}</button>` : ''}
    ${oldId ? `<button class="btn danger stack" data-act="remove" data-date="${date}" data-id="${oldId}">移除（不換人）</button>` : ''}`);
}

function openPreset(date, scroll = 0) {
  preset = { date, ids: (state.pinned[date] || []).slice(), only: !!state.locked[date] };
  const near = [shift(date, -7), shift(date, 7)];
  openSheet('提前設定服事表', `
    <label>哪一週</label><div class="days">${state.dates.map(d => `<button class="${d === date ? 'on' : ''}" data-act="presetWeek" data-date="${d}">${md(d)}${(state.pinned[d] || []).length ? '・指' : ''}</button>`).join('')}</div>
    <label>活動名稱（選填）</label><input id="pevent" value="${esc(state.events[date] || '')}" placeholder="例如：聖誕特會" autocomplete="off">
    <label>${md(date)} 指定誰服事</label>
    <div class="pick">${state.members.map(m => {
      const notes = [!m.dates.includes(date) ? '表單填不行' : '', near.some(d => (state.schedule[d] || []).includes(m.id)) ? '鄰週有服事' : ''].filter(Boolean).join('・');
      return `<button class="${preset.ids.includes(m.id) ? 'on' : ''}" data-act="presetPick" data-id="${m.id}">${avatar(m)}<span>${esc(m.name)}<span class="sub">${notes || '可以服事'}</span></span></button>`;
    }).join('')}</div>
    <label>其餘名額</label><div class="seg">
      <button data-act="presetOnly" data-v="" class="${preset.only ? '' : 'on'}">自動補滿</button>
      <button data-act="presetOnly" data-v="1" class="${preset.only ? 'on' : ''}">就這些人</button></div>
    <button class="btn primary stack" data-act="presetSave">儲存這一週</button>`);
  $('#sheet').scrollTop = scroll;
}

function editPerson() {
  const exists = member(draft.id);
  const t = tally(draft);
  const byYear = {};
  t.all.forEach(d => { (byYear[d.slice(0, 4)] ||= []).push(md(d)); });
  const seg = (field, options) => `<div class="seg">${options.map(([v, label]) =>
    `<button data-act="choose" data-field="${field}" data-v="${v}" class="${String(draft[field]) === v ? 'on' : ''}">${label}</button>`).join('')}</div>`;
  const groups = [...new Set(state.members.map(m => m.group).filter(Boolean))];
  openSheet(exists ? esc(draft.name) : '新增人員', `
    ${exists ? `<div class="stats"><div class="stat"><b>${t.season}</b><span class="sub">本季</span></div>
      <div class="stat"><b>${t.year}</b><span class="sub">${state.start.slice(0, 4)} 年</span></div>
      <div class="stat"><b>${t.total}</b><span class="sub">歷史總計</span></div></div>` : ''}
    <label>姓名</label><input id="pname" value="${esc(draft.name)}" autocomplete="off">
    <label>性別</label>${seg('gender', [['M', '男'], ['F', '女']])}
    <label>服事方式</label>${seg('backup', [['false', '一般服事'], ['true', '只補位']])}
    <label>所在小組</label><input id="pgroup" value="${esc(draft.group || '')}" list="groups" autocomplete="off">
    <datalist id="groups">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    <label>注意事項</label><textarea id="pnote" placeholder="例如：音域、需要提早拿歌單、固定不能的時段">${esc(draft.note || '')}</textarea>
    <label>可以服事的日期（點一下切換）</label>
    <div class="days">${state.dates.map(d => `<button class="${draft.dates.includes(d) ? 'on' : ''}" data-act="toggleDay" data-date="${d}">${md(d)}</button>`).join('')}</div>
    <div class="row"><button class="mini grow" data-act="allDays" data-v="1">全選</button><button class="mini grow" data-act="allDays" data-v="">全不選</button></div>
    <label>使用本系統以前的累計次數（計入歷史總計）</label><input id="pbase" type="number" inputmode="numeric" min="0" value="${draft.base || 0}">
    ${t.all.length ? `<details><summary>服事紀錄（含已排定） ▾</summary>${Object.entries(byYear).reverse().map(([y, list]) => `<p class="sub"><b>${y} 年 ${list.length} 次</b><br>${list.join('、')}</p>`).join('')}</details>` : ''}
    <button class="btn primary stack" data-act="savePerson">儲存</button>
    ${exists ? '<button class="btn danger" data-act="deletePerson">刪除這個人</button>' : ''}`,
    '<button class="mini on" data-act="savePerson">儲存</button>');
}

// 排班動畫：薩摩耶和白鶴繞著大家跑，點一下可跳過
function playShuffle(done) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
  const box = document.createElement('div');
  box.className = 'loading';
  const n = state.members.length;
  const faces = state.members.map((m, i) => { // 葵花排列，讓大家均勻站在星球上
    const r = n > 1 ? Math.sqrt((i + .5) / n) * 36 : 0, a = i * 2.39996;
    return `<span class="${m.gender}" style="left:${50 + r * Math.cos(a)}%;top:${50 + r * Math.sin(a)}%;animation-delay:-${(i % 5) * .17}s">${esc([...m.name].slice(-1)[0])}</span>`;
  }).join('');
  // 順時針繞圈：音符在最前面，薩摩耶追音符，白鶴在後面追薩摩耶（角度愈大愈前面）
  const lap = 1.7;
  const at = deg => `animation-delay:-${((((deg % 360) + 360) % 360) / 360 * lap).toFixed(3)}s`;
  const riders = [[-48, 'crane', Art.flyCrane()], [0, 'dog', Art.runDog()], [46, 'note', '♪'], [78, 'note b', '♫']]
    .map(([deg, kind, html]) => `<div class="runner" style="--lap:${lap}s;${at(deg)}"><div class="rider ${kind}">${html}</div></div>`).join('');
  box.innerHTML = `<div class="world"><div class="planet">${faces}</div>${riders}</div>
    <p>薩摩耶追著音符，白鶴追著薩摩耶<small>排班中…點一下可以跳過</small></p>`;
  document.body.append(box);
  const finish = () => { if (!box.isConnected) return; box.remove(); done(); };
  box.addEventListener('click', finish);
  setTimeout(finish, 3400);
}

function scheduleText() {
  return '青崇敬拜團 vocal 服事表\n' + state.dates.map(d => {
    const names = (state.schedule[d] || []).map(member).filter(Boolean).map(m => m.name);
    const subs = subsFor(d).slice(0, 3).map(s => s.member.name);
    return `\n${md(d)}（六）${state.events[d] ? '・' + state.events[d] : ''}\n服事：${names.join('、') || '（未定）'}\n備用：${subs.join('、') || '無'}`;
  }).join('\n');
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('已複製'); }
  catch (e) { openSheet('長按全選後複製', `<textarea readonly style="height:50vh">${esc(text)}</textarea>`); }
}

const actions = {
  tab: e => { tab = e.v; animate = true; render(); window.scrollTo(0, 0); },
  close: closeSheet,
  formShare() {
    const f = formUrl();
    if (f) location.href = 'https://line.me/R/share?text=' + encodeURIComponent(invite(f.url));
  },
  formCopy() { const f = formUrl(); if (f) copy(invite(f.url)); },
  formPreview() { const f = formUrl(); if (f) window.open('form.html' + f.hash, '_blank'); },
  importReplies() {
    const replies = Importer.parseReplies($('#replies').value);
    if (!replies.length) return alert('沒有找到回覆。請確認貼上的內容包含「【青崇服事回覆】」整則訊息。');
    const latest = replies.reduce((a, b) => (b.start > a.start ? b : a));
    if (!state.dates.includes(latest.start)) {
      if (!confirm(`這批回覆是 ${latest.start} 到 ${latest.end}。要把本季切換過去嗎？（目前的服事表會存進歷史紀錄）`)) return;
      applySeason(latest.start, latest.end);
    }
    clearDemo();
    const problems = [];
    let n = 0;
    replies.forEach(r => {
      if (!state.dates.includes(r.start)) return problems.push(`${r.name}：回覆的是別一季（${r.start} 起），沒有匯入`);
      const person = { name: r.name, backup: r.backup, dates: Importer.parseDates(r.datesText, state.dates).dates };
      if (r.gender) person.gender = r.gender;
      if (r.group) person.group = r.group;
      if (r.note) person.note = r.note;
      const m = state.members.find(x => x.name === r.name);
      if (m) Object.assign(m, person); else state.members.push({ id: newId(), gender: 'M', ...person });
      n++;
    });
    save(); render();
    openSheet(`匯入 ${n} 人`, problems.map(p => `<div class="warn">${esc(p)}</div>`).join('') + `<p class="sub">${replies.map(r => esc(r.name)).join('、')}</p><button class="btn primary stack" data-act="goTable">去服事表排班</button>`);
  },
  goTable() { closeSheet(); actions.tab({ v: 'table' }); },
  demo() {
    if (state.members.length && !confirm('示範資料會取代目前所有人員和服事表。確定？')) return;
    state = defaultState();
    state.members = Demo.members(state.dates);
    const past = [];
    for (let i = 13; i >= 1; i--) past.push(shift(state.dates[0], -7 * i));
    state.history = Demo.history(past, Scheduler);
    save(); tab = 'table'; render(); toast('已載入示範資料');
  },
  generate() {
    if (state.generated) {
      if (!confirm('重新排班會蓋掉沒有鎖定的週次（手動調整會消失，指定的人保留）。確定？')) return;
      state.seed++;
    }
    const locked = {};
    state.dates.forEach(d => { if (state.locked[d]) locked[d] = state.schedule[d] || []; });
    state.schedule = Scheduler.generate({ dates: state.dates, members: state.members, locked, pinned: state.pinned, before: before(), backupAtLeastOnce: state.backupOnce, seed: state.seed });
    state.generated = true;
    save();
    playShuffle(() => { animate = true; render(); toast('排好了！'); });
  },
  async share() {
    const text = scheduleText();
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    copy(text);
  },
  lock({ date }) { state.locked[date] = !state.locked[date]; save(); render(); },
  edit: ({ date, id }) => editSlot(date, id),
  assign({ date, old, id }) {
    const team = (state.schedule[date] || []).slice();
    const k = team.indexOf(old);
    if (k >= 0) team[k] = id; else team.push(id);
    state.schedule[date] = team;
    // 排班前手動加的人視為指定；指定的人被換掉時，由替換者接手
    if (!state.generated || isPinned(date, old)) state.pinned[date] = (state.pinned[date] || []).filter(x => x !== old && x !== id).concat(id);
    save(); closeSheet(); render();
  },
  remove({ date, id }) {
    state.schedule[date] = state.schedule[date].filter(x => x !== id);
    state.pinned[date] = (state.pinned[date] || []).filter(x => x !== id);
    save(); closeSheet(); render();
  },
  togglePin({ date, id }) {
    state.pinned[date] = isPinned(date, id) ? state.pinned[date].filter(x => x !== id) : (state.pinned[date] || []).concat(id);
    save(); closeSheet(); render();
  },
  preset() {
    const today = iso(new Date());
    openPreset(state.dates.find(d => d >= today) || state.dates[0]);
  },
  presetWeek({ date }) { openPreset(date, $('#sheet').scrollTop); },
  presetPick({ id }, btn) {
    const i = preset.ids.indexOf(id);
    if (i >= 0) preset.ids.splice(i, 1); else preset.ids.push(id);
    btn.classList.toggle('on');
  },
  presetOnly({ v }, btn) {
    preset.only = !!v;
    [...btn.parentNode.children].forEach(b => b.classList.toggle('on', b === btn));
  },
  presetSave() {
    const { date, ids, only } = preset;
    const event = $('#pevent').value.trim();
    const old = state.pinned[date] || [];
    const others = (state.schedule[date] || []).filter(x => !ids.includes(x) && !old.includes(x));
    state.pinned[date] = ids.slice();
    state.schedule[date] = only || !state.generated ? ids.slice() : ids.concat(others.slice(0, Math.max(0, 3 - ids.length)));
    state.locked[date] = only;
    if (event) state.events[date] = event; else delete state.events[date];
    save(); closeSheet(); render();
    toast(state.generated ? `${md(date)} 已設定，建議重新排班` : `${md(date)} 已設定`);
  },
  useSub({ date, id }) {
    const m = member(id);
    const team = (state.schedule[date] || []).map(member).filter(Boolean);
    openSheet(`${md(date)}　${esc(m.name)} 上場`, `${m.note ? `<div class="warn">${esc(m.note)}</div>` : ''}
      ${team.map(x => `<button class="btn stack" data-act="assign" data-date="${date}" data-old="${x.id}" data-id="${id}">替換 ${esc(x.name)}</button>`).join('')}
      <button class="btn primary stack" data-act="assign" data-date="${date}" data-old="" data-id="${id}">直接加入（不替換）</button>`);
  },
  person({ id }) {
    draft = id ? JSON.parse(JSON.stringify(member(id))) : { id: newId(), name: '', gender: 'M', backup: false, dates: [] };
    editPerson();
  },
  choose({ field, v }, btn) {
    draft[field] = field === 'backup' ? v === 'true' : v;
    [...btn.parentNode.children].forEach(b => b.classList.toggle('on', b === btn));
  },
  toggleDay({ date }, btn) {
    const i = draft.dates.indexOf(date);
    if (i >= 0) draft.dates.splice(i, 1); else draft.dates.push(date);
    btn.classList.toggle('on');
  },
  allDays({ v }) {
    draft.dates = draft.dates.filter(d => !state.dates.includes(d)).concat(v ? state.dates : []);
    document.querySelectorAll('#sheet [data-act=toggleDay]').forEach(b => b.classList.toggle('on', !!v));
  },
  savePerson() {
    draft.name = $('#pname').value.trim();
    draft.group = $('#pgroup').value.trim();
    draft.note = $('#pnote').value.trim();
    draft.base = Math.max(0, Math.floor(Number($('#pbase').value) || 0));
    if (!draft.name) return alert('請填姓名');
    if (state.members.some(m => m.id !== draft.id && m.name === draft.name)) return alert('已經有同名的人了');
    const i = state.members.findIndex(m => m.id === draft.id);
    if (i >= 0) state.members[i] = draft; else state.members.push(draft);
    save(); closeSheet(); render(); toast('已儲存');
  },
  deletePerson() {
    if (!confirm(`刪除 ${draft.name}？服事表和歷史紀錄裡的名字也會拿掉。只是暫停服事的話，建議改成「全不選」日期。`)) return;
    state.members = state.members.filter(m => m.id !== draft.id);
    [state.schedule, state.history, state.pinned].forEach(o => Object.keys(o).forEach(d => { o[d] = o[d].filter(x => x !== draft.id); }));
    save(); closeSheet(); render();
  },
  setSeason() {
    const start = $('#start').value, end = $('#end').value;
    if (!start || !end || start > end) return alert('日期範圍不正確');
    const dates = saturdays(start, end);
    if (!dates.length) return alert('這段期間沒有星期六');
    const dropped = Object.keys(state.schedule).filter(d => d > end && state.schedule[d].length);
    if (dropped.length && !confirm(`${dropped.map(md).join('、')} 在結束日期之後，安排會被移除。確定？`)) return;
    applySeason(start, end);
    save(); render(); toast('已套用');
  },
  removeDate({ date }) {
    if (!confirm(`刪除 ${md(date)} 這一週？`)) return;
    state.dates = state.dates.filter(d => d !== date);
    ['schedule', 'locked', 'pinned', 'events'].forEach(k => delete state[k][date]);
    save(); render();
  },
  copyDates: () => copy(state.dates.map(md).join('\n')),
  backupOnce({ v }) { state.backupOnce = !!v; save(); render(); },
  readPaste() { loadTable($('#paste').value, '貼上的內容'); },
  doImport() {
    const cols = {};
    for (const k of ['name', 'gender', 'dates', 'mode', 'group', 'note']) cols[k] = Number($('#col-' + k).value);
    if (cols.name < 0 || cols.gender < 0 || cols.dates < 0) return alert('姓名、性別、日期欄都要選');
    const { people, problems } = Importer.readResponses(importRows, cols, state.dates);
    const existing = people.filter(p => state.members.some(m => m.name === p.name));
    if (existing.length && !confirm(`${existing.map(p => p.name).join('、')} 已經在名單裡，會用表單內容覆蓋（包含你手動改過的日期）。繼續？`)) return;
    clearDemo();
    people.forEach(p => {
      const m = state.members.find(x => x.name === p.name);
      if (m) Object.assign(m, p); else state.members.push({ id: newId(), ...p });
    });
    importRows = null; importFile = ''; save(); render();
    openSheet(`匯入 ${people.length} 人`, (problems.map(p => `<div class="warn">${esc(p)}</div>`).join('') || '<p class="sub">沒有發現問題。</p>') + '<button class="btn primary stack" data-act="goTable">去服事表排班</button>');
  },
  async backup() {
    const name = `服事表備份-${iso(new Date())}.json`;
    const file = new File([JSON.stringify(state)], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name; a.click();
  },
  reset() {
    if (!confirm('清除全部人員、服事表和歷史紀錄？無法復原。')) return;
    state = defaultState(); save(); render();
  }
};

function clearDemo() {
  if (state.members.some(m => m.id.startsWith('demo')) && confirm('目前有示範資料。要先清掉示範資料嗎？')) {
    state = Object.assign(defaultState(), { start: state.start, end: state.end, dates: state.dates });
  }
}

// Excel 存的中文 CSV 常是 Big5
function decode(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch (e) { return new TextDecoder('big5').decode(buffer); }
}
function loadTable(text, source) {
  const rows = Importer.parseTable(text);
  importFile = source;
  importRows = rows.length >= 2 ? rows : null;
  render();
  if (!importRows) return alert('這份內容沒有讀到資料，需要一列標題加上至少一筆回覆');
  $('#confirm-import').scrollIntoView({ block: 'center', behavior: 'smooth' });
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el) actions[el.dataset.act](el.dataset, el);
});

document.addEventListener('input', e => {
  if (e.target.id === 'search') { query = e.target.value; $('#list').innerHTML = peopleList(); }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'csv' && t.files[0]) loadTable(decode(await t.files[0].arrayBuffer()), t.files[0].name);
  if (t.id === 'restore' && t.files[0]) {
    try {
      const data = JSON.parse(await t.files[0].text());
      t.value = '';
      if (!Array.isArray(data.members) || !Array.isArray(data.dates)) throw new Error('format');
      if (!confirm('用備份覆蓋現在的資料？')) return;
      state = upgrade(data); save(); tab = 'table'; render();
    } catch (err) { alert('這個檔案不是服事表備份'); }
  }
});

render();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
