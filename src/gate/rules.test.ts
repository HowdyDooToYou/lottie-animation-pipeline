import assert from 'node:assert/strict';
import test from 'node:test';

import { runCheck, runRules } from './commands.ts';
import { findFlashing } from './flash.ts';
import { brokenKeyframes, linearEasing } from './keyframes.ts';
import { portabilityProblems } from './portable.ts';
import { RULES } from './rules.ts';
import { structureProblems } from './structure.ts';
import { applyPatch } from './suggest.ts';

const series = (frames: number, value: (t: number, point: number) => number, points = 100) => Array.from({ length: frames }, (_, t) => Array.from({ length: points }, (_v, p) => value(t, p)));
const quiet = (frames: number) => series(frames, () => 0);
const io = () => { const out = { text: '', error: '' }; return { out, stdout: { write: (text: string) => { out.text += text; } }, stderr: { write: (text: string) => { out.error += text; } } }; };

test('three flashes a second are allowed and four are not', () => {
  const blink = (perSecond: number) => series(60, (t) => (Math.floor((t * perSecond * 2) / 30) % 2 ? 1000 : 0));
  assert.equal(findFlashing(blink(3), quiet(60), 30, false), null);
  const four = findFlashing(blink(4), quiet(60), 30, false);
  assert.ok(four && four.share === 1 && four.perSecond >= 3.5);
});

test('a flash too faint, too bright, or too small in area is not reported as full-screen', () => {
  assert.equal(findFlashing(series(60, (t) => (t % 2 ? 90 : 0)), quiet(60), 30), null, 'under 10% change');
  assert.equal(findFlashing(series(60, (t) => (t % 2 ? 1000 : 850)), quiet(60), 30), null, 'darker side above 0.8');
  assert.equal(findFlashing(series(60, (t, p) => (p < 10 && t % 2 ? 1000 : 0)), quiet(60), 30)?.share, 0.1);
});

test('red flashes count even when brightness barely changes', () => {
  assert.equal(findFlashing(quiet(60), series(60, (t) => (t % 2 ? 900 : 0)), 30)?.kind, 'red');
});

test('a loop too short to flash once through can flash when it repeats', () => {
  const short = series(6, (t) => (t < 3 ? 0 : 1000));
  assert.equal(findFlashing(short, quiet(6), 30, false), null);
  assert.ok(findFlashing(short, quiet(6), 30, true));
});

test('missing easing is found, but holds, text and unchanging keys are left alone', () => {
  const easing = { i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } };
  const animation = { layers: [{ ks: {
    bad: { a: 1, k: [{ t: 0, s: [0] }, { t: 9, s: [1] }] },
    half: { a: 1, k: [{ t: 0, s: [0], i: easing.i }, { t: 9, s: [1] }] },
    fine: { a: 1, k: [{ t: 0, s: [0], ...easing }, { t: 9, s: [1] }] },
    held: { a: 1, k: [{ t: 0, s: [0], h: 1 }, { t: 9, s: [1] }] },
    same: { a: 1, k: [{ t: 0, s: [1] }, { t: 9, s: [1] }] },
    words: { k: [{ t: 0, s: { t: 'a' } }, { t: 9, s: { t: 'b' } }] },
  } }] };
  const broken = brokenKeyframes(animation);
  assert.deepEqual(broken.map((item) => item.path), ['/layers/0/ks/bad/k/0', '/layers/0/ks/half/k/0']);
  assert.deepEqual(brokenKeyframes(applyPatch(animation, linearEasing(broken))), []);
});

test('structure problems say exactly where they are', () => {
  const problems = structureProblems({ w: 10, h: 0, fr: 30, ip: 0, op: 10, layers: [{ ty: 4, ip: 0, op: 10, ks: {}, shapes: [{ ty: 'gr', it: [{ ty: 'fl' }] }] }] });
  assert.deepEqual(problems.map((item) => item.path), ['/h', '/layers/0/st', '/layers/0/shapes/0/it']);
});

test('a picture inside the file is fine, a linked one is not', () => {
  const image = (p: string, u = '') => ({ layers: [{ ty: 2, ip: 0, op: 1, ks: {}, refId: 'a' }], assets: [{ id: 'a', u, p }] });
  assert.equal(portabilityProblems(image('data:image/png;base64,AAAA'), { embeddedImages: true }).length, 0);
  assert.ok(portabilityProblems(image('data:image/png;base64,AAAA', 'https://example.com/'), { embeddedImages: true }).length > 0, 'players join u and p, so this would be fetched');
  assert.ok(portabilityProblems(image('a.png', 'https://example.com/'), { embeddedImages: true }).length > 0);
  assert.ok(portabilityProblems(image('data:image/svg+xml,<svg/>'), { embeddedImages: true }).length > 0, 'SVG can carry scripts');
});

test('patches change a copy, and refuse paths that are missing or unsafe', () => {
  const source = { layers: [{ n: 1 }, { n: 2 }, { n: 3 }] };
  assert.deepEqual(applyPatch(source, [{ op: 'move', from: '/layers/0', path: '/layers/2' }]).layers.map((item) => item.n), [2, 3, 1]);
  assert.equal(source.layers[0].n, 1);
  assert.throws(() => applyPatch(source, [{ op: 'replace', path: '/layers/9/n', value: 1 }]));
  assert.throws(() => applyPatch(source, [{ op: 'add', path: '/__proto__/polluted', value: 1 }]));
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('the command line never reports success for something it did not check', async () => {
  const missing = io();
  assert.equal(await runCheck(['no-such-file.json', '--json'], missing), 3);
  assert.equal(JSON.parse(missing.out.text).ok, false);
  assert.equal(await runCheck(['animation.lottie'], io()), 3);
  assert.equal(await runCheck([], io()), 2);
  assert.equal(await runCheck(['a.json', '--nonsense'], io()), 2);
  assert.equal(await runCheck(['a.json', '--background', 'blue'], io()), 2);
  assert.equal(await runCheck(['a.json', '--write-fix', './a.json'], io()), 2, 'must not overwrite the original');
});

test('every rule explains itself', () => {
  for (const [id, rule] of Object.entries(RULES)) {
    assert.equal(rule.id, id);
    for (const text of [rule.catches, rule.why, rule.fix]) assert.ok(text.length > 15 && text.endsWith('.'));
  }
  const one = io();
  assert.equal(runRules(['frozen', '--json'], one), 0);
  assert.equal(JSON.parse(one.out.text).rules.length, 1);
  assert.equal(runRules(['nope'], io()), 2);
});
