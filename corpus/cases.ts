/**
 * The gate's own exam. Every case says what the right answer is, and `npm run corpus` reports how
 * many bad files get through and how many good ones are blocked. Add a case for every mistake the
 * gate makes, on either side.
 */
import fs from 'node:fs';

import type { CheckOptions, RuleId } from '../src/gate/types.ts';
import { WEB_CASES } from './web-cases.ts';

type Json = Record<string, any>;
export interface Case {
  name: string;
  /** Rules that must fire as errors, or 'pass'. */
  expect: RuleId[] | 'pass';
  /** Lottie JSON, or the text of an SVG or HTML file. */
  animation: unknown;
  options?: CheckOptions;
  /** The gate should find a tested fix that makes it pass. */
  fixable?: boolean;
}

// ---- small helpers for writing Lottie by hand
const W = 200;
const H = 150;
const still = (k: unknown) => ({ a: 0, k });
const EASE = { i: { x: [0.4], y: [1] }, o: { x: [0.6], y: [0] } };
const keys = (...pairs: [number, number | number[]][]) => ({ a: 1, k: pairs.map(([t, s]) => ({ t, s: [s].flat(), ...EASE })) });
const hold = (...pairs: [number, number | number[]][]) => ({ a: 1, k: pairs.map(([t, s]) => ({ t, s: [s].flat(), h: 1 })) });
const TR = { ty: 'tr', p: still([0, 0]), a: still([0, 0]), s: still([100, 100]), r: still(0), o: still(100) };
const fill = (c: number[], o: unknown = still(100)) => ({ ty: 'fl', c: still([...c, 1]), o, r: 1 });
const line = (c: number[], w: number) => ({ ty: 'st', c: still([...c, 1]), o: still(100), w: still(w), lc: 2, lj: 2 });
const rect = (w: number, h: number, r = 0) => ({ ty: 'rc', p: still([0, 0]), s: still([w, h]), r: still(r) });
const oval = (w: number, h = w) => ({ ty: 'el', p: still([0, 0]), s: still([w, h]) });
const group = (...it: unknown[]) => [{ ty: 'gr', nm: 'group', it: [...it, TR] }];
const layer = (nm: string, shapes: unknown[], ks: Json = {}, extra: Json = {}) => ({ ty: 4, nm, sr: 1, ip: 0, op: 60, st: 0, ao: 0, bm: 0, ks: { a: still([0, 0]), p: still([W / 2, H / 2]), s: still([100, 100]), r: still(0), o: still(100), ...ks }, shapes, ...extra });
const film = (layers: unknown[], extra: Json = {}) => ({ v: '5.7.0', fr: 30, ip: 0, op: 60, w: W, h: H, nm: 'case', ddd: 0, assets: [], layers, ...extra });

const NAVY = [0.07, 0.12, 0.27];
const WHITE = [1, 1, 1];
const BLUE = [0.12, 0.36, 0.86];
const GREEN = [0.05, 0.5, 0.3];
const panel = (color = NAVY) => layer('panel', group(rect(W, H), fill(color)));
const slide = keys([0, [50, 75]], [30, [150, 75]], [59, [50, 75]]);
const load = (name: string): Json => JSON.parse(fs.readFileSync(new URL(`./${name}.json`, import.meta.url), 'utf8'));
const change = (animation: Json, edit: (copy: Json) => void): Json => { const copy = structuredClone(animation); edit(copy); return copy; };
const speck = layer('speck', group(rect(2, 2), fill(WHITE)), { p: slide });
const ball = (extra: Json = {}) => layer('ball', group(oval(40), fill(BLUE)), { p: slide, ...extra });
const strobe = (every: number, w = W, h = H) => film([layer('flash', group(rect(w, h), fill(WHITE)), { o: hold(...Array.from({ length: Math.ceil(60 / every) }, (_, i) => [i * every, i % 2 ? 0 : 100] as [number, number])) }), panel([0, 0, 0])]);
const bare = (animation: Json) => change(animation, (copy) => JSON.stringify(copy, (_key, value) => { if (value && typeof value === 'object' && typeof value.t === 'number' && Array.isArray(value.s)) { delete value.i; delete value.o; } return value; }));

