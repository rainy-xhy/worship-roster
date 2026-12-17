const KEY = 'worship-roster-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const G = { M: '男', F: '女' };

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const md = s => { const d = fromIso(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const shift = (s, days) => { const d = fromIso(s); d.setDate(d.getDate() + days); return iso(d); };

function sundays(start, end) {
  const out = [], d = fromIso(start), last = fromIso(end);
  d.setDate(d.getDate() + (7 - d.getDay()) % 7);
  while (d <= last && out.length < 60) { out.push(iso(d)); d.setDate(d.getDate() + 7); }
  return out;
}

function defaultState() {
  const now = new Date();
  const q = Math.floor(now.getMonth() / 3) + 1; // 下一季
  const start = iso(new Date(now.getFullYear(), q * 3, 1));
  const end = iso(new Date(now.getFullYear(), q * 3 + 3, 0));
  // schedule 是本季；history 是以前各季
  return { start, end, dates: sundays(start, end), members: [], schedule: {}, history: {}, locked: {}, backupOnce: true, seed: 1 };
}

let state = defaultState();
try { const saved = JSON.parse(localStorage.getItem(KEY)); if (saved) state = Object.assign(state, saved); } catch (e) { console.error(e); }
let tab = state.members.length ? 'table' : 'data';
let importRows = null;
let query = '';
let draft = null;

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { alert('儲存失敗，請先到「設定」匯出備份。'); }
}
const member = id => state.members.find(m => m.id === id);
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const hasSchedule = () => state.dates.some(d => (state.schedule[d] || []).length);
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
  $('#main').innerHTML = { table: viewTable, people: viewPeople, data: viewData }[tab]();
}

const head = (title, sub) => `<header><h1>${title}</h1><p>${sub}</p></header>`;
const season = () => state.dates.length ? `${state.start.slice(0, 4)} 年 ${md(state.dates[0])} – ${md(state.dates[state.dates.length - 1])}・${state.dates.length} 週` : '尚未設定日期';
const avatar = m => `<span class="avatar ${m.gender}">${esc([...m.name].slice(-1)[0] || '?')}</span>`;

