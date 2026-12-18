const KEY = 'worship-roster-v1';
const BUILD = 32;   // 每次發新版和 version.json、sw.js 一起加 1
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
  return { start, end, dates: saturdays(start, end), members: [], schedule: {}, history: {}, locked: {}, pinned: {}, events: {}, extra: {}, info: {}, crew: [], roleOrder: [], leaders: {}, accounts: {}, sheetUrl: '', otherUrl: '', generated: false, day: 6, backupOnce: true, seed: 1 };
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
let otherPlan = null;
let importRows = null;
let importFile = '';
let preset = null;
let animate = true;
let query = '';
let draft = null;

function save() {
  state.updatedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { alert('儲存失敗，請先到「設定」匯出備份。'); }
  queuePush();
}

// ===== 雲端同步：資料存在使用者自己的 Google 雲端硬碟（Apps Script 網路應用程式）=====
const SYNC_KEY = 'worship-roster-sync';
let sync = null;
try { sync = JSON.parse(localStorage.getItem(SYNC_KEY)); } catch (e) { /* 沒設定 */ }
const saveSync = () => (sync ? localStorage.setItem(SYNC_KEY, JSON.stringify(sync)) : localStorage.removeItem(SYNC_KEY));
let pushTimer = 0, syncBusy = false, lastCheck = 0, pendingCloud = null;
const stamp = t => (t ? new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '尚未');
const syncOn = () => !!(sync && sync.url);

async function cloud(body) {
  const r = await fetch(sync.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: sync.token, ...body }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error === 'token' ? '同步密碼不對' : j.error);
  return j;
}
function syncStatus() {
  const el = document.getElementById('syncstat');
  if (!el || !sync) return;
  el.innerHTML = sync.error ? `<span style="color:var(--bad)">上次同步失敗：${esc(sync.error)}（資料還在這支手機，連上網會再試）</span>` : `已開啟・上次同步 ${stamp(sync.last)}`;
}
function queuePush() {
  if (!syncOn()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => push(), 600);
}
async function push(force) {
  if (!syncOn()) return;
  if (syncBusy) return queuePush();
  syncBusy = true;
  try {
    const at = state.updatedAt || Date.now();
    const j = await cloud({ op: 'put', baseAt: sync.base || 0, updatedAt: at, force: !!force, data: state });
    if (j.conflict) { syncBusy = false; return askConflict(j); }
    sync.base = j.updatedAt; sync.last = Date.now(); sync.error = ''; saveSync();
    toast('已存到雲端');
  } catch (e) { sync.error = /fetch|network/i.test(e.message) ? '沒有網路' : e.message; saveSync(); toast('雲端沒存成：' + sync.error); }
  syncBusy = false;
  syncStatus();
}
function applyCloud(j) {
  state = upgrade(j.data);
  state.updatedAt = j.updatedAt;
  localStorage.setItem(KEY, JSON.stringify(state));
  sync.base = j.updatedAt; sync.last = Date.now(); sync.error = ''; saveSync();
  pendingCloud = null; closeSheet(); tab = state.members.length ? 'table' : 'data'; render();
}
function askConflict(j) {
  pendingCloud = j;
  openSheet('兩邊的資料不一樣', `<p class="sub">雲端的版本：${stamp(j.updatedAt)}（${(j.data.members || []).length} 人）<br>這支手機的版本：${stamp(state.updatedAt)}（${state.members.length} 人）</p>
    <p class="sub">通常是別台裝置、或別人改過。選一邊留下；沒選的那邊會被蓋掉（雲端每天另存一份備份，可以救回）。</p>
    <button class="btn primary stack" data-act="useCloud">用雲端的</button>
    <button class="btn stack" data-act="useLocal">用這支手機的，蓋掉雲端</button>`);
}
// 開啟 App 或回到前景時：雲端比較新就更新；手機有新改動就上傳
async function syncStart(first) {
  if (!syncOn() || syncBusy) return;
  lastCheck = Date.now();
  try {
    const j = await cloud({ op: 'get' });
    const base = sync.base || 0;
    if (!j.data) return push(true);
    if (first && !base) {
      if (!hasLocalData()) return applyCloud(j);
      return j.updatedAt === state.updatedAt ? (sync.base = j.updatedAt, saveSync(), syncStatus()) : askConflict(j);
    }
    if (j.updatedAt > base) {
      if ((state.updatedAt || 0) > base) askConflict(j); else { applyCloud(j); toast('已更新成雲端最新資料'); }
    } else if ((state.updatedAt || 0) > base) push();
    else { sync.last = Date.now(); sync.error = ''; saveSync(); syncStatus(); }
  } catch (e) { sync.error = /fetch|network/i.test(e.message) ? '沒有網路' : e.message; saveSync(); syncStatus(); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && syncOn() && Date.now() - lastCheck > 30000) syncStart(); });

// 產生要貼到 Google Apps Script 的程式（密碼寫在裡面）
function syncScript(token) {
  return `// 青崇服事表：雲端同步（資料存在你自己的 Google 雲端硬碟）
var TOKEN = ${JSON.stringify(token)};
var NAME = '青崇服事表資料.json';
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function file() { var it = DriveApp.getFilesByName(NAME); return it.hasNext() ? it.next() : DriveApp.createFile(NAME, '', 'application/json'); }
function readAll() { var t = file().getBlob().getDataAsString(); return t ? JSON.parse(t) : null; }
var PUB = '青崇服事表公開.json';
function pubFile() { var it = DriveApp.getFilesByName(PUB); return it.hasNext() ? it.next() : DriveApp.createFile(PUB, '', 'application/json'); }
// 不用登入：只回傳團長按「發布給團員」的服事表（姓名與日期），沒有任何個人資料
function doGet(e) {
  var t = pubFile().getBlob().getDataAsString();
  var o = '{"ok":true,"pub":' + (t || 'null') + '}';
  var cb = e && e.parameter && e.parameter.callback;
  if (cb && /^[\\w.]+$/.test(cb)) return ContentService.createTextOutput(cb + '(' + o + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(o).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var b = JSON.parse(e.postData.contents);
    if (b.token !== TOKEN) return out({ error: 'token' });
    var cur = readAll();
    if (b.op === 'ping') return out({ ok: true, has: !!cur });
    if (b.op === 'get') return out({ ok: true, updatedAt: cur ? cur.updatedAt : 0, data: cur ? cur.data : null });
    if (b.op === 'publish') { pubFile().setContent(JSON.stringify(b.pub)); return out({ ok: true }); }
    if (b.op === 'put') {
      if (cur && !b.force && cur.updatedAt > (b.baseAt || 0) && cur.updatedAt !== b.updatedAt) return out({ conflict: true, updatedAt: cur.updatedAt, data: cur.data });
      var text = JSON.stringify({ updatedAt: b.updatedAt, data: b.data });
      file().setContent(text);
      var day = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
      var dn = '青崇服事表備份-' + day + '.json';
      var it = DriveApp.getFilesByName(dn);
      if (it.hasNext()) it.next().setContent(text); else DriveApp.createFile(dn, text, 'application/json');
      return out({ ok: true, updatedAt: b.updatedAt });
    }
    return out({ error: 'op' });
  } finally { lock.releaseLock(); }
}
`;
}
const randomToken = () => [...crypto.getRandomValues(new Uint8Array(18))].map(b => b.toString(36).padStart(2, '0')).join('');
const member = id => state.members.find(m => m.id === id);
// 同工 = vocal 名單（state.members，排班用）＋其他崗位的人（state.crew）。崗位專屬資料：vocal 直接放在 member 上，其他崗位放在 pos[崗位]
const everyone = () => state.members.concat(state.crew || []);
const person = id => everyone().find(p => p.id === id);
const isVocalP = p => state.members.includes(p);
const rolesOf = p => (isVocalP(p) ? ['vocal'] : []).concat(p.roles || []);
const roleName = r => (r === 'vocal' ? 'Vocal' : r);
const positionOf = label => (/^KB\d*$/i.test(label) ? 'KB' : label);
const allRoles = () => ['vocal', ...new Set([...(state.roleOrder || []), ...everyone().flatMap(p => p.roles || [])])];
const byRole = role => everyone().filter(p => rolesOf(p).includes(role));
const rec = (p, role) => (role === 'vocal' ? p : ((p.pos ||= {})[role] ||= {}));
function matchPerson(name) {
  const exact = everyone().find(p => p.name === name);
  if (exact) return exact;
  const hit = name.length >= 2 ? everyone().filter(p => p.name.endsWith(name)) : [];
  return hit.length === 1 ? hit[0] : null;
}
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const isPinned = (d, id) => (state.pinned[d] || []).includes(id);
const before = () => state.dates.length ? state.history[shift(state.dates[0], -7)] || [] : [];
// 其他位置的表常只寫名字不寫姓（「芷謙」），所以：全名相同，或名字（2 字以上）剛好是某一位全名的結尾且只有一位
const sameName = (a, b) => a === b || (Math.min(a.length, b.length) >= 2 && (a.endsWith(b) || b.endsWith(a)));
function matchMember(name) {
  const exact = state.members.find(m => m.name === name);
  if (exact) return exact;
  const hit = name.length >= 2 ? state.members.filter(m => m.name.endsWith(name)) : [];
  return hit.length === 1 ? hit[0] : null;
}
// 其他服事（講員、樂器…）裡，名字對得上名單的人：{ 日期: [id] }
const extraIds = () => {
  const o = {};
  Object.entries(state.extra || {}).forEach(([d, list]) => {
    const ids = list.map(x => (matchMember(x.name) || {}).id).filter(Boolean);
    if (ids.length) o[d] = ids;
  });
  return o;
};
const subsFor = d => Scheduler.substitutes(state.schedule, state.dates, state.members, d, before(), extraIds());
const lvl = m => m.level || 3;
const LEVELS = { 1: '新手，需要有人帶', 2: '有基礎但還不熟', 3: '聲音可以，帶領較少', 4: '最強，可帶領' };
const wantText = w => !w ? '不限' : w.min === w.max ? `${w.min} 次` : w.min == null ? `最多 ${w.max} 次` : w.max == null ? `至少 ${w.min} 次` : `${w.min}～${w.max} 次`;
const today = () => iso(new Date());
function logChange(m, text) { (m.log ||= []).push({ d: today(), t: text }); if (m.log.length > 30) m.log.shift(); }
const seasonSummary = m => m.pass ? '這季先 pass' : `${m.backup ? '只補位' : '一般服事'}・${m.dates.filter(d => state.dates.includes(d)).length} 天可服事・想服事 ${wantText(m.want)}`;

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
  preview: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>',
  data: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.500"/><circle cx="8" cy="17" r="2.500"/>'
};

// ===== 團員（不用登入、只能看）與團長（登入後可編輯）=====
const VIEW_KEY = 'worship-view-id', PUB_KEY = 'worship-pub', ME_KEY = 'worship-me', LEADER_KEY = 'worship-leader';
{
  const v = new URLSearchParams(location.search).get('v');
  if (v && /^[\w-]+$/.test(v)) localStorage.setItem(VIEW_KEY, v);
}
const viewId = () => localStorage.getItem(VIEW_KEY) || (typeof PUB_ID !== 'undefined' ? PUB_ID : '');
// 登入身分（存在這支手機）：{ id, name, group, kind: 'member' | 'leader' }
const IDENT_KEY = 'worship-id';
let ident = null;
try { ident = JSON.parse(localStorage.getItem(IDENT_KEY)); } catch (e) { /* 尚未登入 */ }
const saveIdent = () => (ident ? localStorage.setItem(IDENT_KEY, JSON.stringify(ident)) : localStorage.removeItem(IDENT_KEY));
const hasLocalData = () => state.members.length > 0 || (state.crew || []).length > 0;
const leaderOf = id => (state.leaders || {})[id];       // 'admin' 或 崗位名（該崗位總召）
const leaderReal = () => !!(ident && ident.kind === 'leader');
const isLeader = () => leaderReal() && !sessionStorage.getItem('as-member');
const isAdmin = () => leaderReal() && leaderOf(ident.id) === 'admin';
const canRole = r => isAdmin() || (leaderReal() && leaderOf(ident.id) === r);
let login = { step: 'name', input: '', cands: [], person: null, err: '' };
const resetLogin = () => { login = { step: 'name', input: '', cands: [], person: null, err: '' }; };
let pub = null;
try { pub = JSON.parse(localStorage.getItem(PUB_KEY)); } catch (e) { /* 沒有快取 */ }
let pubState = '';

