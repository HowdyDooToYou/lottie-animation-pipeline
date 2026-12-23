/** The exam for SVG and CSS. Same rules as cases.ts: every file says what the right answer is. */
import fs from 'node:fs';

import type { Case } from './cases.ts';

const svg = (body: string, view = '0 0 24 24') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}">${body}</svg>`;
const page = (css: string, html: string) => `<style>\n${css}\n</style>\n${html}\n`;
const CALM = '@media (prefers-reduced-motion: reduce) { * { animation: none !important } }';
const TURN = '@keyframes turn { to { transform: rotate(360deg) } }';
const ring = (animation: string) => `.ring { width: 40px; height: 40px; border: 5px solid #767676; border-top-color: #1d4ed8; border-radius: 50%; animation: ${animation} }`;
const arc = (extra = '') => `<path ${extra} d="M12 3a9 9 0 1 0 9 9" fill="none" stroke="#1d4ed8" stroke-width="3"/>`;
const CARD = '.card { width: 180px; padding: 20px; background: #1d4ed8; color: #fff; }';
/** Files that real agents made in the December 2026 test, judged by reviewers who did not know about MotionProof. */
const made = (name: string) => fs.readFileSync(new URL(`../bench/2026-12-agents/files/without/${name}`, import.meta.url), 'utf8');
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADAgH/p7sWkwAAAABJRU5ErkJggg==';