function viewTable() {
  let h = head('服事表', season());
  if (!state.members.length) return h + `<div class="card"><h2>還沒有人員</h2>
    <p class="sub">可以先載入示範資料試用，或到「設定」匯入表單回覆。</p>
    <button class="btn primary" data-act="demo">載入示範資料</button>
    <button class="btn" data-act="tab" data-v="data">匯入表單回覆</button></div>`;

  h += `<div class="card"><div class="row">
    <button class="btn primary grow" data-act="generate">${hasSchedule() ? '重新排班' : '開始排班'}</button>
    ${hasSchedule() ? '<button class="btn grow" data-act="share">分享</button>' : ''}</div>
    <div class="sub stack">點人名可換人，鎖定的週次重新排班時不會變。</div></div>`;
  if (!hasSchedule()) return h;

  const count = Scheduler.countServices(state.schedule, state.dates);
  const max = Math.max(1, ...Object.values(count));
  const zero = state.members.filter(m => !count[m.id]);
  h += `<div class="card"><details><summary style="padding:0">本季次數統計 ▾</summary>${[...state.members]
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
      <div class="week-head"><div class="grow"><span class="date">${md(d)}</span> <span class="sub">主日${d === next ? '・下一場' : ''}</span></div>
      <button class="mini ${state.locked[d] ? 'on' : ''}" data-act="lock" data-date="${d}">${state.locked[d] ? '已鎖定' : '鎖定'}</button></div>
      ${team.map(m => `<button class="member" data-act="edit" data-date="${d}" data-id="${m.id}">${avatar(m)}
        <span class="grow"><span class="name">${esc(m.name)}</span><br><span class="sub">${G[m.gender]}${m.group ? '・' + esc(m.group) : ''}${m.backup ? '・補位' : ''}</span></span><span class="go">⇄</span></button>`).join('')}
      <button class="add" data-act="edit" data-date="${d}">＋ 加人</button>
      ${warns.length ? `<div class="warn">${warns.map(esc).join('；')}</div>` : ''}
      <div class="subs"><div class="sub" style="margin-bottom:8px">備用（依適合順序）</div>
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
  <div class="card"><h2>本季主日</h2>
    <label>開始</label><input type="date" id="start" value="${state.start}">
    <label>結束</label><input type="date" id="end" value="${state.end}">
    <button class="btn stack" data-act="setSeason">套用日期</button>
    <p class="sub">點日期可刪除那一週。換季時，舊的服事表會自動存進歷史紀錄。</p>
    <div class="days">${state.dates.map(d => `<button data-act="removeDate" data-date="${d}">${md(d)}</button>`).join('')}</div>
    <button class="btn" data-act="copyDates">複製日期（貼到 Google 表單）</button></div>

  <div class="card"><h2>匯入表單回覆</h2>
    <details><summary style="padding-top:0">Google 表單怎麼出題 ▾</summary><p class="sub">
      ① 姓名（簡答）<br>② 性別（單選：男／女）<br>③ 可以服事的日期（核取方塊，選項用「複製日期」貼上）<br>
      ④ 服事方式（單選：一般服事／只補位）<br>⑤ 小組、注意事項（簡答，選填）<br>
      填完後開啟回覆試算表，連標題列全選複製，貼到下面。</p></details>
    <textarea id="paste" placeholder="把試算表內容貼在這裡"></textarea>
    <label>或選 CSV 檔</label><input type="file" id="csv" accept=".csv,.tsv,.txt">
    <button class="btn primary stack" data-act="readPaste">讀取</button>`;
  if (importRows) {
    const cols = Importer.guessColumns(importRows[0]);
    const select = (k, label, optional) => `<label>${label}</label><select id="col-${k}">
      <option value="-1">${optional ? '（沒有這欄）' : '請選擇'}</option>
      ${importRows[0].map((t, i) => `<option value="${i}" ${cols[k] === i ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    h += `<div class="warn">讀到 ${importRows.length - 1} 筆回覆，請確認欄位對應</div>
      ${select('name', '姓名欄')}${select('gender', '性別欄')}${select('dates', '可服事日期欄')}${select('mode', '補位欄', true)}${select('group', '小組欄', true)}${select('note', '注意事項欄', true)}
      <button class="btn primary stack" data-act="doImport">匯入</button>`;
  }
  return h + `</div>
  <div class="card"><h2>排班設定</h2>
    <div class="seg"><button data-act="backupOnce" data-v="1" class="${state.backupOnce ? 'on' : ''}">補位也排一次</button>
    <button data-act="backupOnce" data-v="" class="${state.backupOnce ? '' : 'on'}">缺人才用補位</button></div></div>
  <div class="card"><h2>資料</h2><p class="sub">資料只存在這支手機，建議每季排完備份一次。</p>
    <button class="btn" data-act="demo">載入示範資料</button>
    <button class="btn" data-act="backup">匯出備份檔</button>
    <label>還原備份</label><input type="file" id="restore" accept=".json">
    <button class="btn danger stack" data-act="reset">清除全部資料</button></div>`;
}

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
    ${oldId ? `<button class="btn danger stack" data-act="remove" data-date="${date}" data-id="${oldId}">移除（不換人）</button>` : ''}`);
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

function scheduleText() {
  return 'Vocal 服事表\n' + state.dates.map(d => {
    const names = (state.schedule[d] || []).map(member).filter(Boolean).map(m => m.name);
    const subs = subsFor(d).slice(0, 3).map(s => s.member.name);
    return `\n${md(d)}（日）\n服事：${names.join('、') || '（未定）'}\n備用：${subs.join('、') || '無'}`;
  }).join('\n');
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('已複製'); }
  catch (e) { openSheet('長按全選後複製', `<textarea readonly style="height:50vh">${esc(text)}</textarea>`); }
}

const actions = {
  tab: e => { tab = e.v; render(); window.scrollTo(0, 0); },
  close: closeSheet,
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
    if (hasSchedule()) {
      if (!confirm('重新排班會蓋掉沒有鎖定的週次（包含手動調整）。確定？')) return;
      state.seed++;
    }
    const locked = {};
    state.dates.forEach(d => { if (state.locked[d]) locked[d] = state.schedule[d] || []; });
    state.schedule = Scheduler.generate({ dates: state.dates, members: state.members, locked, before: before(), backupAtLeastOnce: state.backupOnce, seed: state.seed });
    save(); render(); toast('排好了');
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
    state.schedule[date] = team; save(); closeSheet(); render();
  },
  remove({ date, id }) { state.schedule[date] = state.schedule[date].filter(x => x !== id); save(); closeSheet(); render(); },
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
    [state.schedule, state.history].forEach(o => Object.keys(o).forEach(d => { o[d] = o[d].filter(x => x !== draft.id); }));
    save(); closeSheet(); render();
  },
  setSeason() {
    const start = $('#start').value, end = $('#end').value;
    if (!start || !end || start > end) return alert('日期範圍不正確');
    const dates = sundays(start, end);
    if (!dates.length) return alert('這段期間沒有主日');
    const dropped = Object.keys(state.schedule).filter(d => d > end && state.schedule[d].length);
    if (dropped.length && !confirm(`${dropped.map(md).join('、')} 在結束日期之後，安排會被移除。確定？`)) return;
    // 早於新開始日的存進歷史；落在新範圍內的歷史拿回來
    const all = { ...state.history, ...state.schedule };
    state.schedule = {}; state.history = {};
    Object.entries(all).forEach(([d, team]) => {
      if (d < start) state.history[d] = team;
      else if (dates.includes(d)) state.schedule[d] = team;
    });
    Object.keys(state.locked).forEach(d => { if (!dates.includes(d)) delete state.locked[d]; });
    Object.assign(state, { start, end, dates });
    save(); render(); toast('已套用');
  },
  removeDate({ date }) {
    if (!confirm(`刪除 ${md(date)} 這一週？`)) return;
    state.dates = state.dates.filter(d => d !== date);
    delete state.schedule[date]; delete state.locked[date];
    save(); render();
  },
  copyDates: () => copy(state.dates.map(md).join('\n')),
  backupOnce({ v }) { state.backupOnce = !!v; save(); render(); },
  readPaste() {
    const rows = Importer.parseTable($('#paste').value);
    if (rows.length < 2) return alert('請貼上含標題列的回覆內容');
    importRows = rows; render(); $('#col-name').scrollIntoView({ block: 'center' });
  },
  doImport() {
    const cols = {};
    for (const k of ['name', 'gender', 'dates', 'mode', 'group', 'note']) cols[k] = Number($('#col-' + k).value);
    if (cols.name < 0 || cols.gender < 0 || cols.dates < 0) return alert('姓名、性別、日期欄都要選');
    const { people, problems } = Importer.readResponses(importRows, cols, state.dates);
    const existing = people.filter(p => state.members.some(m => m.name === p.name));
    if (existing.length && !confirm(`${existing.map(p => p.name).join('、')} 已經在名單裡，會用表單內容覆蓋（包含你手動改過的日期）。繼續？`)) return;
    people.forEach(p => {
      const m = state.members.find(x => x.name === p.name);
      if (m) Object.assign(m, p); else state.members.push({ id: newId(), ...p });
    });
    importRows = null; save(); render();
    openSheet(`匯入 ${people.length} 人`, problems.map(p => `<div class="warn">${esc(p)}</div>`).join('') || '<p class="sub">沒有發現問題。</p>');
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

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el) actions[el.dataset.act](el.dataset, el);
});

document.addEventListener('input', e => {
  if (e.target.id === 'search') { query = e.target.value; $('#list').innerHTML = peopleList(); }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'csv' && t.files[0]) { $('#paste').value = await t.files[0].text(); actions.readPaste(); }
  if (t.id === 'restore' && t.files[0]) {
    try {
      const data = JSON.parse(await t.files[0].text());
      if (!Array.isArray(data.members) || !Array.isArray(data.dates)) throw new Error('format');
      if (!confirm('用備份覆蓋現在的資料？')) return;
      state = Object.assign(defaultState(), data); save(); tab = 'table'; render();
    } catch (err) { alert('這個檔案不是服事表備份'); }
  }
});

render();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