// 團長按「發布給團員」時，把這些放上去：只有日期、服事的人、備用、其他服事（沒有性別、評分、注意事項等）
function buildPub() {
  const ex = state.extra || {};
  return {
    at: Date.now(), start: state.start, end: state.end,
    r: everyone().map(p => [p.name, p.group || '', leaderOf(p.id) || '']),
    weeks: state.dates.map(d => ({
      d, e: state.events[d] || '', th: (state.info[d] || {}).theme || '', pr: (state.info[d] || {}).practice || '', g: (state.info[d] || {}).songs || [],
      t: (state.schedule[d] || []).map(member).filter(Boolean).map(m => m.name),
      s: state.generated ? subsFor(d).slice(0, 3).map(x => x.member.name) : [],
      x: (ex[d] || []).map(y => [y.role, y.name])
    }))
  };
}
async function loadPub() {
  const id = viewId();
  if (!id || isLeader()) return;
  const url = `https://script.google.com/macros/s/${id}/exec`;
  let j = null;
  try { j = await (await fetch(url)).json(); }
  catch (e) {
    try {
      j = await new Promise((ok, no) => {
        const cb = '__pub' + Date.now(), tag = document.createElement('script');
        const done = () => { delete window[cb]; tag.remove(); };
        window[cb] = d => { done(); ok(d); };
        tag.onerror = () => { done(); no(new Error('x')); };
        setTimeout(() => { if (window[cb]) { done(); no(new Error('t')); } }, 10000);
        tag.src = url + '?callback=' + cb; document.head.append(tag);
      });
    } catch (e2) { pubState = 'offline'; render(); return; }
  }
  pubState = j && j.pub ? 'ok' : 'empty';
  if (j && j.pub) { pub = j.pub; localStorage.setItem(PUB_KEY, JSON.stringify(pub)); }
  render();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadPub(); });

// ===== 登入：每個人第一次都要輸入姓名 =====
function rosterSource() {
  if (hasLocalData()) return everyone().map(p => ({ id: p.id, name: p.name, group: p.group || '', leader: leaderOf(p.id) || '' }));
  if (pub && pub.r) return pub.r.map(([name, group, ld]) => ({ id: null, name, group, leader: ld || '' }));
  return null;
}
function lookup(input) {
  const src = rosterSource(), q = input.trim();
  if (!src) return null;
  const exact = src.filter(p => p.name === q);
  if (exact.length === 1) return { list: exact, sure: true };
  if (exact.length > 1) return { list: exact, sure: false };
  return { list: q.length >= 2 ? src.filter(p => p.name.includes(q)) : [], sure: false };
}
async function hashPw(pw, salt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pw));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const whoLabel = p => `${esc(p.name)}${p.group ? `<span class="sub">　${esc(p.group)}</span>` : ''}${p.leader ? '<span class="tag">總召</span>' : ''}`;

function viewLogin() {
  const L = login, src = rosterSource();
  let body;
  if (L.step === 'name') {
    body = `<h2>請輸入你的姓名</h2>
      ${src ? '' : `<div class="warn">${viewId() ? (pubState === 'offline' ? '讀不到名單，請確認網路後重新開啟。' : pubState === 'empty' ? '團長還沒有發布名單，請稍後再試。' : '讀取名單中…') : '請用團長給你的連結開啟這個 App。'}</div>`}
      <input id="lname" value="${esc(L.input)}" placeholder="姓名" autocomplete="off">
      ${L.err ? `<div class="warn">${esc(L.err)}</div>` : ''}
      <button class="btn primary stack" data-act="loginName">登入</button>
      ${false ? '' : `<details><summary>我是總召／管理員</summary>
        <p class="sub">貼上管理員私訊給你的設定碼，就會載入名單。</p>
        <textarea id="logincode" placeholder="貼上設定碼"></textarea>
        <button class="btn stack" data-act="loginLoad">載入名單</button></details>`}`;
  } else if (L.step === 'pick') {
    body = `<h2>你是哪一位？</h2><p class="sub">有好幾位符合「${esc(L.input)}」，請點你自己。</p>
      ${L.cands.map((p, i) => `<button class="member" data-act="loginPick" data-i="${i}"><span class="grow"><span class="name">${whoLabel(p)}</span></span><span class="go">›</span></button>`).join('')}`;
  } else if (L.step === 'code') {
    body = `<h2>${esc(L.person.name)}，你是總召</h2>
      <p class="sub">第一次在這支手機登入，請貼上管理員私訊給你的「設定碼」。</p>
      <textarea id="logincode" placeholder="貼上設定碼"></textarea>
      ${L.err ? `<div class="warn">${esc(L.err)}</div>` : ''}
      <button class="btn primary stack" data-act="loginCode">連線</button>`;
  } else {
    const has = !!((state.accounts || {})[L.person.id]);
    body = `<h2>${esc(L.person.name)}</h2>
      <p class="sub">${has ? '請輸入密碼。忘記密碼請找管理員重設。' : '第一次登入，請設定一組密碼（至少 4 個字）。忘記時管理員可以幫你重設。'}</p>
      <input id="lpw" type="password" placeholder="密碼" autocomplete="${has ? 'current-password' : 'new-password'}">
      ${has ? '' : '<input id="lpw2" type="password" placeholder="再輸入一次密碼" style="margin-top:8px" autocomplete="new-password">'}
      ${L.err ? `<div class="warn">${esc(L.err)}</div>` : ''}
      <button class="btn primary stack" data-act="loginPw">${has ? '登入' : '設定密碼並登入'}</button>`;
  }
  const back = L.step === 'name' ? '' : `<button class="back" data-act="loginBack" aria-label="返回上一頁"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>`;
  return head('服事表', '新竹靈糧堂 青崇敬拜團') + `<div class="card">${back}${body}</div>`;
}

// 團員版：每個崗位一樣大。講員 → Vocal → 其他崗位（照總表順序）
function posRows(w, me) {
  const order = [], by = new Map();
  const add = (role, names) => { if (!by.has(role)) { by.set(role, []); order.push(role); } by.get(role).push(...names); };
  w.x.filter(y => y[0] === '講員').forEach(y => add('講員', [y[1]]));
  add('Vocal', w.t);
  w.x.filter(y => y[0] !== '講員').forEach(y => add(y[0], [y[1]]));
  return order.map(r => {
    const names = by.get(r);
    return `<div class="pos"><span class="role">${esc(r)}</span><span class="who">${names.length ? names.map(n => me && sameName(n, me) ? `<b class="me">${esc(n)}</b>` : esc(n)).join('、') : '<span class="sub">未定</span>'}</span></div>`;
  }).join('');
}

function viewMember() {
  const preview = leaderReal();
  const inTab = preview && tab === 'preview';
  const me0 = ident ? ident.name : '';
  const data = preview ? buildPub() : pub;
  let h = head('服事表', data && data.weeks.length ? `${data.start.slice(0, 4)} 年 ${md(data.weeks[0].d)} – ${md(data.weeks[data.weeks.length - 1].d)}` : '團員版');
  if (!inTab) h += `<p class="sub" style="margin:0 4px 10px">登入：<b>${esc(me0)}</b>${ident.group ? '（' + esc(ident.group) + '）' : ''}　<button class="mini" data-act="logout">不是我／登出</button></p>`;
  if (inTab) h += `<div class="ok">預覽：這是團員看到的樣子（用你目前的資料即時顯示，按「發布給團員」團員才會看到）</div>`;
  else if (preview) h += `<div class="ok">預覽中：這是團員看到的樣子 <button class="mini" data-act="backLeader">回到團長版</button></div>`;
  if (!data) return h + `<div class="card sub">${pubState === 'offline' ? '讀不到服事表，請確認網路後重新開啟。' : pubState === 'empty' ? '團長還沒有發布服事表，請稍後再看。' : '讀取中…'}</div>` + '';
  const all = [...new Set(data.weeks.flatMap(w => w.t.concat(w.s, w.x.map(y => y[1]))))];
  // 同一個人在不同表上可能寫全名或只寫名字：留全名
  const me = me0;
  const today = iso(new Date());
  const roles = w => (me ? w.t.filter(n => n === me).map(() => 'vocal').concat(w.x.filter(y => sameName(y[1], me)).map(y => y[0])) : []);
  const mine = data.weeks.filter(w => roles(w).length);
  const nextMine = mine.find(w => w.d >= today);
  const next = data.weeks.find(w => w.d >= today);
  h += `<div class="card">
    ${me ? (nextMine ? `<div class="ok" style="margin-top:12px">你的下一次服事：<b>${md(nextMine.d)}（六）${esc(roles(nextMine).join('、'))}</b>${nextMine.t.includes(me) ? '・和 ' + esc(nextMine.t.filter(n => n !== me).join('、') || '—') : ''}</div>`
      : `<div class="warn" style="margin-top:12px">本季接下來沒有排到你${mine.length ? '' : '（本季目前沒有）'}。</div>`) : ''}
    ${me ? `<label>提醒（加入行事曆）</label><div class="two"><select id="lead">${[[0, '當天'], [1, '前 1 天'], [2, '前 2 天'], [3, '前 3 天'], [5, '前 5 天'], [7, '前 1 週'], [14, '前 2 週']].map(([v, t]) => `<option value="${v}" ${String(v) === (localStorage.getItem('worship-lead') || '2') ? 'selected' : ''}>${t}提醒</option>`).join('')}</select>
      <button class="btn" data-act="ics">加入行事曆</button></div><p class="sub">會把你本季的服事加進手機行事曆，並在設定的時間提醒你。服事表有調整時，再按一次就會更新同一筆。</p>` : ''}</div>`;
  data.weeks.forEach(w => {
    const isMine = roles(w).length > 0, past = w.d < today;
    h += `<div class="card week ${w.d === (next || {}).d ? 'soon' : ''} ${isMine ? 'mine' : ''} ${past ? 'past' : ''}">
      <div class="week-head"><span class="cal"><i>${fromIso(w.d).getMonth() + 1} 月</i><b>${fromIso(w.d).getDate()}</b></span>
      <div class="grow"><span class="sub">週六青崇${w.d === (next || {}).d ? '・下一場' : ''}${isMine ? '・你服事：' + esc(roles(w).join('、')) : ''}${w.th ? '・' + esc(w.th) : ''}</span>${w.e ? `<br><span class="event">${esc(w.e)}</span>` : ''}${w.pr ? `<br><span class="sub">團練 ${esc(w.pr)}</span>` : ''}</div></div>
      ${posRows(w, me)}
      ${(w.g || []).length ? `<p class="songs"><b>歌曲</b>${w.g.map(([t, u]) => (/^https?:/.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t))).join('<i>・</i>')}</p>` : ''}
</div>`;
  });
  h += `<p class="sub" style="text-align:center">${preview ? '' : `更新於 ${stamp(data.at)}　`}若要換班，請直接聯絡團長。</p>`;
  return h;
}

function render() {
  if (!ident || !isLeader()) {
    $('#nav').innerHTML = '';
    $('#main').className = '';
    $('#main').innerHTML = (ident ? viewMember() : viewLogin()) + FOOTER;
    return;
  }
  $('#nav').innerHTML = [['table', '服事表'], ['people', '同工'], ['preview', '預覽'], ['data', '設定']]
    .map(([k, t]) => `<button data-act="tab" data-v="${k}" class="${tab === k ? 'on' : ''}"><svg viewBox="0 0 24 24">${ICONS[k]}</svg>${t}</button>`).join('');
  $('#main').className = animate ? 'enter' : '';
  animate = false;
  $('#main').innerHTML = { table: viewTable, people: viewPeople, preview: viewMember, data: viewData }[tab]() + FOOTER;
  syncStatus();
}