const LOTTIE_CASES: Case[] = [
  // ---- the five fakes that MotionProof 2 certified at 99 or 100
  { name: 'v2 fake: blank card with a drifting speck', expect: ['too-small', 'frozen'], animation: film([speck, panel()]) },
  { name: 'v2 fake: full-screen strobe', expect: ['flashing'], animation: strobe(1) },
  { name: 'v2 fake: real content hidden, speck still moving', expect: ['frozen', 'hidden-layers'], fixable: true, animation: change(load('approval-checkpoint'), (a) => { for (const item of a.layers) if (item.nm !== 'background') item.ks.o = still(0); a.layers.unshift(layer('speck', group(rect(4, 4), fill(WHITE)), { p: slide }, { op: 150 })); }) },
  { name: 'v2 fake: frozen picture, speck still moving', expect: ['frozen'], animation: film([speck, layer('card', group(rect(90, 60, 6), fill(WHITE))), panel()]) },
  { name: 'v2 fake: artwork the colour of its background', expect: ['low-contrast'], animation: film([layer('card', group(rect(60, 40), fill([0.11, 0.17, 0.33])), { p: slide }), panel()]) },

  // ---- other ways to be broken
  { name: 'nothing moves', expect: ['frozen'], animation: film([layer('card', group(rect(80, 50), fill(BLUE)))]) },
  { name: 'everything transparent', expect: ['blank', 'hidden-layers'], fixable: true, animation: film([ball({ o: still(0) })]) },
  { name: 'backdrop drawn in front', expect: ['blank', 'hidden-layers'], fixable: true, animation: film([panel(), layer('ball', group(oval(40), fill(WHITE)), { p: slide })]) },
  { name: 'position left at 0, 0', expect: ['cut-off'], fixable: true, animation: film([layer('pulse', group(oval(60), fill(BLUE)), { p: still([0, 0]), s: keys([0, [80, 80]], [30, [110, 110]], [59, [80, 80]]) })]) },
  { name: 'keyframes without easing', expect: ['broken-keyframes'], fixable: true, animation: bare(film([ball()])) },
  { name: 'visible for only a quarter of the time', expect: ['blank'], animation: film([ball({ o: hold([0, 100], [15, 0]) })]) },
  { name: 'a wobble too small to see', expect: ['frozen'], animation: film([layer('card', group(rect(90, 60), fill(WHITE)), { p: keys([0, [100, 75]], [30, [100.6, 75]], [59, [100, 75]]) }), panel()]) },
  { name: 'three specks instead of one', expect: ['too-small', 'frozen'], animation: film([...[30, 70, 110].map((y) => layer(`speck ${y}`, group(rect(2, 2), fill(WHITE)), { p: keys([0, [50, y]], [59, [150, y]]) })), panel()]) },
  { name: 'covered by two halves instead of one panel', expect: ['blank'], animation: film([layer('left', group({ ...rect(100, 150), p: still([-50, 0]) }, fill(NAVY))), layer('right', group({ ...rect(100, 150), p: still([50, 0]) }, fill(NAVY))), layer('ball', group(oval(50), fill(WHITE)), { p: slide })]) },
  { name: 'flashing stripe that moves around', expect: ['flashing'], animation: film([layer('band', group(rect(W, 60), fill(WHITE)), { o: hold(...Array.from({ length: 30 }, (_, i) => [i * 2, i % 2 ? 100 : 0] as [number, number])), p: keys([0, [100, 40]], [59, [100, 110]]) }), panel([0, 0, 0])]) },
  { name: 'one frame every few hours', expect: ['duration'], animation: film([ball()], { fr: 0.0001 }) },
  { name: 'pale grey on white', expect: ['low-contrast'], options: { backgrounds: ['#ffffff'] }, animation: film([layer('ball', group(oval(50), fill([0.8, 0.8, 0.8])), { p: slide })]) },
  { name: 'white artwork on a white page', expect: ['blank', 'hidden-layers'], options: { backgrounds: ['#ffffff'] }, animation: film([layer('ball', group(oval(50), fill(WHITE)), { p: slide })]) },
  { name: 'five flashes a second', expect: ['flashing'], animation: strobe(3) },
  { name: 'red flashes', expect: ['flashing'], animation: film([layer('red', group(rect(W, H), fill([1, 0, 0])), { o: hold(...Array.from({ length: 20 }, (_, i) => [i * 3, i % 2 ? 0 : 100] as [number, number])) }), panel([0.1, 0.1, 0.1])]) },
  { name: 'jumps when it loops', expect: ['loop-jump'], options: { loop: true }, animation: film([layer('ball', group(oval(60), fill(BLUE)), { p: keys([0, [40, 75]], [59, [160, 75]]) })]) },
  { name: 'code hidden in a layer', expect: ['file-unsafe'], animation: film([ball({ r: { a: 0, k: 0, x: 'wiggle(2, 6)' } })]) },
  { name: 'image loaded from the web', expect: ['file-unsafe'], animation: film([{ ...ball(), ty: 2, refId: 'photo' }], { assets: [{ id: 'photo', w: 10, h: 10, u: 'https://example.com/', p: 'a.png', e: 0 }] }) },
  { name: 'shape group with no transform', expect: ['file-invalid'], animation: film([layer('ball', [{ ty: 'gr', it: [oval(40), fill(BLUE)] }], { p: slide })]) },
  { name: 'not an animation', expect: ['file-invalid'], animation: { hello: 'world' } },
  { name: 'empty list', expect: ['file-invalid'], animation: [] },

  // ---- good animations that a careless gate would block
  { name: 'approval checkpoint', expect: 'pass', animation: load('approval-checkpoint') },
  { name: 'confidence routing', expect: 'pass', animation: load('confidence-routing') },
  { name: 'regression rollback', expect: 'pass', animation: load('regression-rollback') },
  { name: 'starts empty, then pops in', expect: 'pass', animation: film([layer('tick', group(oval(70), fill(GREEN)), { s: keys([0, [0, 0]], [20, [110, 110]], [30, [100, 100]]) })]) },
  { name: 'slides in from outside and stays', expect: 'pass', animation: film([layer('card', group(rect(80, 50, 6), fill(BLUE)), { p: keys([0, [-60, 75]], [25, [100, 75]]) })]) },
  { name: 'slow fade between two colours', expect: 'pass', animation: film([layer('dusk', group(rect(W, H), fill([0.9, 0.5, 0.2])), { o: keys([0, 0], [59, 100]) }), panel()]) },
  { name: 'thin line spinner', expect: 'pass', animation: film([layer('arc', group(oval(60), { ty: 'tm', s: still(0), e: still(30), o: still(0), m: 1 }, line(BLUE, 3)), { r: keys([0, 0], [59, 360]) })]) },
  { name: 'gentle glow, one pulse a second', expect: 'pass', animation: film([layer('glow', group(rect(W, H), fill(WHITE)), { o: keys([0, 20], [15, 70], [30, 20], [45, 70], [59, 20]) }), panel()]) },
  { name: 'small light blinking fast', expect: 'pass', animation: film([layer('lamp', group(oval(24), fill([1, 0.7, 0.1])), { o: hold(...Array.from({ length: 20 }, (_, i) => [i * 3, i % 2 ? 0 : 100] as [number, number])) }), panel()]) },
  { name: 'big shapes running off the edges', expect: 'pass', animation: film([layer('blob', group(oval(260), fill(BLUE)), { p: keys([0, [0, 0]], [30, [40, 30]], [59, [0, 0]]) }), panel([0.9, 0.9, 0.95])]) },
  { name: 'white artwork made for a dark page', expect: 'pass', animation: film([layer('ball', group(oval(50), fill(WHITE)), { p: slide })]) },
  { name: 'one guide layer nobody sees', expect: 'pass', animation: film([ball(), layer('note', group(rect(20, 20), fill(GREEN)), { o: still(0) }), layer('ring', group(oval(70), line(GREEN, 4)), { s: keys([0, [90, 90]], [30, [110, 110]], [59, [90, 90]]) })]) },
  { name: 'a helper layer left outside the canvas', expect: 'pass', animation: film([ball(), layer('sizer', group(rect(40, 40), fill(GREEN)), { p: still([-200, -200]) })]) },
  { name: 'the same shape drawn twice', expect: 'pass', animation: film([ball(), ball()]) },
  { name: 'hair-thin line sweeping round', expect: 'pass', animation: film([layer('hand', group({ ty: 'sh', ks: still({ i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]], v: [[0, 0], [0, -60]], c: false }) }, line(BLUE, 1)), { r: keys([0, 0], [59, 360]) })]) },
  { name: 'gradient fill', expect: 'pass', animation: film([layer('ball', group(oval(60), { ty: 'gf', o: still(100), r: 1, t: 1, s: still([-30, 0]), e: still([30, 0]), g: { p: 2, k: still([0, 0.1, 0.3, 0.9, 1, 0.8, 0.1, 0.4]) } }), { p: slide })]) },
  { name: 'star shape and separate x and y', expect: 'pass', animation: film([layer('star', group({ ty: 'sr', sy: 1, d: 1, pt: still(5), p: still([0, 0]), r: still(0), ir: still(14), is: still(0), or: still(32), os: still(0) }, fill(BLUE)), { p: { s: true, x: keys([0, 50], [30, 150], [59, 50]), y: still(75) } })]) },
  { name: 'older file without the "a" flags', expect: 'pass', animation: change(film([ball()]), (a) => JSON.stringify(a, (_key, value) => { if (value && typeof value === 'object' && 'a' in value && 'k' in value) delete value.a; return value; })) },
  { name: 'picture stored inside the file', expect: 'pass', animation: film([{ ...ball(), ty: 2, refId: 'photo', shapes: undefined }], { assets: [{ id: 'photo', w: 40, h: 40, u: '', e: 1, p: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAMElEQVR42u3NQQkAAAgEsEtiMLMbxhKCn8H+S/W8iFgsFovFYrFYLBaLxWKxWHxnAexhTXlGrliOAAAAAElFTkSuQmCC' }] }) },
];

const AGENT_CASES: Case[] = [
  { name: 'agent lottie: a phone screen in a barely different grey (strict)', expect: 'pass', options: { strict: true, backgrounds: ['#ffffff'] }, animation: JSON.parse(fs.readFileSync(new URL('../bench/2026-12-agents/files/without/t30.json', import.meta.url), 'utf8')) },
];

export const CASES: Case[] = [...AGENT_CASES, ...LOTTIE_CASES, ...WEB_CASES];
