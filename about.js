// 關於我們：下面填好的欄位才會顯示，空白的先隱藏
const ABOUT = {
  phone: '',      // 例：'03-123-4567'
  ig: '',         // 帳號或網址，例：'hccc_youth'
  fb: '',         // 粉專網址
  email: '',
  feedback: ''    // 意見回饋表單網址（沒填就用 email）
};

function aboutHtml() {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const url = (v, base) => /^https?:/.test(v) ? v : base + v.replace(/^@/, '');
  const rows = [
    ABOUT.phone && ['電話', `<a href="tel:${esc(ABOUT.phone.replace(/[^\d+]/g, ''))}">${esc(ABOUT.phone)}</a>`],
    ABOUT.ig && ['Instagram', `<a href="${esc(url(ABOUT.ig, 'https://www.instagram.com/'))}" target="_blank" rel="noopener">${esc(ABOUT.ig.replace(/^https?:\/\/(www\.)?instagram\.com\//, '@').replace(/\/$/, ''))}</a>`],
    ABOUT.fb && ['Facebook', `<a href="${esc(url(ABOUT.fb, 'https://www.facebook.com/'))}" target="_blank" rel="noopener">前往粉絲專頁</a>`],
    ABOUT.email && ['Email', `<a href="mailto:${esc(ABOUT.email)}">${esc(ABOUT.email)}</a>`]
  ].filter(Boolean);
  const fb = ABOUT.feedback || (ABOUT.email && 'mailto:' + ABOUT.email + '?subject=' + encodeURIComponent('青崇服事表意見回饋'));
  return `<section class="about"><h2>關於我們</h2>
    <p>新竹靈糧堂 青崇敬拜團<br>每週六青年崇拜</p>
    ${rows.length ? `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : ''}
    ${fb ? `<a class="btn feedback" href="${esc(fb)}" target="_blank" rel="noopener">意見回饋</a>` : ''}</section>`;
}