const acctBtn = () => {
  if (!ident) return '';
  const p = isVocalLike(ident.id);
  return `<button class="acct" data-act="acctMenu" aria-label="登入帳號：${esc(ident.name)}"><span class="avatar ${p ? p.gender || '' : ''}">${esc([...ident.name].slice(-1)[0] || '?')}</span></button>`;
};
const isVocalLike = id => { try { return person(id); } catch (e) { return null; } };
const head = (title, sub) => `<header><div><small>青崇敬拜團</small><h1>${title}</h1><p>${sub}</p></div><span class="pals">${Art.pals()}</span>${acctBtn()}</header>`;
const FOOTER = aboutHtml() + '<footer><span>新竹靈糧堂</span><span>青崇敬拜團專用</span></footer>';
const season = () => state.dates.length ? `${state.start.slice(0, 4)} 年 ${md(state.dates[0])} – ${md(state.dates[state.dates.length - 1])}・${state.dates.length} 週` : '尚未設定日期';
const avatar = m => `<span class="avatar ${m.gender || ''}">${esc([...m.name].slice(-1)[0] || '?')}</span>`;

function accountCard() {
  const k = leaderOf(ident.id);
  return `<div class="card"><h2>帳號</h2><p class="sub">登入：<b>${esc(ident.name)}</b>・${k === 'admin' ? '管理員' : k ? esc(roleName(k)) + ' 總召' : '總召'}</p>
    <button class="btn stack" data-act="logout">登出</button></div>`;
}

function viewTable() {
  let h = head('服事表', season());
  if (!canRole('vocal')) return h + `<div class="card"><h2>${esc(roleName(leaderOf(ident.id) || ''))} 總召</h2>
    <p class="sub">目前排班功能先開放 Vocal。你的崗位的排班會在之後加入；現在可以到「同工」看和調整你崗位的同工資料。</p></div>`;
  if (!state.members.length) return h + `<div class="card"><h2>還沒有人員</h2>
    <p class="sub">可以先載入示範資料試用，或到「設定」匯入表單回覆。</p>
    <button class="btn primary" data-act="demo">載入示範資料</button>
    <button class="btn" data-act="tab" data-v="data">匯入表單回覆</button></div>`;

  h += `<div class="card"><div class="row">
    <button class="btn primary grow" data-act="generate">${state.generated ? '重新排班' : '開始排班'}</button>
    ${state.generated ? '<button class="btn grow" data-act="share">分享</button>' : ''}</div>
    <button class="btn stack" data-act="preset">提前設定服事表</button>
    <div class="sub stack">指定的人排班時一定保留；鎖定的週次整週不變。點人名可換人。</div></div>`;

  h += syncOn() ? `<div class="card"><h2 style="margin-bottom:4px">團員看到的服事表</h2>
    <p class="sub">${sync.pubAt ? `上次發布 ${stamp(sync.pubAtTime)}${(state.updatedAt || 0) > sync.pubAt ? '，<b>之後有改動還沒發布</b>' : '，已是最新'}` : '還沒發布過，團員目前看不到。'}</p>
    <button class="btn primary" data-act="publish">發布給團員</button>
    <button class="btn stack" data-act="memberLink">複製團員連結（貼到團員群組）</button>
    <button class="btn stack" data-act="tab" data-v="preview">預覽團員看到的畫面</button></div>`
    : `<div class="card"><p class="sub">想讓團員用手機看服事表：到「設定」開啟雲端同步，就能「發布給團員」。團員不用登入。</p></div>`;
  const count = Scheduler.countServices(state.schedule, state.dates);
  const max = Math.max(1, ...Object.values(count));
  const zero = state.members.filter(m => !count[m.id] && !m.pass);
  const passed = state.members.filter(m => m.pass);
  const over = state.members.filter(m => m.want && m.want.max != null && (count[m.id] || 0) > m.want.max);
  if (state.generated) h += `<div class="card"><details><summary style="padding:0">本季次數統計 ▾</summary>${[...state.members]
    .sort((a, b) => (count[b.id] || 0) - (count[a.id] || 0))
    .map(m => `<div class="bar"><span class="n">${esc(m.name)}</span><span class="track"><span class="fill" style="width:${(count[m.id] || 0) / max * 100}%"></span></span><b>${count[m.id] || 0}</b></div>`).join('')}</details>
    ${zero.length ? `<div class="warn">還沒排到：${zero.map(m => esc(m.name) + (m.dates.some(d => state.dates.includes(d)) ? (m.backup ? '（補位）' : '') : '（沒有可服事日期）')).join('、')}</div>` : ''}
    ${over.length ? `<div class="warn">超過想服事次數：${over.map(m => `${esc(m.name)}（${count[m.id]}／最多 ${m.want.max}）`).join('、')}</div>` : ''}
    ${passed.length ? `<p class="sub" style="margin:8px 0 0">這季先 pass（不排）：${passed.map(m => esc(m.name)).join('、')}</p>` : ''}</div>`;

  const today = iso(new Date());
  const next = state.dates.find(d => d >= today);
  state.dates.forEach(d => {
    const team = (state.schedule[d] || []).map(member).filter(Boolean);
    const warns = Scheduler.weekWarnings(state.schedule, state.dates, state.members, d, before(), extraIds());
    const exs = (state.extra || {})[d] || [];
    const avg = team.length ? team.reduce((a, m) => a + lvl(m), 0) : '';
    const subs = subsFor(d);
    const pill = (s, i) => `<button class="pill" data-act="useSub" data-date="${d}" data-id="${s.member.id}"><i class="${s.member.gender}">${i + 1}</i>${esc(s.member.name)}${s.member.backup ? ' <span class="sub">補</span>' : ''}${s.distance === 1 ? ' <span class="sub">連週</span>' : ''}</button>`;
    const iServe = !!ident && (team.some(m => m.id === ident.id) || exs.some(x => matchMember(x.name)));
    h += `<div class="card week ${iServe ? 'mine' : ''}">
      <div class="week-head"><span class="cal"><i>${fromIso(d).getMonth() + 1} 月</i><b>${fromIso(d).getDate()}</b></span>
      <div class="grow"><span class="sub">週六青崇${d === next ? '・下一場' : ''}${(state.info[d] || {}).theme ? '・' + esc(state.info[d].theme) : ''}</span>${state.events[d] ? `<br><span class="event">${esc(state.events[d])}</span>` : ''}${avg ? `<span class="sub">${state.events[d] ? '　' : '・'}總分 ${avg}</span>` : ''}</div>
      <button class="mini ${state.locked[d] ? 'on' : ''}" data-act="lock" data-date="${d}">${state.locked[d] ? '已鎖定' : '鎖定'}</button></div>
      ${team.map(m => `<button class="member" data-act="edit" data-date="${d}" data-id="${m.id}">${avatar(m)}
        <span class="grow"><span class="name">${esc(m.name)}</span><br><span class="sub">${G[m.gender] || '性別未設定'}${m.group ? '・' + esc(m.group) : ''}・${lvl(m)} 分${m.backup ? '・補位' : ''}${isPinned(d, m.id) ? ' <span class="pin">指定</span>' : ''}</span></span><span class="go">換人</span></button>`).join('')}
      <button class="add" data-act="edit" data-date="${d}">＋ 加人</button>
      <div class="chips">${exs.map(x => `<span class="chip ${matchMember(x.name) ? 'mine' : ''}">${esc(x.role)}：${esc(x.name)}</span>`).join('')}<button class="mini" data-act="extras" data-date="${d}">${exs.length ? '其他服事' : '＋ 其他服事'}</button></div>
      ${warns.length && (state.generated || team.length) ? `<div class="warn">${warns.filter(w => state.generated || !/只有 1 人|沒有人|全部是/.test(w)).map(esc).join('；') || '排班時會自動補滿'}</div>` : ''}
      <div class="subs" ${state.generated ? '' : 'hidden'}><div class="sub" style="margin-bottom:8px">備用（依適合順序）</div>
      <div class="row wrap">${subs.slice(0, 3).map(pill).join('') || '<span class="sub">沒有其他人填這天可以</span>'}</div>
      ${subs.length > 3 ? `<details><summary>其他 ${subs.length - 3} 位 ▾</summary><div class="row wrap">${subs.slice(3).map((s, i) => pill(s, i + 3)).join('')}</div></details>` : ''}</div>
    </div>`;
  });
  return h;
}

let pfilter = 'all';
function peopleList() {
  const groups = new Map();
  const list = pfilter === 'all' ? everyone() : byRole(pfilter);
  list.filter(m => (m.name + (m.group || '')).toLowerCase().includes(query.toLowerCase()))
    .forEach(m => { const g = m.group || '未分組'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(m); });
  const row = m => {
    if (pfilter === 'all') {
      return `<button class="member" data-act="basic" data-id="${m.id}">${avatar(m)}
        <span class="grow"><span class="name">${esc(m.name)}</span>${!m.gender ? ' <span class="tag pass">缺性別</span>' : ''}
        <br><span class="sub">${rolesOf(m).map(r => roleName(r)).join('、') || '尚未指定崗位'}</span></span><span class="go">›</span></button>`;
    }
    const r = rec(m, pfilter);
    const t = pfilter === 'vocal' ? tally(m) : null;
    return `<button class="member" data-act="posEdit" data-id="${m.id}" data-role="${esc(pfilter)}">${avatar(m)}
      <span class="grow"><span class="name">${esc(m.name)}</span> ${r.pass ? '<span class="tag pass">先 pass</span>' : ''}${r.backup ? '<span class="tag">補位</span>' : ''} ${r.level ? `<span class="lv">${r.level} 分</span>` : '<span class="lv">未評分</span>'} ${r.note ? '<span class="tag">有評語</span>' : ''}${t && r.want && r.want.max != null && t.season > r.want.max ? ' <span class="tag over">超過想服事次數</span>' : ''}
      <br><span class="sub">${t ? `本季 ${t.season}${r.want ? '／想 ' + wantText(r.want) : ''}・${state.start.slice(0, 4)} 年 ${t.year}・總計 ${t.total}` : `${(r.dates || []).length ? '可服事 ' + r.dates.filter(d => state.dates.includes(d)).length + ' 天' : '尚未設定可服事日期'}${r.want ? '・想 ' + wantText(r.want) : ''}`}</span></span><span class="go">›</span></button>`;
  };
  return [...groups].sort((a, b) => a[0].localeCompare(b[0], 'zh-Hant')).map(([g, l]) =>
    `<h3>${esc(g)}（${l.length}）</h3><div class="card" style="padding:6px 16px">${l.map(row).join('')}</div>`).join('') || '<div class="card sub">沒有符合的人</div>';
}

function viewPeople() {
  const chip = (k, label, n) => `<button class="${pfilter === k ? 'on' : ''}" data-act="pfilter" data-v="${esc(k)}">${esc(label)}<span>${n}</span></button>`;
  if (pfilter !== 'all' && !allRoles().includes(pfilter)) pfilter = 'all';
  return head('同工', `共 ${everyone().length} 位同工`) + `
    <div class="filters">${chip('all', '所有人', everyone().length)}${allRoles().map(r => chip(r, roleName(r), byRole(r).length)).join('')}</div>
    <p class="sub" style="margin:0 4px 8px">${pfilter === 'all' ? '這裡只改基本資料（姓名、性別、小組、崗位）。評分、可服事時間、評語要選上面的崗位才能改。' : `${esc(roleName(pfilter))} 崗位：評分、可服事時間、服事方式、評語都只屬於這個崗位，只有團長和管理員看得到。`}</p>
    <div class="row" style="margin-bottom:4px"><input class="grow" id="search" type="search" placeholder="搜尋姓名或小組" value="${esc(query)}">
    <button class="btn primary" style="width:auto" data-act="newPerson">＋ 新增</button></div>
    <div id="list">${peopleList()}</div>`;
}

