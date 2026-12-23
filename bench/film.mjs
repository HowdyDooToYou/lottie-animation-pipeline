// The reviewers' camera. Plays each file in real time, the way a page would, and lays the pictures out
// with their times. It shares no code with the gate. Usage, from the repository:
//   CHROMIUM_BIN=/path/to/chrome node bench/film.mjs bench/2026-12-look ./films [r01 r02 ...]
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core'); const lottie = fs.readFileSync(require.resolve('lottie-web/build/player/lottie.min.js'), 'utf8');
const [test, out, ...only] = process.argv.slice(2); const exe = process.env.CHROMIUM_BIN;
if (!out || !exe) { console.error('Set CHROMIUM_BIN, then name a test folder and a folder for the films.'); process.exit(2); }
const here = (name) => path.join(test, name);
const tasks = JSON.parse(fs.readFileSync(here('tasks.json'))).filter((t) => !only.length || only.includes(t.id)), ext = { svg: 'svg', html: 'html', lottie: 'json' };
const TIMES = [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.3, 2.6, 3, 3.4, 3.8, 4.3, 5, 6];
const W = 420, H = 460;
fs.mkdirSync(out, { recursive: true }); const keyFile = path.join(out, 'key.json'), key = fs.existsSync(keyFile) ? JSON.parse(fs.readFileSync(keyFile)) : {};
const browser = await puppeteer.launch({ executablePath: exe, args: ['--hide-scrollbars', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])] });
for (const t of tasks) for (const arm of ['A', 'B']) {
  const id = arm + t.id; if (Object.values(key).includes(id)) continue;
  const file = here(`files/${arm === 'A' ? 'without' : 'with'}/${t.id}.${ext[t.format]}`); if (!fs.existsSync(file)) { console.log('MISSING', id); continue; }
  const src = fs.readFileSync(file, 'utf8'); const p = await browser.newPage(); await p.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  const errors = []; p.on('pageerror', (e) => errors.push(String(e).slice(0, 100)));
  const shell = (inner, extra = '') => `<!doctype html><meta charset=utf-8><style>html,body{margin:0;height:100%}body{background:${t.bg};display:grid;place-items:center}</style>${extra}${inner}`;
  let start = 0;
  if (t.format === 'html') { await p.goto('about:blank'); await p.evaluate((h, bg) => { document.open(); document.write(h); document.close(); if (getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(document.documentElement).backgroundColor === 'rgba(0, 0, 0, 0)') document.documentElement.style.background = bg; }, src, t.bg); }
  else if (t.format === 'svg') {
    // small icons are shown larger, as they would be on a dense screen
    await p.setContent(shell(`<div id=a style="width:320px;height:320px;display:grid;place-items:center">${''}</div>`));
    await p.evaluate((s) => { const i = new Image(); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); i.style.cssText = 'width:320px;height:320px;object-fit:contain'; document.getElementById('a').append(i); return i.decode(); }, src).catch((e) => errors.push('image did not load'));
  } else {
    await p.setContent(shell('<div id=a style="width:320px;height:380px"></div>'));
    await p.addScriptTag({ content: lottie });
    const once = t.loops === undefined ? /plays once/i.test(t.ask) : !t.loops;
    await p.evaluate((json, loop) => { try { window.L = lottie.loadAnimation({ container: document.getElementById('a'), renderer: 'svg', loop, autoplay: true, animationData: JSON.parse(json) }); } catch (e) { document.title = 'ERR ' + e; } }, src, !once).catch((e) => errors.push(String(e).slice(0, 100)));
  }
  start = Date.now(); const shots = [];
  for (const at of TIMES) { const wait = at * 1000 - (Date.now() - start); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); const when = (Date.now() - start) / 1000; shots.push([when, await p.screenshot({ encoding: 'base64' })]); }
  const sheet = await browser.newPage(); const cols = 5, cw = 300, ch = Math.round(cw * H / W);
  await sheet.setViewport({ width: cols * (cw + 8) + 8, height: Math.ceil(shots.length / cols) * (ch + 30) + 8, deviceScaleFactor: 1 });
  await sheet.setContent(`<style>body{margin:8px 0 0 8px;background:#cfd6da;font:600 15px sans-serif}figure{float:left;margin:0 8px 6px 0;width:${cw}px}img{width:${cw}px;height:${ch}px;display:block}</style>` + shots.map(([s, d]) => `<figure><img src="data:image/png;base64,${d}">${s.toFixed(2)} s</figure>`).join(''));
  const code = crypto.randomBytes(3).toString('hex'); key[code] = id;
  await sheet.screenshot({ path: path.join(out, `${code}.png`) }); await sheet.close(); await p.close();
  console.log(code, 'late by at most', Math.max(...shots.map(([s], i) => s - TIMES[i])).toFixed(2), errors.join('; '));
  fs.writeFileSync(keyFile, JSON.stringify(key));
}
await browser.close();