export const WEB_CASES: Case[] = [
  // ---- mistakes only SVG and CSS can make
  { name: 'svg: spinner turns round the corner', expect: ['wrong-pivot'], fixable: true, animation: svg(`<style>.s { animation: turn 1s linear infinite } ${TURN}</style>${arc('class="s"')}`) },
  { name: 'css: fade-in forgets to stay', expect: ['snap'], fixable: true, animation: page(`${CARD} .card { opacity: 0; animation: enter .6s ease-out } @keyframes enter { from { opacity: 0; transform: translateY(20px) } to { opacity: 1; transform: none } }`, '<div class="card">Saved</div>') },
  { name: 'css: keyframes name misspelled', expect: ['broken-keyframes', 'frozen'], fixable: true, animation: page(`${ring('trun 1s linear infinite')} ${TURN}`, '<div class="ring"></div>') },
  { name: 'css: misspelled on a pseudo-element, while something else moves', expect: ['broken-keyframes'], fixable: true, animation: page(`${ring('turn 1s linear infinite')} ${TURN} .dot::after { content: ""; display: block; width: 20px; height: 20px; background: #1d4ed8; animation: Pusle 1s infinite alternate } @keyframes pulse { to { transform: scale(.5) } }`, '<div class="ring"></div><div class="dot"></div>') },
  { name: 'css: no duration', expect: ['broken-keyframes', 'frozen'], fixable: true, animation: page(`${ring('turn linear infinite')} ${TURN}`, '<div class="ring"></div>') },
  { name: 'css: with motion turned off there is nothing to see', expect: ['reduced-motion'], fixable: true, animation: page(`${CARD} .card { opacity: 0; animation: enter .6s forwards } @keyframes enter { to { opacity: 1 } } @media (prefers-reduced-motion: reduce) { .card { animation: none } }`, '<div class="card">Saved</div>') },
  { name: 'css: ignores people who turn motion off (strict)', expect: ['reduced-motion'], fixable: true, options: { strict: true }, animation: page(`${ring('turn 1s linear infinite')} ${TURN}`, '<div class="ring"></div>') },
  { name: 'css: jumps on every repeat (strict)', expect: ['loop-jump'], options: { strict: true }, animation: page(`.box { width: 40px; height: 40px; background: #1d4ed8; animation: go 1s linear infinite } @keyframes go { to { transform: translateX(120px) } } ${CALM}`, '<div class="box"></div>') },
  { name: 'css: only moves on hover', expect: ['frozen'], animation: page(`${ring('none')} .ring:hover { animation: turn 1s linear infinite } ${TURN}`, '<div class="ring"></div>') },
  { name: 'css: left paused', expect: ['frozen'], animation: page(`${ring('turn 1s linear infinite paused')} ${TURN}`, '<div class="ring"></div>') },
  { name: 'css: over before it is seen', expect: ['duration'], animation: page(`${ring('turn .04s linear')} ${TURN}`, '<div class="ring"></div>') },
  { name: 'svg: SMIL without a duration', expect: ['broken-keyframes'], animation: svg('<circle cx="12" cy="12" r="8" fill="#1d4ed8"><animate attributeName="r" values="4;8;4" repeatCount="indefinite"/></circle>') },
  { name: 'svg: SMIL points at nothing', expect: ['broken-keyframes'], animation: svg('<circle id="dot" cx="12" cy="12" r="8" fill="#1d4ed8"/><animate href="#dto" attributeName="r" values="4;8;4" dur="1s" repeatCount="indefinite"/>') },
  { name: 'svg: SMIL entrance that vanishes at the end', expect: ['snap'], animation: svg('<rect x="4" y="4" width="16" height="16" fill="#1d4ed8" opacity="0"><animate attributeName="opacity" from="0" to="1" dur="1s"/></rect>') },

  // ---- made by agents, and rejected by the reviewers for this
  { name: 'agent svg: steam sliced off at the top (strict)', expect: ['sliced'], options: { strict: true, backgrounds: ['#ffffff'] }, animation: made('t19.svg') },
  { name: 'agent svg: cloud sliced in open sky (strict)', expect: ['sliced'], options: { strict: true, backgrounds: ['#0f172a'] }, animation: made('t13.svg') },
  { name: 'css: a pale spinner is not a placeholder', expect: ['low-contrast'], options: { backgrounds: ['#ffffff'] }, animation: page(`${ring('turn 1s linear infinite')} .ring { border-color: #f1f5f9; border-top-color: #e2e8f0 } ${TURN}`, '<div class="ring"></div>') },

  // ---- the same ways to be broken as Lottie
  { name: 'css: full-screen strobe', expect: ['flashing'], animation: page('.flash { position: fixed; inset: 0; background: #000; animation: flash .1s steps(1) infinite } @keyframes flash { 50% { background: #fff } }', '<div class="flash"></div>'), options: { size: { width: 400, height: 300 } } },
  { name: 'svg: covered by a panel drawn later', expect: ['hidden-layers'], animation: svg(`<style>.s { animation: turn 1s linear infinite; transform-origin: 12px 12px } ${TURN}</style>${arc('class="s"')}<rect width="24" height="24" fill="#0b1220"/>`) },
  { name: 'svg: everything outside the picture', expect: ['blank'], animation: svg('<circle cx="80" cy="80" r="8" fill="#1d4ed8"><animate attributeName="r" values="4;8;4" dur="1s" repeatCount="indefinite"/></circle>') },
  { name: 'css: never becomes visible', expect: ['blank'], animation: page(`${ring('turn 1s linear infinite')} .ring { opacity: 0 } ${TURN}`, '<div class="ring"></div>') },
  { name: 'css: the colour of its page', expect: ['low-contrast'], options: { backgrounds: ['#1e293b'] }, animation: page(`${ring('turn 1s linear infinite')} .ring { border-color: #475569; border-top-color: #334155 } ${TURN}`, '<div class="ring"></div>') },
  { name: 'css: grows by a tenth of a percent', expect: ['frozen'], animation: page('.box { width: 60px; height: 60px; background: #1d4ed8; animation: grow 1s infinite alternate } @keyframes grow { to { transform: scale(1.001) } }', '<div class="box"></div>') },
  { name: 'css: a speck in a big box', expect: ['too-small'], options: { size: { width: 400, height: 300 } }, animation: page('.dot { width: 5px; height: 5px; background: #1d4ed8; animation: go 1s infinite alternate } @keyframes go { to { transform: translateX(200px) } }', '<div class="dot"></div>') },

  // ---- files that cannot be trusted or cannot be drawn
  { name: 'svg: carries a script', expect: ['file-unsafe'], animation: svg(`${arc()}<script>document.title = 1</script>`) },
  { name: 'svg: runs code from an attribute', expect: ['file-unsafe'], animation: svg(`<g onclick="alert(1)">${arc()}</g>`) },
  { name: 'css: loads a picture from outside', expect: ['file-unsafe'], animation: page(`${ring('turn 1s linear infinite')} .ring { background: url(https://example.com/a.png) } ${TURN}`, '<div class="ring"></div>') },
  { name: 'css: imports styles from outside', expect: ['file-unsafe'], animation: page(`@import "https://example.com/a.css"; ${ring('turn 1s linear infinite')} ${TURN}`, '<div class="ring"></div>') },
  { name: 'html: moved by a script', expect: ['file-unsafe'], animation: '<!doctype html><body><div id="a">Hi</div><script>setInterval(() => a.style.left = "1px", 9)</script></body>' },
  { name: 'svg: no xmlns', expect: ['file-invalid'], animation: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"><animate attributeName="r" values="4;8;4" dur="1s" repeatCount="indefinite"/></circle></svg>' },
  { name: 'svg: not closed', expect: ['file-invalid'], animation: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g><circle cx="12" cy="12" r="8"/></svg>' },

  // ---- made by agents and accepted by the reviewers, but once blocked here
  { name: 'agent css: pale loading placeholder (strict, decorative)', expect: 'pass', options: { strict: true, decorative: true, backgrounds: ['#ffffff'] }, animation: made('t05.html') },
  { name: 'agent svg: a backdrop the colour of its page (strict)', expect: 'pass', options: { strict: true, backgrounds: ['#ffffff'] }, animation: made('t16.svg') },
  { name: 'agent svg: a clock with a slow hour hand (strict)', expect: 'pass', options: { strict: true, backgrounds: ['#ffffff'] }, animation: made('t25.svg') },
  { name: 'svg: slides in from the edge and stays (strict)', expect: 'pass', options: { strict: true }, animation: svg(`<style>.s { animation: enter 1.5s ease-out both } @keyframes enter { from { transform: translateX(-24px) } } ${CALM}</style><rect class="s" x="5" y="5" width="14" height="14" fill="#1d4ed8"/>`) },
  { name: 'svg: a cloud crosses a sky with its own background (strict)', expect: 'pass', options: { strict: true }, animation: svg(`<style>.s { animation: drift 4s linear infinite } @keyframes drift { from { transform: translateX(-20px) } to { transform: translateX(26px) } } ${CALM}</style><rect width="24" height="24" fill="#1e3a8a"/><ellipse class="s" cx="10" cy="12" rx="8" ry="4" fill="#ffffff"/>`) },

  // ---- good files that must not be blocked
  { name: 'css: ordinary spinner (strict)', expect: 'pass', options: { strict: true }, animation: page(`${ring('turn 1s linear infinite')} ${TURN} ${CALM}`, '<div class="ring"></div>') },
  { name: 'svg: spinner with its centre set', expect: 'pass', animation: svg(`<style>.s { animation: turn 1s linear infinite; transform-origin: 12px 12px } ${TURN}</style>${arc('class="s"')}`) },
  { name: 'svg: origin already in the middle of the viewBox', expect: 'pass', animation: svg(`<style>.s { animation: turn 1s linear infinite } ${TURN}</style><path class="s" d="M0 -9a9 9 0 1 0 9 9" fill="none" stroke="#1d4ed8" stroke-width="3"/>`, '-12 -12 24 24') },
  { name: 'svg: turns round its middle the long way', expect: 'pass', animation: svg(`<style>.s { animation: t 1s linear infinite } @keyframes t { from { transform: translate(12px, 12px) rotate(0) translate(-12px, -12px) } to { transform: translate(12px, 12px) rotate(360deg) translate(-12px, -12px) } }</style>${arc('class="s"')}`) },
  { name: 'svg: SMIL spinner', expect: 'pass', animation: svg(arc().replace('/>', '><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/></path>')) },
  { name: 'svg: SMIL dots that trigger each other', expect: 'pass', animation: svg([4, 12, 20].map((x, i) => `<circle cx="${x}" cy="12" r="3" fill="#1d4ed8"><animate id="d${i}" attributeName="cy" begin="${i ? `d0.begin+${i / 10}s` : '0;d2.end+0.25s'}" dur="0.6s" values="12;6;12"/></circle>`).join('')) },
  { name: 'css: dots that take turns', expect: 'pass', animation: page(`i { display: inline-block; width: 12px; height: 12px; margin: 3px; border-radius: 50%; background: #1d4ed8; animation: hop 1.2s infinite ease-in-out both } i:nth-child(2) { animation-delay: .15s } i:nth-child(3) { animation-delay: .3s } @keyframes hop { 0%, 80%, 100% { transform: scale(0) } 40% { transform: scale(1) } } ${CALM}`, '<i></i><i></i><i></i>') },
  { name: 'css: fade-in that stays', expect: 'pass', animation: page(`${CARD} .card { animation: enter .6s ease-out both } @keyframes enter { from { opacity: 0; transform: translateY(20px) } } ${CALM}`, '<div class="card">Saved</div>') },
  { name: 'css: message that leaves and stays gone', expect: 'pass', animation: page(`${CARD} .card { animation: leave 1s .5s ease-in both } @keyframes leave { to { opacity: 0; transform: translateY(-20px) } }`, '<div class="card">Bye</div>') },
  { name: 'css: shake that ends where it began', expect: 'pass', animation: page(`${CARD} .card { animation: shake .5s } @keyframes shake { 25% { transform: translateX(-12px) } 75% { transform: translateX(12px) } }`, '<div class="card">Wrong password</div>') },
  { name: 'css: loading placeholder with a moving shine', expect: 'pass', animation: page(`.line { width: 260px; height: 24px; border-radius: 4px; background: linear-gradient(90deg, #6b7280 25%, #d1d5db 50%, #6b7280 75%) 100% 0 / 200% 100%; animation: shine 1.5s linear infinite } @keyframes shine { to { background-position: -100% 0 } } ${CALM}`, '<div class="line"></div>') },
  { name: 'css: bar that slides through its track', expect: 'pass', animation: page(`.track { width: 240px; height: 8px; overflow: hidden; background: #d1d5db } .bar { width: 40%; height: 100%; background: #1d4ed8; animation: run 1.4s ease-in-out infinite } @keyframes run { from { transform: translateX(-100%) } to { transform: translateX(250%) } } ${CALM}`, '<div class="track"><div class="bar"></div></div>') },
  { name: 'css: blinking cursor', expect: 'pass', animation: page(`.type { font: 24px monospace; color: #111827 } .type::after { content: ""; display: inline-block; width: 12px; height: 24px; background: #1d4ed8; animation: blink 1s steps(1) infinite } @keyframes blink { 50% { opacity: 0 } }`, '<span class="type">hello</span>') },
  { name: 'css: drawn with shadows, far from its own box', expect: 'pass', animation: page(`.dot { position: relative; left: -9999px; width: 14px; height: 14px; border-radius: 50%; box-shadow: 9999px 0 0 0 #1d4ed8; animation: grow 1s infinite alternate } @keyframes grow { to { box-shadow: 10030px 0 0 0 #1d4ed8 } }`, '<div class="dot"></div>') },
  { name: 'css: drawn above and left of its own box', expect: 'pass', animation: page(`.o { position: relative } .o b { position: absolute; left: -20px; top: -20px; width: 40px; height: 40px; border: 4px solid #1d4ed8; border-top-color: transparent; border-radius: 50%; animation: turn 1s linear infinite } ${TURN} ${CALM}`, '<div class="o"><b></b></div>') },
  { name: 'css: text only for screen readers', expect: 'pass', options: { strict: true }, animation: page(`${ring('turn 1s linear infinite')} .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0) } ${TURN} ${CALM}`, '<div class="ring" role="status"><span class="sr">Loading</span></div>') },
  { name: 'css: decoration removed for people who turn motion off', expect: 'pass', animation: page(`${ring('turn 1s linear infinite')} ${TURN} @media (prefers-reduced-motion: reduce) { .ring { display: none } }`, '<div class="ring"></div>') },
  { name: 'css: a picture stored inside the file', expect: 'pass', animation: page(`img { width: 60px; height: 60px; background: #1d4ed8; animation: turn 2s linear infinite } ${TURN} ${CALM}`, `<img alt="" src="${PIXEL}">`) },
  { name: 'css: a whole dark page', expect: 'pass', animation: `<!doctype html><html><head><style>body { margin: 0; height: 100vh; display: grid; place-items: center; background: #0b1220 } ${ring('turn 1s linear infinite')} .ring { border-color: #e2e8f0; border-top-color: #38bdf8 } ${TURN} ${CALM}</style></head><body><div class="ring"></div></body></html>` },
];
