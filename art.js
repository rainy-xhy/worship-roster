// 兩位吉祥物：薩摩耶與白鶴。都面向右邊，腳底在圖的最下緣。
const Art = (() => {
  const leg = (x, y, cls, d, color, width) =>
    `<path class="leg ${cls}" style="transform-origin:${x}px ${y}px" d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const fur = '#fff', line = '#8a7766';

  const samoyed = `<svg viewBox="0 0 100 90" overflow="visible" aria-label="薩摩耶">
    ${leg(32, 66, 'b', 'M32 66v19h4', line, 8)}${leg(32, 66, 'b', 'M32 66v19h4', '#efe7dc', 5)}
    ${leg(62, 66, 'a', 'M62 66v19h4', line, 8)}${leg(62, 66, 'a', 'M62 66v19h4', '#efe7dc', 5)}
    <path class="wag" d="M27 55C10 58 4 45 9 36c4-8 13-11 20-7 5 3 4 9-1 9-4 0-6-3-9 0-3 4 1 9 10 7z" fill="${fur}" stroke="${line}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M22 58c-1-9 7-15 16-14 6-4 17-4 23 0 9 0 15 6 14 13 4 8-3 16-12 15-6 4-16 4-22 1-10 3-21-4-19-15z" fill="${fur}" stroke="${line}" stroke-width="2"/>
    ${leg(40, 68, 'a', 'M40 68v17h4', line, 9)}${leg(40, 68, 'a', 'M40 68v17h4', fur, 6)}
    ${leg(70, 66, 'b', 'M70 66v19h4', line, 9)}${leg(70, 66, 'b', 'M70 66v19h4', fur, 6)}
    <path d="M60 24l1-16 13 9zM80 17l12-9 2 17z" fill="${fur}" stroke="${line}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M64 19v-6l6 5zM84 18l6-5 1 8z" fill="#f4b9ae"/>
    <path d="M55 36c0-13 10-21 22-21s21 8 21 20c0 5-2 8-2 8 1 3-3 6-6 6-3 5-9 8-16 7-6 1-11-2-13-5-4 0-6-4-4-7-1-2-2-5-2-8z" fill="${fur}" stroke="${line}" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="73" cy="32" r="2.600" fill="#3a2e26"/><circle cx="87" cy="32" r="2.600" fill="#3a2e26"/>
    <ellipse cx="82" cy="39" rx="3.800" ry="2.800" fill="#3a2e26"/>
    <path d="M76 43q6 5 12 0" fill="none" stroke="#3a2e26" stroke-width="1.800" stroke-linecap="round"/>
    <path d="M80 45.500h5q0 7-2.500 7t-2.500-7z" fill="#f08a86"/>
    <ellipse cx="67" cy="40" rx="3.500" ry="2" fill="#f8c9bf"/>
  </svg>`;

  const crane = `<svg viewBox="0 0 100 90" overflow="visible" aria-label="白鶴">
    ${leg(42, 56, 'a', 'M42 56l-3 15 4 14h7', '#5a4a3e', 2.6)}
    ${leg(52, 56, 'b', 'M52 56l2 15-2 14h7', '#5a4a3e', 2.6)}
    <path d="M30 42L4 40l14 6-15 7 17 1-10 9c10 0 18-4 24-8z" fill="#3d342e"/>
    <path d="M22 46c4-12 18-16 30-13 7 2 10-2 11-9l3-10c2-7 14-6 13 2-1 5-7 5-8 11-1 8 2 16-3 24-6 9-20 11-30 7-8-2-14-6-16-12z" fill="${fur}" stroke="${line}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M30 46c8-6 20-6 28 0-6 8-20 9-28 0z" fill="#f3ede4" stroke="${line}" stroke-width="1.500"/>
    <path d="M62 32c1-6 2-10 4-15l4 3c-3 4-3 9-4 14z" fill="#3d342e"/>
    <path d="M78 13l19 5-19 2z" fill="#e2a13c" stroke="#b97f26" stroke-width="1" stroke-linejoin="round"/>
    <path d="M67 11c2-6 9-6 11-1z" fill="#d9453b"/>
    <circle cx="74" cy="14" r="1.900" fill="#3a2e26"/>
  </svg>`;

  // 有放 img/ 的圖片就用圖片（每種兩格動作，來回切換就會跑／拍翅膀），沒有就用上面的向量圖
  let ready = false;
  const src = (kind, n) => `img/${kind}-${n}.png`;
  const frames = (kind, fallback, ms) => ready
    ? `<span class="frames" style="--t:${ms}ms"><img src="${src(kind, 1)}" alt=""><img src="${src(kind, 2)}" alt=""></span>`
    : fallback;
  const still = (kind, fallback) => ready ? `<img src="${src(kind, 1)}" alt="">` : fallback;
  const api = {
    samoyed, crane,
    runDog: () => frames('samoyed', samoyed, 220),
    flyCrane: () => frames('crane', crane, 300),
    pals: () => still('crane', crane) + still('samoyed', samoyed)
  };
  const probe = kind => new Promise(ok => { const i = new Image(); i.onload = () => ok(true); i.onerror = () => ok(false); i.src = src(kind, 1); });
  Promise.all(['samoyed', 'crane'].map(probe)).then(r => {
    if (!r.every(Boolean)) return;
    ready = true;
    document.querySelectorAll('.pals').forEach(el => { el.innerHTML = api.pals(); });
  });
  return api;
})();
