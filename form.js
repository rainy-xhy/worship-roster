// 團員填寫頁：不連任何伺服器，填完產生一則訊息傳回給負責人
const $ = s => document.querySelector(s);
const dates = (new URLSearchParams(location.hash.slice(1)).get('d') || '')
  .split('.').filter(d => /^\d{8}$/.test(d)).map(d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`).sort();
const md = d => `${+d.slice(5, 7)}/${+d.slice(8)}`;
const picked = new Set();
const answer = { gender: '', mode: '' };
let message = '';

const seg = (field, options) => `<div class="seg">${options.map(v => `<button type="button" data-field="${field}" data-v="${v}">${v}</button>`).join('')}</div>`;
const head = `<header><div><small>青崇敬拜團</small><h1>可服事時間</h1><p>${dates.length ? `${dates[0].slice(0, 4)} 年 ${md(dates[0])} – ${md(dates[dates.length - 1])}` : ''}</p></div><span class="pals">${Art.pals()}</span></header>`;
const foot = aboutHtml() + '<footer><span>新竹靈糧堂</span><span>青崇敬拜團專用</span></footer>';

function renderForm() {
  if (!dates.length) {
    $('#main').innerHTML = head + '<div class="card">這個連結沒有日期資料，請向負責人索取新的表單連結。</div>' + foot;
    return;
  }
  const months = [...new Set(dates.map(d => d.slice(0, 7)))];
  $('#main').innerHTML = head + `
    <div class="card">
      <label style="margin-top:0">姓名</label><input id="name" autocomplete="name">
      <label>性別</label>${seg('gender', ['男', '女'])}
      <label>所在小組</label><input id="group">
      <label>服事方式</label>${seg('mode', ['一般服事', '只補位'])}
    </div>
    <div class="card"><h2>哪些週六可以服事？</h2><p class="sub">點選所有可以的日期。可以的天數越多越好排，不代表每天都會排到你。</p>
      ${months.map(m => `<label>${+m.slice(5)} 月</label><div class="days">${dates.filter(d => d.startsWith(m)).map(d => `<button type="button" data-date="${d}">${md(d)}</button>`).join('')}</div>`).join('')}
      <label>想讓負責人知道的事（選填）</label><textarea id="note"></textarea>
    </div>
    <button type="button" class="btn primary" id="done">填好了</button>` + foot;
}

function renderResult() {
  $('#main').innerHTML = head + `
    <div class="card"><h2>最後一步：傳給負責人</h2>
      <p class="sub">還沒有送出喔！請按下面的按鈕，把這則訊息傳給敬拜團負責人。</p>
      <textarea id="msg" readonly style="min-height:240px"></textarea>
      <a class="btn green stack" id="line" href="https://line.me/R/share?text=${encodeURIComponent(message)}">用 LINE 傳送</a>
      <button type="button" class="btn" id="copy">複製文字</button>
      <button type="button" class="btn" id="back">回去修改</button></div>` + foot;
  $('#msg').value = message;
  window.scrollTo(0, 0);
}

let saved = {};
document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.field) {
    answer[b.dataset.field] = b.dataset.v;
    [...b.parentNode.children].forEach(x => x.classList.toggle('on', x === b));
  } else if (b.dataset.date) {
    const d = b.dataset.date;
    if (picked.has(d)) picked.delete(d); else picked.add(d);
    b.classList.toggle('on');
  } else if (b.id === 'done') {
    saved = { name: $('#name').value.trim(), group: $('#group').value.trim(), note: $('#note').value.trim() };
    if (!saved.name) return alert('請填姓名');
    if (!answer.gender) return alert('請選性別');
    if (!answer.mode) return alert('請選服事方式');
    if (!picked.size && !confirm('你沒有選任何日期，代表這一季都不能服事，確定嗎？')) return;
    const full = d => d.replace(/-/g, '/');
    message = ['【青崇服事回覆】',
      `場次：${full(dates[0])}~${full(dates[dates.length - 1])}`,
      `姓名：${saved.name}`, `性別：${answer.gender}`, `小組：${saved.group}`, `服事方式：${answer.mode}`,
      `可以的日期：${dates.filter(d => picked.has(d)).map(md).join('、') || '無'}`,
      `注意事項：${saved.note}`, '【完】'].join('\n');
    renderResult();
  } else if (b.id === 'back') {
    renderForm();
    $('#name').value = saved.name; $('#group').value = saved.group; $('#note').value = saved.note;
    document.querySelectorAll('[data-field]').forEach(x => x.classList.toggle('on', answer[x.dataset.field] === x.dataset.v));
    picked.forEach(d => $(`[data-date="${d}"]`).classList.add('on'));
  } else if (b.id === 'copy') {
    try { await navigator.clipboard.writeText(message); b.textContent = '已複製，貼到 LINE 給負責人'; }
    catch (err) { $('#msg').select(); alert('請長按文字框，全選後複製'); }
  }
});

renderForm();