function viewData() {
  if (!isAdmin()) return head('設定', '帳號') + accountCard();
  let h = head('設定', '日期、匯入與備份') + accountCard() + `
  <div class="card"><h2>本季青崇（週六）</h2>
    <label>開始</label><input type="date" id="start" value="${state.start}">
    <label>結束</label><input type="date" id="end" value="${state.end}">
    <button class="btn stack" data-act="setSeason">套用日期</button>
    <p class="sub">點日期可刪除那一週。換季時，舊的服事表會自動存進歷史紀錄。</p>
    <div class="days">${state.dates.map(d => `<button data-act="removeDate" data-date="${d}">${md(d)}</button>`).join('')}</div>
    <button class="btn" data-act="copyDates">複製日期（貼到 Google 表單）</button></div>

  <div class="card"><h2>給大家填的表單（Google 表單）</h2>
    <p class="sub">季末傳給團員，勾選下一季哪些週六可以服事。按下面的按鈕，會複製一段小程式，貼到 Google 後執行一次，就會在你的 Google 帳號裡產生表單和回覆試算表。</p>
    <label>下一季開始</label><input type="date" id="fstart" value="${nextSeason().start}">
    <label>下一季結束</label><input type="date" id="fend" value="${nextSeason().end}">
    <label>不排青崇的週六（選填，例如過年、營會）</label><input id="fskip" placeholder="例如：2/6, 3/27" autocomplete="off">
    <button class="btn primary stack" data-act="gformScript">複製「建立 Google 表單」程式</button>
    <a class="btn" href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">開啟 Google Apps Script</a>
    <details><summary>怎麼用（只要做一次） ▾</summary><p class="sub">
      ① 按上面「複製」，再按「開啟 Google Apps Script」（用青崇帳號登入）<br>
      ② 左邊檔案 Code.gs 的內容全部刪掉，貼上剛剛複製的程式，按存檔<br>
      ③ 上方選 createForm，按「執行」。第一次會要求授權：選你的帳號 → 進階 → 前往（不安全）→ 允許<br>
      ④ 下方「執行記錄」會出現「填寫連結」和「回覆試算表」，把填寫連結傳給大家<br>
      ⑤ 大家填完，回到這裡「用試算表網址匯入」，貼上回覆試算表的網址（要設成「知道連結的人可檢視」）</p></details>
    <details><summary>不用 Google 的簡易表單（傳 LINE） ▾</summary>
      <button class="btn green stack" data-act="formShare">傳表單連結到 LINE</button>
      <button class="btn" data-act="formCopy">複製表單連結</button>
      <button class="btn" data-act="formPreview">預覽表單</button>
      <p class="sub">大家填完會產生一段訊息傳給你，貼到下面「收回覆」。</p>
      <textarea id="replies" placeholder="【青崇服事回覆】……"></textarea>
      <button class="btn primary stack" data-act="importReplies">匯入回覆</button></details></div>

  <div class="card"><h2>匯入表單回覆</h2>
    <p class="sub">認得「姓名、小組、可以服事的日期、想服事的次數」，有「先 pass」「可以隨意安排」的選項也會自動處理。匯入後可到「同工」逐一調整。</p>
    <label style="margin-top:0">用試算表網址匯入</label>
    <input id="sheeturl" type="url" inputmode="url" placeholder="https://docs.google.com/spreadsheets/d/…" value="${esc(state.sheetUrl || '')}" autocomplete="off">
    <button class="btn primary stack" data-act="loadSheet">讀取試算表</button>
    <p class="sub">試算表右上角「共用」→ 一般存取權改成「知道連結的任何人」（檢視者）。資料只會在這支手機上讀取。</p>
    <details><summary>或用檔案／貼上 ▾</summary>
    <label class="btn file">選擇 CSV 檔<input type="file" id="csv" accept=".csv,.tsv,.txt"></label>
    <div class="filename">${importFile ? `已選擇：<b>${esc(importFile)}</b>` : '<span class="sub">尚未選擇檔案</span>'}</div>
    <details><summary>或直接貼上試算表內容 ▾</summary>
    <textarea id="paste" placeholder="把試算表內容（含標題列）貼在這裡"></textarea>
    <button class="btn stack" data-act="readPaste">讀取貼上的內容</button></details></details>`;
  if (importRows) {
    const cols = Importer.guessColumns(importRows[0]);
    const select = (k, label, optional) => `<label>${label}</label><select id="col-${k}">
      <option value="-1">${optional ? '（沒有這欄）' : '請選擇'}</option>
      ${importRows[0].map((t, i) => `<option value="${i}" ${cols[k] === i ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    const ready = cols.name >= 0 && cols.dates >= 0;
    const names = ready ? importRows.slice(1).map(r => (r[cols.name] || '').trim()).filter(Boolean) : [];
    h += `<div class="${ready ? 'ok' : 'warn'}">${ready ? `讀到 ${names.length} 筆回覆：${esc(names.join('、'))}<br><b>按下面的「匯入」才會加進名單。</b>` : '認不出欄位，請手動選擇姓名、日期欄'}</div>
      <details ${ready ? '' : 'open'}><summary>欄位對應 ▾</summary>
      ${select('name', '姓名欄')}${select('gender', '性別欄', true)}${select('dates', '可服事日期欄')}${select('want', '想服事次數欄', true)}${select('stamp', '時間戳記欄（推算年份用）', true)}${select('mode', '補位欄', true)}${select('group', '小組欄', true)}${select('note', '注意事項欄', true)}</details>
      <button class="btn primary stack" id="confirm-import" data-act="doImport">匯入</button>`;
  }
  return h + `</div>
  <div class="card"><h2>其他位置服事表（講員、樂手、後台…）</h2>
    <p class="sub">貼上總服事表的網址（第一列日期、第一欄項目）。會匯入講員、樂手、音控等，以及聚會主題、團練時段、歌曲；沒有聚會的週會問你要不要從 vocal 拿掉。vocal 那列（助唱）不會讀。同一個人當天不排、前後週盡量避開；表上只寫名字（沒寫姓）也對得到。</p>
    <input id="otherurl" type="url" inputmode="url" placeholder="https://docs.google.com/spreadsheets/d/…" value="${esc(state.otherUrl || '')}" autocomplete="off">
    <button class="btn primary stack" data-act="loadOther">讀取其他位置服事表</button>
    <details><summary>或手動貼上／一筆一筆加 ▾</summary>
    <p class="sub">也可以一行一筆（4/3 講員 王牧師）或從試算表整塊貼上。</p>
    <textarea id="extratext" placeholder="可以從試算表整塊貼上（第一列：日期、講員、鼓、吉他…），或一行一筆：&#10;4/3 講員 王牧師&#10;4/3 鼓 小明、小華"></textarea>
    <button class="btn primary stack" data-act="importExtras">加入其他服事</button>
    </details>
    ${Object.keys(state.extra || {}).length ? `<button class="btn danger stack" data-act="clearExtras">清除全部其他服事（${Object.values(state.extra).reduce((a, l) => a + l.length, 0)} 筆）</button>` : ''}</div>
  <div class="card"><h2>補位的人怎麼排</h2>
    <div class="seg"><button data-act="backupOnce" data-v="1" class="${state.backupOnce ? 'on' : ''}">跟大家平均</button>
    <button data-act="backupOnce" data-v="" class="${state.backupOnce ? '' : 'on'}">缺人才用補位</button></div></div>
  ${syncCard()}
  <div class="card"><h2>資料</h2><p class="sub">資料只存在這支手機，建議每季排完備份一次。</p>
    <button class="btn" data-act="demo">載入示範資料</button>
    <button class="btn" data-act="backup">匯出備份檔</button>
    <label class="btn file stack">還原備份<input type="file" id="restore" accept=".json"></label>
    <button class="btn danger stack" data-act="reset">清除全部資料</button></div>`;
}

const syncCodeText = () => btoa(unescape(encodeURIComponent(JSON.stringify({ u: sync.url, t: sync.token }))));
const standalone = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
function syncCard() {
  if (syncOn()) return `<div class="card"><h2>雲端同步</h2>
    <p class="sub" id="syncstat"></p>
    <p class="sub">所有改動會自動存到你 Google 雲端硬碟的「青崇服事表資料.json」，每天另存一份備份。換手機、或讓其他負責人一起用，都用同一份。</p>
    <button class="btn primary" data-act="syncNow">立即同步</button>
    <button class="btn stack" data-act="syncCode">複製「設定碼」（私訊給其他團長，貼上登入用）</button>
    <button class="btn stack" data-act="syncScriptUpdate">更新同步程式（有新功能時才需要）</button>
    <button class="btn danger stack" data-act="syncOff">關閉同步（雲端資料保留）</button></div>`;
  return `<div class="card"><h2>雲端同步（建議開啟）</h2>
    <p class="sub">資料現在只存在這支手機。開啟後，所有改動會自動存進你自己的 Google 雲端硬碟；換手機或多人共用都不用重打。更新程式版本也不會動到資料。</p>
    <button class="btn primary" data-act="syncScript">① 複製同步程式</button>
    <a class="btn" href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">② 開啟 Google Apps Script</a>
    <details><summary>③ 貼上並部署（只要做一次） ▾</summary><p class="sub">
      a. 檔案 Code.gs 的內容全部刪掉，貼上剛複製的程式，存檔<br>
      b. 右上「部署」→「新增部署作業」→ 類型選「網路應用程式」<br>
      c. 執行身分：<b>我</b>；誰可以存取：<b>所有人</b>（有密碼保護，只有這個 App 知道）<br>
      d. 按「部署」，第一次要授權：選帳號 → 進階 → 前往（不安全）→ 允許<br>
      e. 複製「網路應用程式網址」（結尾是 /exec），貼到下面</p></details>
    <label>網路應用程式網址</label><input id="syncurl" type="url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off">
    <button class="btn green stack" data-act="syncConnect">④ 連線</button>
    <details><summary>已經有設定碼（另一支手機／另一位負責人） ▾</summary>
      <textarea id="synccode" placeholder="貼上設定碼"></textarea>
      <button class="btn stack" data-act="syncJoin">用設定碼連線</button></details></div>`;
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
  [state.locked, state.pinned, state.events, state.extra, state.info].forEach(o => Object.keys(o).forEach(d => { if (!dates.includes(d)) delete o[d]; }));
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
// 產生「建立 Google 表單」的 Apps Script。題目名稱和匯入時認的欄位一致
function formScript(dates) {
  const title = `青崇敬拜團 vocal 服事意願（${dates[0].slice(0, 4)} ${md(dates[0])}–${md(dates[dates.length - 1])}）`;
  const J = JSON.stringify;
  return `// 青崇敬拜團：建立 vocal 服事意願表單。貼到 script.google.com，選 createForm 後按執行
function createForm() {
  var title = ${J(title)};
  var form = FormApp.create(title);
  form.setDescription('請勾選這一季可以服事的週六，天數越多越好排，不代表每天都會排到你。');
  form.setConfirmationMessage('收到了，謝謝！');
  form.addTextItem().setTitle('姓名').setRequired(true);
  form.addMultipleChoiceItem().setTitle('性別').setChoiceValues(['男', '女']).setRequired(true);
  form.addTextItem().setTitle('小組').setHelpText('沒有小組就填「無」').setRequired(true);
  form.addCheckboxItem().setTitle('這一季可以服事的日期')
    .setChoiceValues(${J(dates.map(md).concat(['我這一季可能要先pass QQ', '我是社青，可以隨意安排，再安排休假']))}).setRequired(true);
  form.addCheckboxItem().setTitle('這一季想服事的次數')
    .setHelpText('勾兩個數字代表都可以，例如勾「2次」和「3次」就是 2～3 次。')
    .setChoiceValues(['都可以', '1次', '2次', '3次', '4次']).setRequired(true);
  form.addParagraphTextItem().setTitle('注意事項').setHelpText('選填。例如固定不能的時段、想搭配的人').setRequired(false);
  var sheet = SpreadsheetApp.create(title + '（回覆）');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, sheet.getId());
  Logger.log('填寫連結（傳給大家）：' + form.getPublishedUrl());
  Logger.log('編輯表單：' + form.getEditUrl());
  Logger.log('回覆試算表（要設成「知道連結的人可檢視」，再貼回服事表 App）：' + sheet.getUrl());
}
`;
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

function openExtras(date) {
  const list = (state.extra || {})[date] || [];
  openSheet(`${md(date)}　其他服事`, `
    ${list.map((x, i) => `<div class="member"><span class="grow"><span class="name">${esc(x.role)}：${esc(x.name)}</span>${matchMember(x.name) ? `<br><span class="sub">就是 vocal 名單的 ${esc(matchMember(x.name).name)}，這週不排他、前後週盡量避開</span>` : ''}</span><button class="mini" data-act="extraDel" data-date="${date}" data-i="${i}">刪除</button></div>`).join('') || '<p class="sub">這週還沒有其他服事</p>'}
    <label>服事項目</label><input id="xrole" list="roles" placeholder="講員、鼓、吉他、司琴…" autocomplete="off">
    <datalist id="roles">${[...new Set(Object.values(state.extra || {}).flat().map(x => x.role).concat(['講員', '司琴', '鼓', '吉他', '貝斯', '主領', '司儀', '音控']))].map(r => `<option value="${esc(r)}">`).join('')}</datalist>
    <label>姓名</label><input id="xname" list="xnames" autocomplete="off">
    <datalist id="xnames">${state.members.map(m => `<option value="${esc(m.name)}">`).join('')}</datalist>
    <button class="btn primary stack" data-act="extraAdd" data-date="${date}">加入</button>`);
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
  const role = draft.__role || 'vocal', vocal = role === 'vocal';
  const t = vocal ? tally(draft) : null;
  const byYear = {};
  if (t) t.all.forEach(d => { (byYear[d.slice(0, 4)] ||= []).push(md(d)); });
  const seg = (field, options) => `<div class="seg">${options.map(([v, label]) =>
    `<button data-act="choose" data-field="${field}" data-v="${v}" class="${String(draft[field]) === v ? 'on' : ''}">${label}</button>`).join('')}</div>`;
  openSheet(`${esc(draft.name)}・${esc(roleName(role))}`, `
    <p class="sub">${esc(roleName(role))} 崗位的資料，只有團長和管理員看得到。姓名、性別、小組到「同工 → 所有人」改。</p>
    ${vocal ? `<div class="stats"><div class="stat"><b>${t.season}</b><span class="sub">本季</span></div>
      <div class="stat"><b>${t.year}</b><span class="sub">${state.start.slice(0, 4)} 年</span></div>
      <div class="stat"><b>${t.total}</b><span class="sub">歷史總計</span></div></div>` : ''}
    <label>本季狀態</label>${seg('pass', [['false', '可以排'], ['true', '先 pass（不排）']])}
    <label>服事方式</label>${seg('backup', [['false', '一般服事'], ['true', '只補位']])}
    <p class="sub">本來 pass、後來說可以補位：改成「可以排」＋「只補位」，再選日期。</p>
    <label>評分（${esc(roleName(role))}）</label>${seg('level', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']])}
    <p class="sub" id="lvhint">${LEVELS[draft.level || 3]}${draft.level ? '' : '（尚未評分，排班時當 3 分）'}</p>
    <label>想服事的次數（這季）</label>
    <div class="two"><select id="wmin">${['不限最少', 0, 1, 2, 3, 4].map(v => `<option value="${typeof v === 'number' ? v : ''}" ${(draft.want && draft.want.min === v) || (typeof v === 'string' && !(draft.want && draft.want.min != null)) ? 'selected' : ''}>${typeof v === 'number' ? '最少 ' + v + ' 次' : v}</option>`).join('')}</select>
    <select id="wmax">${['不限最多', 1, 2, 3, 4, 5, 6].map(v => `<option value="${typeof v === 'number' ? v : ''}" ${(draft.want && draft.want.max === v) || (typeof v === 'string' && !(draft.want && draft.want.max != null)) ? 'selected' : ''}>${typeof v === 'number' ? '最多 ' + v + ' 次' : v}</option>`).join('')}</select></div>
    <p class="sub">最多會當作上限，不會多排。例如表單填「2次、3次」就是最少 2、最多 3。</p>
    <label>評語／備註（${esc(roleName(role))}）</label><textarea id="pnote" placeholder="例如：音域、需要提早拿歌單、固定不能的時段">${esc(draft.note || '')}</textarea>
    <label>可以服事的日期（點一下切換）</label>
    <div class="days">${state.dates.map(d => `<button class="${draft.dates.includes(d) ? 'on' : ''}" data-act="toggleDay" data-date="${d}">${md(d)}</button>`).join('')}</div>
    <div class="row"><button class="mini grow" data-act="allDays" data-v="1">全選</button><button class="mini grow" data-act="allDays" data-v="">全不選</button></div>
    ${vocal ? `<details><summary>希望一起服事的人（${Object.keys(draft.with || {}).length} 位） ▾</summary>
      <p class="sub">點一下切換：不指定 → 盡量同週 → 一定要同週。「一定要同週」是${esc(draft.name || '這個人')}一定要有對方在才排，對方自己一個人也可以。</p>
      <div class="withs">${state.members.filter(x => x.id !== draft.id).map(x => withRow(x)).join('')}</div></details>
    <label>使用本系統以前的累計次數（計入歷史總計）</label><input id="pbase" type="number" inputmode="numeric" min="0" value="${draft.base || 0}">` : ''}
    ${(draft.log || []).length ? `<details class="log"><summary>異動紀錄（${draft.log.length}） ▾</summary>${draft.log.slice().reverse().map(x => `<p>${x.d.replace(/-/g, '/')}　${esc(x.t)}</p>`).join('')}</details>` : ''}
    ${vocal && t.all.length ? `<details><summary>服事紀錄（含已排定） ▾</summary>${Object.entries(byYear).reverse().map(([y, list]) => `<p class="sub"><b>${y} 年 ${list.length} 次</b><br>${list.join('、')}</p>`).join('')}</details>` : ''}
    <button class="btn primary stack" data-act="savePerson">儲存</button>`,
    '<button class="mini on" data-act="savePerson">儲存</button>');
}

// 基本資料：姓名、性別、小組、崗位（沒有評分和評語）
let bdraft = null;
function editBasic() {
  const exists = !!person(bdraft.id);
  const groups = [...new Set(everyone().map(m => m.group).filter(Boolean))];
  openSheet(exists ? esc(bdraft.name) : '新增同工', `
    <p class="sub">基本資料。評分、可服事時間、評語要到上面選崗位才能改。</p>
    <label>姓名</label><input id="bname" value="${esc(bdraft.name)}" autocomplete="off">
    <label>性別</label><div class="seg">${[['M', '男'], ['F', '女']].map(([v, t]) => `<button data-act="bgender" data-v="${v}" class="${bdraft.gender === v ? 'on' : ''}">${t}</button>`).join('')}</div>
    <label>所在小組</label><input id="bgroup" value="${esc(bdraft.group || '')}" list="groups" autocomplete="off">
    <datalist id="groups">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    <label>服事崗位（可複選）</label>
    <div class="days">${allRoles().map(r => `<button class="${bdraft.roles.includes(r) ? 'on' : ''}" data-act="brole" data-role="${esc(r)}">${esc(roleName(r))}</button>`).join('')}</div>
    <div class="row" style="margin-top:8px"><input class="grow" id="newrole" placeholder="新增崗位名稱（例如 Drum）" autocomplete="off"><button class="mini" data-act="addRole">新增</button></div>
    ${isAdmin() ? `<label>登入身分（只有管理員能設定）</label>
    <select id="bleader"><option value="">一般同工（只能看服事表）</option><option value="admin" ${leaderOf(bdraft.id) === 'admin' ? 'selected' : ''}>管理員</option>${allRoles().map(r => `<option value="${esc(r)}" ${leaderOf(bdraft.id) === r ? 'selected' : ''}>${esc(roleName(r))} 總召</option>`).join('')}</select>
    <p class="sub">總召要先把設定碼私訊給他，他第一次登入時會自己設定密碼。${(state.accounts || {})[bdraft.id] ? '' : ''}</p>
    ${(state.accounts || {})[bdraft.id] ? `<button class="btn stack" data-act="resetPw" data-id="${bdraft.id}">重設他的密碼</button>` : ''}` : ''}
    <button class="btn primary stack" data-act="saveBasic">儲存</button>
    ${exists ? '<button class="btn danger stack" data-act="deleteBasic">刪除這位同工</button>' : ''}`,
    '<button class="mini on" data-act="saveBasic">儲存</button>');
}

const WITH = { '': ['不指定', ''], prefer: ['盡量同週', 'prefer'], need: ['一定要同週', 'need'] };
const withRow = x => { const k = (draft.with || {})[x.id] || ''; return `<button class="${k}" data-act="cycleWith" data-id="${x.id}"><span>${esc(x.name)}<span class="sub">${x.group ? '・' + esc(x.group) : ''}</span></span><b>${WITH[k][0]}</b></button>`; };

// 排班動畫：四子棋（男生一色、女生一色，隨機掉落，連成四子有特效）。下方白鶴與薩摩耶原地奔跑，前方是十字架
function playShuffle(done) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
  const COLS = 7, ROWS = 6, TOTAL = 5400, DROP = 500;
  // 先把整局模擬好：每顆棋子的顏色、落在哪一欄，以及第一次連成四子的時間點
  // 只放有設定性別的人；棋子上寫名字最後一個字（皓予 → 予）。還沒設性別的先不放
  const base = state.members.filter(m => m.gender === 'M' || m.gender === 'F').map(m => ({ g: m.gender, ch: [...m.name].slice(-1)[0] || '' }));
  const pool = base.length ? base.slice() : [{ g: 'M', ch: '' }, { g: 'F', ch: '' }];
  while (pool.length < 14) pool.push(pool[pool.length % Math.max(1, base.length || 2)]);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const picked = pool.slice(0, 28), chars = picked.map(x => x.ch);
  const colors = picked.map(x => x.g);
  const grid = Array.from({ length: COLS }, () => []);
  const run = (col, row, color) => {            // 這顆棋子放下後，四個方向各連幾顆
    let best = { n: 1, cells: [[col, row]] };
    [[1, 0], [0, 1], [1, 1], [1, -1]].forEach(([dc, dr]) => {
      const cells = [[col, row]];
      for (const sgn of [1, -1]) for (let k = 1; k < 4; k++) {
        const c = col + dc * k * sgn, r = row + dr * k * sgn;
        if (c < 0 || c >= COLS || r < 0 || grid[c][r] !== color) break;
        cells.push([c, r]);
      }
      if (cells.length > best.n) best = { n: cells.length, cells };
    });
    return best;
  };
  const plays = [];
  let win = null;
  for (const color of colors) {
    const open = grid.map((g, c) => c).filter(c => grid[c].length < ROWS);
    if (!open.length) break;
    let col = open[Math.floor(Math.random() * open.length)];
    if (Math.random() < 0.5) {                  // 有時候「聰明」一點，讓連線比較常出現
      const scored = open.map(c => [c, run(c, grid[c].length, color).n]).sort((a, b) => b[1] - a[1]);
      if (scored[0][1] >= 3) col = scored[0][0];
    }
    const row = grid[col].length;
    grid[col][row] = color;
    plays.push({ col, row, color, ch: chars[plays.length] });
    const r = run(col, row, color);
    if (r.n >= 4) { win = { at: plays.length - 1, cells: r.cells }; break; }
  }
  const gap = Math.min(300, 3900 / Math.max(plays.length, 1));
  const cell = (col, row) => `left:calc(var(--c)*${col});top:calc(var(--c)*${ROWS - 1 - row});--r:${ROWS - 1 - row}`;
  const pieces = plays.map((p, i) => `<div class="pc g${p.color}" data-c="${p.col}" data-r="${p.row}" style="${cell(p.col, p.row)};animation-delay:${(i * gap).toFixed(0)}ms"><i>${esc(p.ch)}</i></div>`).join('');
  const box = document.createElement('div');
  box.className = 'loading';
  box.innerHTML = `<div class="c4"><div class="pcs">${pieces}</div><div class="grid"></div></div>
    <div class="road"><div class="bush"></div><div class="ground"></div><div class="dashes"></div>
      <div class="rider crane">${Art.flyCrane()}</div><div class="rider dog">${Art.runDog()}</div>
      <img class="cross" src="img/cross.png" alt=""></div>`;
  document.body.append(box);
  if (win) {
    setTimeout(() => {
      const c4 = box.querySelector('.c4');
      win.cells.forEach(([c, r]) => { const el = box.querySelector(`.pc[data-c="${c}"][data-r="${r}"]`); if (el) el.classList.add('win'); });
      const pt = ([c, r]) => [(c + .5) / COLS * 100, (ROWS - 1 - r + .5) / ROWS * 100];
      const xs = win.cells.map(pt).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const [x1, y1] = xs[0], [x2, y2] = xs[xs.length - 1];
      c4.insertAdjacentHTML('beforeend', `<svg class="line" viewBox="0 0 100 100" preserveAspectRatio="none"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" vector-effect="non-scaling-stroke"/></svg>`);
      for (let k = 0; k < 10; k++) c4.insertAdjacentHTML('beforeend', `<span class="spark" style="left:${x1 + (x2 - x1) * k / 9}%;top:${y1 + (y2 - y1) * k / 9}%;--dx:${(Math.random() - .5) * 90}px;--dy:${(Math.random() - .8) * 80}px;animation-delay:${k * 40}ms">✦</span>`);
    }, plays.length * gap + DROP - 60);
  }
  const finish = () => { if (!box.isConnected) return; box.remove(); done(); };
  setTimeout(finish, TOTAL);
}

function scheduleText() {
  return '青崇敬拜團服事表\n' + state.dates.map(d => {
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
  syncScript() {
    sync = sync || {};
    sync.token ||= randomToken(); saveSync();
    copy(syncScript(sync.token));
  },
  async syncConnect() {
    const url = $('#syncurl').value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/.test(url)) return alert('網址不對。要貼「網路應用程式網址」，開頭是 https://script.google.com/macros/s/，結尾是 /exec');
    if (!sync || !sync.token) return alert('請先按「① 複製同步程式」，貼到 Google 部署之後再連線（密碼是跟程式一起產生的）。');
    sync.url = url; sync.base = 0; saveSync();
    await finishConnect();
  },
  async syncJoin() {
    try {
      const c = JSON.parse(decodeURIComponent(escape(atob($('#synccode').value.trim().replace(/^青崇同步[:：]/, '')))));
      if (!c.u || !c.t) throw new Error('bad');
      sync = { url: c.u, token: c.t, base: 0 }; saveSync();
    } catch (e) { return alert('設定碼不對，請整段複製貼上'); }
    await finishConnect();
  },
  syncNow() { syncStart(); toast('同步中…'); },
  async publish() {
    if (!state.generated && !confirm('還沒排班，團員會看到空的服事表。要發布嗎？')) return;
    try {
      await cloud({ op: 'publish', pub: buildPub() });
      sync.pubAt = state.updatedAt || Date.now(); sync.pubAtTime = Date.now(); saveSync();
      render(); toast('已發布，團員重新開啟就看得到');
    } catch (e) {
      alert(/op/.test(e.message) ? '同步程式是舊版，需要更新一次：到「設定」→「雲端同步」按「更新同步程式」，貼到 Apps Script 後，「部署」→「管理部署作業」→ 鉛筆 → 版本選「新版本」→ 部署。網址不變。' : '發布失敗：' + e.message);
    }
  },
  memberLink() {
    const id = (sync.url.match(/\/s\/([\w-]+)\/exec/) || [])[1];
    const base = location.hostname.endsWith('github.io') ? location.origin + location.pathname : 'https://rainy-xhy.github.io/worship-roster/';
    copy(`青崇敬拜團服事表（用姓名登入）：\n${typeof PUB_ID !== 'undefined' && PUB_ID ? base : base + '?v=' + id}\n用 Safari 打開後，點下面的分享鈕 →「加入主畫面」，之後就像 App 一樣打開。`);
  },
  ics() {
    const data = leaderReal() ? buildPub() : pub, me = ident ? ident.name : '';
    const d2 = data || (pub || buildPub());
    const lead = Number(localStorage.getItem('worship-lead') || 2);
    const pad = n => String(n).padStart(2, '0');
    const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//青崇敬拜團//服事表//ZH', 'CALSCALE:GREGORIAN'];
    d2.weeks.forEach(w => {
      const rs = (w.t.includes(me) ? ['vocal'] : []).concat(w.x.filter(y => sameName(y[1], me)).map(y => y[0]));
      if (!rs.length) return;
      const day = w.d.replace(/-/g, ''), start = w.pr && /^\d{1,2}:\d{2}/.test(w.pr) ? w.pr.match(/^(\d{1,2}):(\d{2})/) : null;
      const sh = start ? pad(start[1]) + start[2] : '1630';
      const team = w.t.filter(n => n !== me).join('、');
      out.push('BEGIN:VEVENT', `UID:${day}-${encodeURIComponent(me)}@worship-roster`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`,
        `DTSTART:${day}T${sh}00`, `DTEND:${day}T180000`, `SUMMARY:青崇服事（${rs.join('、')}）`, 'LOCATION:新竹靈糧堂 二館B2會堂',
        `DESCRIPTION:${(team ? '同工：' + team : '').replace(/,/g, '，')}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:青崇服事提醒', `TRIGGER:-P${lead}DT0H0M0S`, 'END:VALARM', 'END:VEVENT');
    });
    out.push('END:VCALENDAR');
    if (out.length <= 5) return alert('本季目前沒有排到你，沒有東西可以加。');
    const file = new File([out.join('\r\n')], '青崇服事.ics', { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = '青崇服事.ics'; a.click();
  },
  asMember() { sessionStorage.setItem('as-member', '1'); render(); window.scrollTo(0, 0); },
  backLeader() { sessionStorage.removeItem('as-member'); render(); },
  loginName() {
    login.input = $('#lname').value.trim();
    login.err = '';
    const r = lookup(login.input);
    if (!login.input) login.err = '請輸入姓名';
    else if (!r) login.err = '請用團長給你的連結開啟這個 App。';
    else if (!r || !r.list.length) login.err = `找不到「${login.input}」。請輸入全名；還是找不到請聯絡團長。`;
    if (login.err) return render();
    if (r.sure) return actions.loginChoose(r.list[0]);
    login.cands = r.list; login.step = 'pick'; render();
  },
  loginPick({ i }) { actions.loginChoose(login.cands[Number(i)]); },
  loginBack() { resetLogin(); render(); },
  loginChoose(p) {
    let leader = !!p.leader;
    // 這支手機上有資料、但還沒有任何管理員：第一個登入的人就是管理員
    if (hasLocalData() && p.id && !Object.values(state.leaders || {}).includes('admin')) {
      if (!confirm(`目前還沒有管理員。要把「${p.name}」設為管理員嗎？`)) return;
      (state.leaders ||= {})[p.id] = 'admin'; save(); leader = true;
    }
    if (!leader) { ident = { id: p.id, name: p.name, group: p.group, kind: 'member' }; saveIdent(); resetLogin(); render(); return; }
    login.person = p;
    login.step = hasLocalData() && p.id ? 'pw' : 'code';
    login.err = '';
    render();
  },
  async loginLoad() {
    try {
      const c = JSON.parse(decodeURIComponent(escape(atob($('#logincode').value.trim().replace(/^青崇同步[:：]/, '')))));
      if (!c.u || !c.t) throw new Error('bad');
      sync = { url: c.u, token: c.t, base: 0 }; saveSync();
    } catch (e) { login.err = '設定碼不對，請整段複製貼上'; return render(); }
    await finishConnect();
    if (!hasLocalData()) { login.err = '連線成功，但雲端還沒有資料。'; return render(); }
    render();
  },
  async loginCode() {
    try {
      const c = JSON.parse(decodeURIComponent(escape(atob($('#logincode').value.trim().replace(/^青崇同步[:：]/, '')))));
      if (!c.u || !c.t) throw new Error('bad');
      sync = { url: c.u, token: c.t, base: 0 }; saveSync();
    } catch (e) { login.err = '設定碼不對，請整段複製貼上'; return render(); }
    await finishConnect();
    const p = everyone().find(x => x.name === login.person.name);
    if (!hasLocalData() || !p) { login.err = '連線成功，但讀不到你的資料。請向管理員確認。'; return render(); }
    login.person = { ...login.person, id: p.id }; login.step = 'pw'; login.err = ''; render();
  },
  async loginPw() {
    const id = login.person.id, acc = (state.accounts || {})[id], pw = $('#lpw').value;
    if (!acc) {
      if (pw.length < 4) { login.err = '密碼至少 4 個字'; return render(); }
      if (pw !== $('#lpw2').value) { login.err = '兩次輸入的密碼不一樣'; return render(); }
      const salt = randomToken().slice(0, 12);
      (state.accounts ||= {})[id] = { salt, hash: await hashPw(pw, salt) };
      save();
    } else if (await hashPw(pw, acc.salt) !== acc.hash) { login.err = '密碼不對'; return render(); }
    const p = person(id);
    ident = { id, name: login.person.name, group: (p && p.group) || login.person.group || '', kind: 'leader' }; saveIdent();
    resetLogin(); tab = 'table'; render();
  },
  acctMenu() {
    const k = leaderReal() ? leaderOf(ident.id) : '';
    const who = !leaderReal() ? '團員' : k === 'admin' ? '管理員' : k ? esc(roleName(k)) + ' 總召' : '總召';
    openSheet('目前登入', `<div class="member"><span class="avatar ${(isVocalLike(ident.id) || {}).gender || ''}">${esc([...ident.name].slice(-1)[0])}</span>
      <span class="grow"><span class="name">${esc(ident.name)}</span><br><span class="sub">${ident.group ? esc(ident.group) + '・' : ''}${who}</span></span></div>
      ${leaderReal() && (state.accounts || {})[ident.id] ? `<button class="btn stack" data-act="changePw">改密碼</button>` : ''}
      <p class="sub">不是你的話，登出後重新輸入姓名。</p>
      <button class="btn danger stack" data-act="logout">登出</button>`);
  },
  changePw() {
    openSheet('改密碼', `<label class="field">目前密碼<input id="pw0" type="password" autocomplete="current-password"></label>
      <label class="field">新密碼（至少 4 個字）<input id="pw1" type="password" autocomplete="new-password"></label>
      <label class="field">再輸入一次新密碼<input id="pw2" type="password" autocomplete="new-password"></label>
      <p class="sub" id="pwerr" style="color:var(--danger,#b23a2e)"></p>
      <button class="btn primary stack" data-act="savePw">儲存新密碼</button>`);
  },
  async savePw() {
    const err = t => { $('#pwerr').textContent = t; }, acc = (state.accounts || {})[ident.id];
    if (!acc) return err('找不到你的密碼紀錄');
    if (await hashPw($('#pw0').value, acc.salt) !== acc.hash) return err('目前密碼不對');
    const n = $('#pw1').value;
    if (n.length < 4) return err('新密碼至少 4 個字');
    if (n !== $('#pw2').value) return err('兩次輸入的新密碼不一樣');
    const salt = randomToken().slice(0, 12);
    state.accounts[ident.id] = { salt, hash: await hashPw(n, salt) };
    save(); closeSheet(); toast('密碼已更新');
  },
  logout() { closeSheet(); ident = null; saveIdent(); sessionStorage.removeItem('as-member'); resetLogin(); render(); window.scrollTo(0, 0); },
  resetPw({ id }) {
    if (!confirm('重設這位的密碼？他下次登入時要重新設定。')) return;
    delete state.accounts[id]; save(); toast('已重設');
  },
  syncScriptUpdate() { copy(syncScript(sync.token)); },
  syncCode() { copy('青崇同步：' + syncCodeText()); },
  syncOff() { if (!confirm('關閉這支手機的同步？雲端上的資料會保留。')) return; sync = null; saveSync(); render(); },
  useCloud() { if (pendingCloud) applyCloud(pendingCloud); },
  async useLocal() { closeSheet(); await push(true); toast(sync.error ? '上傳失敗' : '已用這支手機的資料蓋掉雲端'); },
  gformScript() {
    const dates = saturdays($('#fstart').value || nextSeason().start, $('#fend').value || nextSeason().end);
    const skip = Importer.parseDates($('#fskip').value, dates).dates;
    const use = dates.filter(d => !skip.includes(d));
    if (!use.length) return alert('日期範圍不正確');
    copy(formScript(use));
  },
  async loadSheet() {
    const url = $('#sheeturl').value.trim();
    state.sheetUrl = url; save();
    try { loadTable(await fetchSheet(url), '試算表'); }
    catch (e) { alert(e.message); }
  },
  async loadOther() {
    const url = $('#otherurl').value.trim();
    state.otherUrl = url; save();
    let text;
    try { text = await fetchSheet(url); } catch (e) { return alert(e.message); }
    const r = Importer.parseWeekSheet(Importer.parseTable(text), state.start);
    if (!r) return alert('認不出這份表。第一列要是日期（例如 1月2日），第一欄是項目（講員、KB1、音控…）。');
    otherPlan = r;
    const closed = r.dates.filter(d => r.weeks[d].noService && state.dates.includes(d));
    const hits = new Map();
    r.entries.forEach(x => { const m = matchMember(x.name); if (m) (hits.get(m.name) || hits.set(m.name, []).get(m.name)).push(`${md(x.date)} ${x.role}`); });
    const vague = [...new Set(r.entries.map(x => x.name))].filter(n => !matchMember(n) && n.length >= 2 && state.members.filter(m => m.name.endsWith(n)).length > 1);
    openSheet('其他位置服事表', `
      <p class="sub">讀到 ${r.dates.length} 週、${r.entries.length} 筆服事，項目：${esc(r.roles.join('、'))}。助唱（vocal）不匯入，由這裡排。</p>
      ${closed.length ? `<div class="warn">${closed.map(md).join('、')} 這表上沒有聚會時間（${esc(closed.map(d => r.weeks[d].theme).filter(Boolean).join('、') || '休息')}）。匯入時會從 vocal 本季拿掉這幾週。</div>` : ''}
      <p class="sub"><b>和 vocal 名單同一個人（會避開撞班）：</b><br>${hits.size ? [...hits].map(([n, l]) => `${esc(n)}：${esc(l.join('、'))}`).join('<br>') : '沒有'}</p>
      ${vague.length ? `<div class="warn">這些名字對到不只一位 vocal，沒辦法判斷是誰：${esc(vague.join('、'))}。要避開撞班，請把表上改成全名。</div>` : ''}
      <button class="btn primary stack" data-act="doOther">匯入（取代之前匯入的其他服事）</button>`);
  },
  doOther() {
    const r = otherPlan; if (!r) return;
    const closed = r.dates.filter(d => r.weeks[d].noService && state.dates.includes(d));
    if (closed.length) {
      state.dates = state.dates.filter(d => !closed.includes(d));
      ['schedule', 'locked', 'pinned', 'events'].forEach(k => closed.forEach(d => delete state[k][d]));
    }
    state.extra = {}; state.info = {};
    state.crew ||= [];
    let added = 0;
    r.entries.forEach(x => {
      if (x.role === '講員') return;
      const pos = positionOf(x.role);
      if (!(state.roleOrder ||= []).includes(pos)) state.roleOrder.push(pos);
      let p = matchPerson(x.name);
      if (!p) { p = { id: newId(), name: x.name, gender: '', group: '', roles: [], pos: {} }; state.crew.push(p); added++; }
      p.roles ||= [];
      if (!p.roles.includes(pos)) p.roles.push(pos);
    });
    r.entries.filter(x => state.dates.includes(x.date)).forEach(x => (state.extra[x.date] ||= []).push({ role: x.role, name: x.name }));
    state.dates.forEach(d => {
      const w = r.weeks[d];
      if (w && (w.theme || w.practice || w.songs.length)) state.info[d] = { theme: w.theme || '', practice: w.practice || '', songs: w.songs };
    });
    otherPlan = null; save(); render(); closeSheet();
    toast(`已匯入，新增 ${added} 位同工${state.generated ? '。建議重新排班' : ''}`);
  },
  importExtras() {
    const { entries, unknown } = Importer.parseExtras($('#extratext').value, state.dates);
    if (!entries.length) return alert('沒有讀到可用的資料。請確認日期在本季內，格式像「4/3 講員 王牧師」。');
    state.extra ||= {};
    entries.forEach(x => {
      const list = (state.extra[x.date] ||= []);
      if (!list.some(y => y.role === x.role && y.name === x.name)) list.push({ role: x.role, name: x.name });
    });
    save(); render();
    const hit = entries.filter(x => matchMember(x.name));
    openSheet(`加入 ${entries.length} 筆其他服事`, `<p class="sub">其中 ${hit.length} 筆和 vocal 名單的人同名，排班會避開：${esc([...new Set(hit.map(x => x.name))].join('、') || '無')}</p>
      ${unknown.length ? `<div class="warn">這些沒讀懂或不在本季：${esc(unknown.join('、'))}</div>` : ''}
      <p class="sub">${state.generated ? '已經排好的班不會自動改，要到「服事表」重新排班（鎖定的週不變）；紅色警告會先提醒衝突。' : ''}</p>
      <button class="btn primary stack" data-act="goTable">去服事表</button>`);
  },
  clearExtras() { if (confirm('清除全部其他服事（含主題、團練時段、歌曲）？')) { state.extra = {}; state.info = {}; save(); render(); } },
  extras({ date }) { openExtras(date); },
  extraAdd({ date }) {
    const role = $('#xrole').value.trim(), name = $('#xname').value.trim();
    if (!role || !name) return alert('請填服事項目和姓名');
    ((state.extra ||= {})[date] ||= []).push({ role, name });
    save(); render(); openExtras(date);
  },
  extraDel({ date, i }) {
    state.extra[date].splice(Number(i), 1);
    if (!state.extra[date].length) delete state.extra[date];
    save(); render(); openExtras(date);
  },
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
    state.schedule = Scheduler.generate({ dates: state.dates, members: state.members, locked, pinned: state.pinned, before: before(), extra: extraIds(), backupAtLeastOnce: state.backupOnce, seed: state.seed });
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
  pfilter({ v }) { pfilter = v; query = ''; render(); },
  basic({ id }) { const p = person(id); bdraft = { id, name: p.name, gender: p.gender || '', group: p.group || '', roles: rolesOf(p) }; editBasic(); },
  newPerson() { bdraft = { id: newId(), name: '', gender: '', group: '', roles: pfilter === 'all' ? [] : [pfilter] }; editBasic(); },
  bgender({ v }, btn) { bdraft.gender = v; [...btn.parentNode.children].forEach(b => b.classList.toggle('on', b === btn)); },
  brole({ role }, btn) {
    const i = bdraft.roles.indexOf(role);
    if (i >= 0) bdraft.roles.splice(i, 1); else bdraft.roles.push(role);
    btn.classList.toggle('on');
  },
  addRole() {
    const r = $('#newrole').value.trim();
    if (!r) return;
    bdraft.name = $('#bname').value; bdraft.group = $('#bgroup').value;
    if (r !== 'vocal') (state.roleOrder ||= []).includes(r) || state.roleOrder.push(r);
    if (!bdraft.roles.includes(r)) bdraft.roles.push(r);
    editBasic();
  },
  saveBasic() {
    const name = $('#bname').value.trim(), group = $('#bgroup').value.trim();
    if (!name) return alert('請填姓名');
    if (everyone().some(x => x.id !== bdraft.id && x.name === name)) return alert('已經有同名的人了，請加上姓或區別');
    let p = person(bdraft.id);
    const wasVocal = p ? isVocalP(p) : false, wantVocal = bdraft.roles.includes('vocal');
    const others = bdraft.roles.filter(r => r !== 'vocal');
    if (p && wasVocal && !wantVocal && !confirm(`把 ${p.name} 從 vocal 移除？他在 vocal 的服事表和歷史紀錄裡的名字會拿掉，vocal 的評分和評語也會清掉。`)) return;
    if (!p) p = { id: bdraft.id };
    Object.assign(p, { name, gender: bdraft.gender, group, roles: others });
    others.forEach(r => (state.roleOrder ||= []).includes(r) || state.roleOrder.push(r));
    state.crew ||= [];
    if (wantVocal && !isVocalP(p)) {
      state.crew = state.crew.filter(x => x.id !== p.id);
      state.members.push(Object.assign({ backup: false, pass: false, dates: [], with: {} }, p));
    } else if (!wantVocal && isVocalP(p)) {
      state.members = state.members.filter(x => x.id !== p.id);
      [state.schedule, state.history, state.pinned].forEach(o => Object.keys(o).forEach(d => { o[d] = o[d].filter(x => x !== p.id); }));
      state.members.forEach(m => { if (m.with) delete m.with[p.id]; });
      state.crew.push({ id: p.id, name, gender: bdraft.gender, group, roles: others, pos: p.pos || {} });
    } else if (!wantVocal && !state.crew.includes(p)) state.crew.push(p);
    if (isAdmin() && $('#bleader')) {
      const v = $('#bleader').value, was = leaderOf(p.id);
      if (was === 'admin' && v !== 'admin' && Object.values(state.leaders).filter(x => x === 'admin').length <= 1) alert('至少要保留一位管理員，這個人的身分沒有改。');
      else if (v) (state.leaders ||= {})[p.id] = v;
      else if (state.leaders) delete state.leaders[p.id];
    }
    save(); closeSheet(); render(); toast('已儲存');
  },
  deleteBasic() {
    if (!confirm(`刪除 ${bdraft.name}？服事表和歷史紀錄裡的名字也會拿掉。`)) return;
    const id = bdraft.id;
    state.members = state.members.filter(m => m.id !== id);
    state.crew = (state.crew || []).filter(m => m.id !== id);
    [state.schedule, state.history, state.pinned].forEach(o => Object.keys(o).forEach(d => { o[d] = o[d].filter(x => x !== id); }));
    state.members.forEach(m => { if (m.with) delete m.with[id]; });
    save(); closeSheet(); render();
  },
  posEdit({ id, role }) {
    if (!canRole(role)) return alert(`${roleName(role)} 崗位的評分、可服事時間和評語，只有 ${roleName(role)} 總召和管理員看得到、改得到。`);
    const p = person(id);
    if (role === 'vocal') draft = JSON.parse(JSON.stringify(p));
    else draft = { id, name: p.name, __role: role, dates: [], ...JSON.parse(JSON.stringify(rec(p, role))) };
    draft.with ||= {}; draft.dates ||= [];
    editPerson();
  },
  choose({ field, v }, btn) {
    draft[field] = field === 'backup' || field === 'pass' ? v === 'true' : field === 'level' ? Number(v) : v;
    if (field === 'level') $('#lvhint').textContent = LEVELS[draft.level];
    [...btn.parentNode.children].forEach(b => b.classList.toggle('on', b === btn));
  },
  cycleWith({ id }, btn) {
    const order = ['', 'prefer', 'need'];
    const next = order[(order.indexOf(draft.with[id] || '') + 1) % 3];
    if (next) draft.with[id] = next; else delete draft.with[id];
    btn.className = next;
    btn.querySelector('b').textContent = WITH[next][0];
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
    draft.note = $('#pnote').value.trim();
    const wmin = $('#wmin').value, wmax = $('#wmax').value;
    draft.want = wmin === '' && wmax === '' ? null : { min: wmin === '' ? null : Number(wmin), max: wmax === '' ? null : Number(wmax) };
    if (draft.want && draft.want.min != null && draft.want.max != null && draft.want.min > draft.want.max) return alert('想服事次數：最少不能比最多還多');
    const role = draft.__role || 'vocal';
    const p = person(draft.id);
    if (role !== 'vocal') {
      const r = rec(p, role), keep = ['pass', 'backup', 'level', 'want', 'note', 'dates'];
      const was = `${r.pass ? 'pass' : r.backup ? '補位' : '一般'}・${(r.dates || []).length} 天・${wantText(r.want)}`;
      keep.forEach(k => { r[k] = draft[k]; });
      const now = `${r.pass ? 'pass' : r.backup ? '補位' : '一般'}・${(r.dates || []).length} 天・${wantText(r.want)}`;
      if (was !== now) logChange(r, `手動調整：${was} → ${now}`);
      save(); closeSheet(); render(); toast('已儲存');
      return;
    }
    draft.base = Math.max(0, Math.floor(Number($('#pbase').value) || 0));
    draft.flex = draft.flex && draft.dates.length >= state.dates.length;
    const i = state.members.findIndex(m => m.id === draft.id);
    const old = state.members[i];
    const was = seasonSummary(old), now = seasonSummary(draft);
    if (was !== now) logChange(draft, `手動調整：${was} → ${now}`);
    else if (old.dates.join() !== draft.dates.join()) logChange(draft, '手動調整可服事日期');
    if ((old.level || 0) !== (draft.level || 0)) logChange(draft, `評分改為 ${draft.level} 分`);
    state.members[i] = draft;
    save(); closeSheet(); render(); toast('已儲存');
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
    ['schedule', 'locked', 'pinned', 'events', 'extra', 'info'].forEach(k => delete (state[k] || {})[date]);
    save(); render();
  },
  copyDates: () => copy(state.dates.map(md).join('\n')),
  backupOnce({ v }) { state.backupOnce = !!v; save(); render(); },
  readPaste() { loadTable($('#paste').value, '貼上的內容'); },
  doImport() {
    const cols = {};
    for (const k of ['name', 'gender', 'dates', 'mode', 'group', 'note', 'want', 'stamp']) cols[k] = Number($('#col-' + k).value);
    if (cols.name < 0 || cols.dates < 0) return alert('姓名、日期欄都要選');
    // 表單日期沒有年份，用時間戳記推算；找出整份表單出現過的週六
    const found = Importer.findDates(importRows, cols, Number(state.start.slice(0, 4))).filter(d => fromIso(d).getDay() === 6);
    if (found.length && found.some(d => !state.dates.includes(d))) {
      if (!confirm(`表單的日期是 ${found[0].replace(/-/g, '/')} 到 ${found[found.length - 1].replace(/-/g, '/')}（共 ${found.length} 天），和目前的季別不一樣。要把本季改成這段嗎？（目前的服事表會存進歷史紀錄）`)) return;
      clearDemo();
      applySeason(found[0], found[found.length - 1]);
    }
    const skipped = found.length ? state.dates.filter(d => !found.includes(d)) : [];
    if (skipped.length && confirm(`${skipped.map(md).join('、')} 表單裡沒有這幾天（可能沒有青崇）。要從本季拿掉嗎？\n\n按「確定」拿掉，按「取消」保留（保留的話，標「可以隨意安排」的人會被排到那幾天）。`)) {
      state.dates = state.dates.filter(d => found.includes(d));
      ['schedule', 'locked', 'pinned', 'events', 'extra', 'info'].forEach(k => skipped.forEach(d => { delete (state[k] || {})[d]; }));
    }
    const { people, problems, noGender } = Importer.readResponses(importRows, cols, state.dates);
    const existing = people.filter(p => state.members.some(m => m.name === p.name));
    if (existing.length && !confirm(`${existing.map(p => p.name).join('、')} 已經在名單裡，日期、次數、狀態會用表單內容更新（評分、性別、同週設定、注意事項保留），並記在異動紀錄。繼續？`)) return;
    clearDemo();
    const stillMissing = [];
    people.forEach(p => {
      let m = state.members.find(x => x.name === p.name);
      const c = !m && (state.crew || []).find(x => x.name === p.name);
      if (c) { state.crew = state.crew.filter(x => x !== c); m = Object.assign({ with: {} }, c); state.members.push(m); }
      const was = m ? seasonSummary(m) : '';
      if (m) { if (!p.note) delete p.note; Object.assign(m, p); }
      else { m = { id: newId(), with: {}, ...p }; state.members.push(m); }
      const now = seasonSummary(m);
      logChange(m, m && was ? (was === now ? '匯入表單回覆（無變化）' : `匯入表單回覆：${was} → ${now}`) : `匯入表單回覆：${now}`);
      if (!m.gender) stillMissing.push(m.name);
    });
    state.members.forEach(m => { if (!m.gender) m.gender = ''; });
    importRows = null; importFile = ''; save(); render();
    const passed = people.filter(p => p.pass).map(p => p.name), flex = people.filter(p => p.flex && !p.pass).map(p => p.name);
    const unrated = state.members.filter(m => !m.level).length;
    openSheet(`匯入 ${people.length} 人`, `
      <p class="sub">本季 ${state.dates.length} 週・先 pass ${passed.length} 人${flex.length ? `・可隨意安排 ${flex.length} 人（${esc(flex.join('、'))}）` : ''}</p>
      ${problems.map(p => `<div class="warn">${esc(p)}</div>`).join('')}
      ${stillMissing.length ? `<div class="warn">還沒有性別（影響男女平衡）：${esc(stillMissing.join('、'))}。請到「同工」補上。</div>` : ''}
      ${unrated ? `<div class="warn">${unrated} 人還沒有評分（排班時暫當 3 分）。</div>` : ''}
      <p class="sub">pass 的人本季不會排。之後有人改變主意，到「同工」選 Vocal 改狀態就好，並會留下紀錄。</p>
      <button class="btn primary stack" data-act="goPeople">去「同工」補性別和評分</button>
      <button class="btn stack" data-act="goTable">直接去服事表排班</button>`);
  },
  goPeople() { closeSheet(); actions.tab({ v: 'people' }); },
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
    if (!isAdmin()) return toast('只有管理員能清除全部資料');
    wipeBacked = false;
    openSheet('清除全部資料', `<p class="sub">這會清掉所有人員、服事表和歷史紀錄；雲端同步開著的話，雲端上的目前資料也會被換成空白（雲端硬碟裡每天的備份檔還在）。</p>
      <p><b>① 先下載備份檔到這支裝置</b></p>
      <button class="btn stack" id="wipeBk" data-act="wipeBackup">下載備份檔</button>
      <p style="margin-top:14px"><b>② 輸入「清除」兩個字確認</b></p>
      <input id="wipeTxt" autocomplete="off" placeholder="清除">
      <button class="btn danger stack" data-act="wipeGo">清除全部資料</button>`);
  },
  async wipeBackup() {
    const name = `服事表備份-${iso(new Date())}-清除前.json`;
    const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    wipeBacked = true;
    const b = $('#wipeBk'); if (b) b.textContent = '已下載「' + name + '」（請確認檔案真的存在）';
  },
  wipeGo() {
    if (!wipeBacked) return alert('還沒下載備份檔，不能清除。請先按「① 下載備份檔」。');
    if (($('#wipeTxt').value || '').trim() !== '清除') return alert('請在欄位輸入「清除」兩個字。');
    closeSheet(); state = defaultState(); save(); render(); toast('已清除');
  }
};
let wipeBacked = false;

// 讀 Google 試算表（先 fetch，被擋就用 script 標籤），回傳 CSV 文字
async function fetchSheet(url) {
  const m = url.match(/\/d\/([\w-]+)/);
  if (!m) throw new Error('網址不對，請貼上 Google 試算表的網址（docs.google.com/spreadsheets/d/…）');
  const gid = (url.match(/[#&?]gid=(\d+)/) || [])[1];
  const base = `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?${gid ? 'gid=' + gid + '&' : ''}`;
  let why = '';
  try {
    const r = await fetch(base + 'tqx=out:csv');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const text = await r.text();
    if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('需要登入');
    return text;
  } catch (e) { why = String(e.message || e); }
  try {
    const data = await new Promise((ok, no) => {
      const cb = '__gv' + Date.now(), tag = document.createElement('script');
      const done = () => { delete window[cb]; tag.remove(); };
      window[cb] = d => { done(); ok(d); };
      tag.onerror = () => { done(); no(new Error('載入失敗')); };
      setTimeout(() => { if (window[cb]) { done(); no(new Error('逾時')); } }, 10000);
      tag.src = base + `tqx=out:json;responseHandler:${cb}`;
      document.head.append(tag);
    });
    if (data.status !== 'ok') throw new Error((data.errors && data.errors[0] && data.errors[0].detailed_message) || '沒有權限');
    const cell = c => (c ? (c.f != null ? c.f : c.v != null ? c.v : '') : '');
    const q = v => '"' + String(v).replace(/"/g, '""') + '"';
    return [data.table.cols.map(c => q(c.label || '')).join(',')]
      .concat(data.table.rows.map(r => data.table.cols.map((_, i) => q(cell(r.c[i]))).join(','))).join('\n');
  } catch (e) {
    throw new Error(`讀不到這份試算表（${why}／${e.message}）。\n請確認試算表「共用」是「知道連結的任何人」可檢視；或改用下載 CSV／貼上內容。`);
  }
}

async function finishConnect() {
  try {
    await cloud({ op: 'ping' });
  } catch (e) {
    sync.url = '';
    saveSync();
    return alert(`連不上（${e.message}）。請確認：部署時「誰可以存取」選「所有人」、網址是 /exec 結尾，而且貼的程式是這個 App 剛複製的那一份。`);
  }
  render();
  toast('連線成功');
  await syncStart(true);
  render();
}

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
  if (t.id === 'me') { localStorage.setItem(ME_KEY, t.value); render(); }
  if (t.id === 'lead') localStorage.setItem('worship-lead', t.value);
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

// 有新版本就自動更新：一打開、或切回 App 時檢查
async function checkUpdate() {
  try {
    const j = await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json();
    if (j.build > BUILD && sessionStorage.getItem('reloaded-for') !== String(j.build)) {
      sessionStorage.setItem('reloaded-for', String(j.build));
      toast('有新版本，更新中…');
      if (window.caches) (await caches.keys()).forEach(k => caches.delete(k));
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
      setTimeout(() => location.reload(), 700);
    }
  } catch (e) { /* 沒網路就算了 */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });

// 舊版匯入過其他位置服事表、但還沒建立同工名單時，補建一次
function migrateCrew() {
  if (state.crewMigrated) return;
  const entries = Object.values(state.extra || {}).flat().filter(x => x.role !== '講員');
  if (!entries.length) return;
  {
    state.crew ||= [];
    entries.forEach(x => {
      const pos = positionOf(x.role);
      if (!(state.roleOrder ||= []).includes(pos)) state.roleOrder.push(pos);
      let p = matchPerson(x.name);
      if (!p) { p = { id: newId(), name: x.name, gender: '', group: '', roles: [], pos: {} }; state.crew.push(p); }
      p.roles ||= [];
      if (!p.roles.includes(pos)) p.roles.push(pos);
    });
  }
  state.crewMigrated = true;
  save();
}
migrateCrew();
render();
syncStart(true); loadPub(); checkUpdate();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
