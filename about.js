// 關於我們：空白的欄位不顯示
const ABOUT = {
  time: '每週六下午 4:30 – 6:00',
  place: '新竹靈糧堂 二館B2會堂',
  practice: '每週六 13:30 – 16:00',
  phone: '',      // 例：'03-123-4567'
  email: '',
  feedback: '',   // 意見回饋表單網址（沒填就用 email）
  social: {
    ig: 'https://www.instagram.com/hcbolc_youth/',
    fb: 'https://www.facebook.com/hcbolcyouth/',
    yt: 'https://www.youtube.com/@bolcchcyw'
  },
  links: [
    ['近期活動', 'https://linktr.ee/bolcchcyouth'],
    ['官方網站', 'https://www.llt.org.tw/%E9%A6%96%E9%A0%81'],
    ['活動照片社團', 'https://www.facebook.com/groups/327563367429181'],
    ['舊社團', 'https://www.facebook.com/profile.php?id=100064395985630']
  ]
};

const ICONS_SOCIAL = {
  ig: ['Instagram', '#d6366f', '<rect x="4" y="4" width="16" height="16" rx="4.800" fill="none" stroke="#fff" stroke-width="1.900"/><circle cx="12" cy="12" r="3.600" fill="none" stroke="#fff" stroke-width="1.900"/><circle cx="16.900" cy="7.100" r="1.150" fill="#fff"/>'],
  fb: ['Facebook', '#3b6bd0', '<path fill="#fff" d="M13.600 21v-7.600h2.600l.4-3h-3V8.600c0-.9.300-1.500 1.500-1.500h1.600V4.400c-.3 0-1.200-.1-2.300-.1-2.300 0-3.900 1.400-3.900 4v2.100H7.900v3h2.600V21z"/>'],
  yt: ['YouTube', '#d8402f', '<rect x="3.500" y="6.500" width="17" height="11" rx="3.400" fill="#fff"/><path d="M10.300 9.700v4.600l4-2.300z" fill="#d8402f"/>']
};

function aboutHtml() {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ext = 'target="_blank" rel="noopener"';
  const fb = ABOUT.feedback || (ABOUT.email && 'mailto:' + ABOUT.email + '?subject=' + encodeURIComponent('青崇服事表意見回饋'));
  const social = Object.entries(ABOUT.social).filter(([, u]) => u).map(([k, u]) =>
    `<a class="soc" href="${esc(u)}" ${ext} aria-label="${ICONS_SOCIAL[k][0]}" style="background:${ICONS_SOCIAL[k][1]}"><svg viewBox="0 0 24 24">${ICONS_SOCIAL[k][2]}</svg></a>`).join('');
  const rows = [ABOUT.phone && ['電話', `<a href="tel:${esc(ABOUT.phone.replace(/[^\d+]/g, ''))}">${esc(ABOUT.phone)}</a>`],
    ABOUT.email && ['Email', `<a href="mailto:${esc(ABOUT.email)}">${esc(ABOUT.email)}</a>`]].filter(Boolean);
  return `<section class="about">
    <div class="ab-top"><img class="logo" src="img/logo.png" alt="" onerror="this.remove()"><b>新竹靈糧堂 青崇敬拜團</b>${social ? `<span class="socials">${social}</span>` : ''}</div>
    <p class="ab-info">${ABOUT.time ? `青年崇拜 ${esc(ABOUT.time)}` : ''}${ABOUT.place ? `・${esc(ABOUT.place)}` : ''}${ABOUT.practice ? `<br>敬拜團團練 ${esc(ABOUT.practice)}` : ''}</p>
    ${ABOUT.links.length ? `<p class="ab-links">${ABOUT.links.map(([t, u]) => `<a href="${esc(u)}" ${ext}>${esc(t)}</a>`).join('<i>・</i>')}</p>` : ''}
    ${rows.length ? `<p class="ab-links">${rows.map(([k, v]) => `${k} ${v}`).join('　')}</p>` : ''}
    ${fb ? `<p class="ab-links"><a href="${esc(fb)}" ${ext}>意見回饋</a></p>` : ''}</section>`;
}
