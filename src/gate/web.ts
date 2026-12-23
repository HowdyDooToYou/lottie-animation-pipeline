import { createHash } from 'node:crypto';

import type { Browser, Page } from 'puppeteer-core';

import { judge, onlyFaint, plainName, type Judgement } from './judge.ts';
import { compare, extent, measure, preparePage, type Change } from './probe.ts';
import { LIMITS, RULES } from './rules.ts';
import { attachEvidence, CannotCheckError, DEFAULT_BACKGROUNDS, finding, finish, launch, list, message, normaliseColor } from './shared.ts';
import { addStyles, isWholePage, kindOf, type WebSource } from './source.ts';
import { RASTER, Stage, type FoundClip, type Inventory, type Pivot } from './stage.ts';
import { applyPatch } from './suggest.ts';
import { planTimeline, type Edge, type Timeline } from './timeline.ts';
import { REPORT_SCHEMA, type CheckOptions, type Finding, type LayerRef, type Measurements, type MotionReport, type PatchOperation, type RuleId, type Suggestion } from './types.ts';

// pictures are asked for one at a time, so there is no reason to wait for a 60 Hz screen between them
const FAST = ['--disable-frame-rate-limit', '--disable-gpu-vsync'];

interface Run { findings: Finding[]; checked: RuleId[]; stage: Stage; timeline?: Timeline; measured?: Measurements; judgement?: Judgement }
interface Fix { css: string; explains: string; selectors: string[] }

/** Checks an SVG file, or CSS with the markup it is for. Same rules and same report as Lottie. */
export async function checkWebMotion(text: string, options: CheckOptions = {}): Promise<MotionReport> {
  const backgrounds = (options.backgrounds?.length ? options.backgrounds : DEFAULT_BACKGROUNDS).map(normaliseColor);
  const kind = kindOf(text);
  const source: WebSource = { kind, text, html: options.html };
  if (kind === 'css' && !options.html?.trim()) throw new CannotCheckError('CSS on its own has nothing to draw. Give the markup it is for as well (--html).');
  if (options.size && !(options.size.width >= 16 && options.size.height >= 16 && options.size.width <= 4_000 && options.size.height <= 4_000)) throw new TypeError('size must be between 16 and 4000 pixels each way.');
  const report: MotionReport = {
    schema: REPORT_SCHEMA, ok: false, summary: '',
    animation: { format: kind === 'svg' ? 'svg' : 'css', sha256: createHash('sha256').update(text).digest('hex'), bytes: Buffer.byteLength(text) },
    findings: [], checked: [], backgrounds: [],
  };
  let browser: Browser | undefined;
  try {
    browser = await launch(options.chromiumPath, FAST);
    const bench = await openBench(browser);
    const run = await play(browser, bench, source, backgrounds, options);
    report.findings.push(...run.findings);
    report.checked.push(...run.checked);
    if (run.measured && run.judgement && run.timeline) {
      Object.assign(report.animation, { width: Math.round(run.measured.width), height: Math.round(run.measured.height), fps: run.timeline.fps, frames: run.timeline.frames, seconds: run.timeline.seconds, layers: run.measured.layerCount, loops: run.timeline.loops, ...(run.timeline.coverage ? { coverage: run.timeline.coverage } : {}) });
      report.backgrounds = run.judgement.backgrounds;
      report.still = run.judgement.still;
      if (options.evidenceDirectory || options.inlineEvidence || options.film) await attachEvidence(bench.page, report, run.measured, run.judgement, options);
      await run.stage.close();
      if (options.suggest !== false) report.suggestion = await findSuggestion(browser, bench, source, run, backgrounds, options);
    }
  } catch (error) {
    if (error instanceof CannotCheckError) throw error;
    throw new CannotCheckError(`The animation could not be checked: ${message(error)}`);
  } finally {
    await browser?.close().catch(() => undefined);
  }
  return finish(report, options);
}

/** A clean page that only ever sees pictures. The file being checked never gets near it. */
interface Bench { page: Page; stage?: Stage }
async function openBench(browser: Browser): Promise<Bench> {
  const bench: Bench = { page: await browser.newPage() };
  bench.page.setDefaultTimeout(240_000);
  await bench.page.setContent('<!doctype html><meta charset="utf-8">');
  await preparePage(bench.page);
  await bench.page.exposeFunction('__motionproofStage', async (what: string, first: number, second?: number | boolean) => {
    if (!bench.stage) throw new Error('nothing is being checked');
    return await bench.stage.answer(what, first, second);
  });
  return bench;
}

async function play(browser: Browser, bench: Bench, source: WebSource, backgrounds: string[], options: CheckOptions): Promise<Run> {
  const checked: RuleId[] = ['file-invalid'];
  const findings: Finding[] = [];
  const centre = source.kind !== 'svg' && !options.size && !isWholePage(source.kind === 'css' ? source.html ?? '' : source.text);
  const stage = await Stage.open(browser, source, { size: options.size, centre });
  bench.stage = stage;
  const { inventory } = stage;
  if (inventory.error) return { findings: [problem('file-invalid', `It is not a complete SVG file: ${plainText(inventory.error)}.`, { measured: { problems: 1 }, limit: { problems: 0 } })], checked, stage };

  checked.push('file-unsafe', 'broken-keyframes', 'file-too-big', 'duration');
  const unsafe = [...inventory.unsafe, ...(inventory.unsafe.length ? [] : [...stage.requested].map(() => 'a file from outside'))];
  if (unsafe.length) return { findings: [problem('file-unsafe', `It relies on things that are not safe or portable: ${list(unsafe.map(plainText))}.`, { measured: { places: unsafe.length }, limit: { places: 0 } })], checked, stage };
  const bytes = Buffer.byteLength(source.text) + Buffer.byteLength(source.kind === 'css' ? source.html ?? '' : '');
  if (bytes > LIMITS.maxBytes) findings.push(problem('file-too-big', `The file is ${Math.round(bytes / 1000)} kB.`, { measured: { bytes }, limit: { bytes: LIMITS.maxBytes } }));
  findings.push(...faultFindings(inventory));

  const timeline = planTimeline(inventory.clips);
  const longest = Math.max(0, ...inventory.clips.map((clip) => clip.duration * (clip.iterations ?? 1)));
  if (inventory.clips.length && longest < LIMITS.minSeconds * 1000) findings.push(problem('duration', `It is over in ${Number((longest / 1000).toFixed(3))} seconds.`, { measured: { seconds: longest / 1000 }, limit: { seconds: LIMITS.minSeconds } }));
  if (timeline.tooLong) findings.push(problem('duration', `It takes ${timeline.tooLong} seconds to play through, so only the first ${timeline.seconds} seconds were looked at. That is fine if it is meant to be slow.`, { severity: 'warning', depends: true, measured: { seconds: timeline.tooLong }, limit: { seconds: LIMITS.maxPlayedSeconds } }));

  await stage.survey(timeline.seconds, timeline.fps, source.kind !== 'svg' && !options.size ? (png) => extent(bench.page, png) : undefined);
  const request = {
    sheet: { raster: RASTER, w: stage.clip.width, h: stage.clip.height, fps: timeline.fps, first: 0, frames: timeline.frames, firstIsBack: true, edges: source.kind === 'svg' || Boolean(options.size), noun: 'element', parts: stage.parts.map((part) => ({ ...part, from: 0, to: timeline.frames - 1 })) },
    backgrounds, minShiftShare: LIMITS.minShiftShare, maxLayers: LIMITS.maxLayersInspected,
  };
  let measured = await measure(bench.page, request);
  if (onlyFaint(measured)) measured = await measure(bench.page, { ...request, faint: true });
  if (await stage.strays() > 0) throw new CannotCheckError('One animation starts another part-way through, and MotionProof cannot hold the second one still.');
  if (stage.requested.size) return { findings: [problem('file-unsafe', 'It tries to load a file from outside while it plays.', { measured: { places: stage.requested.size }, limit: { places: 0 } })], checked, stage };

  // the file repeats by itself, so its joins are inside the timeline and are looked at separately
  const judgement = judge(measured, { loop: false, backgrounds: options.backgrounds, decorative: options.decorative });
  for (const item of judgement.findings) {
    item.fix = RULES[item.rule].web ?? item.fix;
    if (item.rule === 'frozen' && !inventory.clips.length) item.problem = 'Nothing moves: no animation starts by itself.';
  }
  checked.push(...judgement.checked, 'snap', 'reduced-motion');
  if (source.kind === 'svg' || /<svg/i.test(source.html ?? source.text)) checked.push('wrong-pivot');
  const shown = judgement.backgrounds.length ? judgement.backgrounds.reduce((best, one, i, all) => (one.contrast > all[best].contrast ? i : best), 0) : 0;
  const empty = judgement.findings.some((item) => item.rule === 'blank' && item.measured.visibleFrames === 0);
  if (!empty) {
    // causes before symptoms: a shape that swings out of view is also blank half the time
    findings.push(...pivotFindings(stage.pivots));
    findings.push(...await edgeFindings(bench, stage, timeline, measured, shown, backgrounds));
    findings.push(...await reducedFindings(browser, bench, source, stage, inventory, timeline, measured, shown, backgrounds, { size: options.size, centre }));
  }
  findings.push(...judgement.findings);
  bench.stage = stage;
  return { findings, checked, stage, timeline, measured, judgement };
}

const problem = (rule: RuleId, text: string, extra: Partial<Finding> = {}): Finding => finding(rule, text, { fix: RULES[rule].web ?? RULES[rule].fix, ...extra });
/** Names and messages come from the file and end up in front of an agent: one line, and short. */
const plainText = (text: string) => text.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 140).replace(/\.$/, '');
const quoted = (name: string) => `“${plainName(name, 0, 'Animation')}”`;
const some = (names: string[]) => { const unique = [...new Set(names.map(quoted))]; return unique.length > 3 ? `${unique.slice(0, 3).join(', ')} and ${unique.length - 3} more` : unique.join(', '); };
const refs = (items: { name: string; path: string }[]): LayerRef[] => {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.path) && seen.add(item.path)).slice(0, 20).map((item, index) => ({ index, name: plainName(item.name, index, 'Animation'), path: plainText(item.path) }));
};

function faultFindings(inventory: Inventory): Finding[] {
  const out: Finding[] = [];
  const of = (kind: string) => inventory.faults.filter((fault) => fault.kind === kind);
  const add = (kind: string, text: (names: string, count: number) => string, extra: Partial<Finding> = {}) => {
    const group = of(kind);
    if (group.length) out.push(problem('broken-keyframes', text(some(group.map((fault) => fault.name)), new Set(group.map((fault) => fault.name)).size), { measured: { animations: group.length }, limit: { animations: 0 }, where: { layers: refs(group.filter((fault) => fault.path)) }, ...extra }));
  };
  add('missing-keyframes', (names) => { const instead = of('missing-keyframes').find((fault) => fault.instead)?.instead; return `The file asks for keyframes called ${names}, which do not exist${instead ? `. The closest name is ${some(instead.split(', ').filter((name) => !of('missing-keyframes').some((fault) => fault.name === name)).slice(0, 1))}` : ''}.`; });
  add('no-duration', (names, count) => `${names} ${count === 1 ? 'has' : 'have'} no duration, so ${count === 1 ? 'it never plays' : 'they never play'}.`);
  add('bad-target', (names, count) => `${names} ${count === 1 ? 'does' : 'do'} not point at anything ${count === 1 ? 'it' : 'they'} can animate.`);
  add('waits', (names, count) => `${names} ${count === 1 ? 'waits' : 'wait'} for a click or a script, so ${count === 1 ? 'it was' : 'they were'} not played.`, { severity: 'warning', depends: true });
  // a stylesheet full of spare keyframes is a library, not a mistake
  if (new Set(of('unused').map((fault) => fault.name)).size <= 5) add('unused', (names, count) => `Nothing uses the keyframes ${names} here. ${count === 1 ? 'If it plays' : 'If they play'} on hover or click, that was not checked.`, { severity: 'warning', depends: true });
  return out;
}

/** Looks just before and just after every moment an animation starts late, ends, or begins again. */
async function edgeFindings(bench: Bench, stage: Stage, timeline: Timeline, m: Measurements, view: number, backgrounds: string[]): Promise<Finding[]> {
  const peak = Math.max(1, ...m.backgrounds[view].visible);
  // a slow fade has hardly any steps big enough to notice, and then the jumps themselves are the usual step
  const jumps = timeline.edges.reduce((sum, edge) => sum + (edge.kind === 'loop' ? Math.ceil((timeline.seconds * 1000) / edge.clips[0].duration) : 1), 0);
  const step = m.backgrounds[view].stepCount > jumps * 2 ? m.backgrounds[view].step : 0;
  const worst = new Map<Edge['kind'], { edge: Edge; change: Change; share: number; clips: FoundClip[] }>();
  for (const edge of timeline.edges) {
    const [before, after] = [await stage.at(Math.max(0, edge.ms - 1)), await stage.at(edge.ms + 1)];
    if (before === after) continue;
    const change = (await compare(bench.page, before, after, backgrounds))[view];
    const share = change.changed / peak;
    if (change.changed < Math.max(20, m.pixels * LIMITS.minMotionShare) || share < LIMITS.snapShare || change.changed < step * LIMITS.loopJumpRatio) continue;
    const known = worst.get(edge.kind);
    const clips = [...(known?.clips ?? []), ...edge.clips as FoundClip[]];
    worst.set(edge.kind, !known || share > known.share ? { edge, change, share, clips } : { ...known, clips });
  }
  return [...worst].map(([kind, { edge, change, share, clips }]) => {
    const vanishes = change.after < change.before * 0.1;
    const names = some(clips.map((clip) => clip.name));
    const frame = Math.min(m.frames - 1, Math.round((edge.ms / 1000) * m.fps));
    const extra: Partial<Finding> = { measured: { changedShare: Number(share.toFixed(2)) }, limit: { changedShare: LIMITS.snapShare }, where: { frames: [Math.max(0, frame - 2), Math.min(m.frames - 1, frame + 2)], seconds: [Number((edge.ms / 1000).toFixed(2)), Number((edge.ms / 1000).toFixed(2))], layers: refs(clips) } };
    const amount = `${Math.min(100, Math.round(share * 100))}% of the artwork`;
    if (kind === 'loop') return problem('loop-jump', `${amount} jumps each time ${names} starts again.`, { ...extra, severity: 'warning' });
    if (kind === 'end') return problem('snap', vanishes ? `Everything disappears the moment ${names} finishes.` : `${amount} jumps back the moment ${names} finishes.`, extra);
    return problem('snap', `${amount} jumps when ${names} starts, because the element shows its normal look during the delay.`, { ...extra, severity: 'warning' });
  });
}

function pivotFindings(pivots: Pivot[]): Finding[] {
  const out: Finding[] = [];
  const turning = pivots.filter((pivot) => pivot.turn >= LIMITS.minPivotTurn);
  const growing = pivots.filter((pivot) => pivot.turn < LIMITS.minPivotTurn && pivot.grows > 1.25);
  if (turning.length) out.push(problem('wrong-pivot', `${some(turning.map((pivot) => pivot.name))} turns the artwork round the top left corner of the picture instead of its own middle.`, { measured: { turnDegrees: Math.round(Math.max(...turning.map((pivot) => pivot.turn))) }, limit: { turnDegrees: LIMITS.minPivotTurn }, where: { layers: refs(turning) } }));
  if (growing.length) out.push(problem('wrong-pivot', `${some(growing.map((pivot) => pivot.name))} grows the artwork from the top left corner of the picture instead of its own middle.`, { severity: 'warning', measured: { scale: Number(Math.min(99, Math.max(...growing.map((pivot) => pivot.grows))).toFixed(1)) }, limit: { scale: 1.25 }, where: { layers: refs(growing) } }));
  return out;
}

/** Plays it again the way it looks to someone who has turned motion off. */
async function reducedFindings(browser: Browser, bench: Bench, source: WebSource, normal: Stage, inventory: Inventory, timeline: Timeline, m: Measurements, view: number, backgrounds: string[], options: { size?: CheckOptions['size']; centre: boolean }): Promise<Finding[]> {
  const moving = inventory.clips.filter((clip) => clip.moves);
  if (!inventory.clips.length) return [];
  const css = inventory.clips.filter((clip) => !clip.smil);
  const stage = css.length ? await Stage.open(browser, source, { ...options, reduced: true }) : normal;
  try {
    const same = signature(stage.inventory) === signature(inventory);
    if (stage !== normal && !same) {
      await stage.survey(timeline.seconds, timeline.fps);
      await stage.frame(normal.clip);
      const after = stage.inventory.clips.length ? planTimeline(stage.inventory.clips) : null;
      // uneven moments, so a loop that is empty at regular ones is not mistaken for an empty picture
      const moments = after ? Array.from({ length: 12 }, (_, i) => ((i * 0.618 + 0.13) % 1) * after.seconds * 1000).concat(after.seconds * 1000) : [0];
      let most = 0;
      for (const ms of moments) { const png = await stage.at(ms); most = Math.max(most, (await compare(bench.page, png, png, backgrounds))[view].after); }
      // hiding a decoration outright is a decision; leaving it at opacity 0 is an accident
      const removed = stage.parts.every((part) => part.skip);
      if (!removed && most < Math.max(...m.backgrounds[view].visible) * 0.1) return [problem('reduced-motion', 'People who turn motion off see nothing, because it is only visible while it animates.', { measured: { visibleShare: Number((most / m.pixels).toFixed(4)) }, limit: { visibleShare: LIMITS.minContentShare } })];
    }
    const still = new Set(stage.inventory.clips.filter((clip) => clip.moves && clip.duration >= 100).map((clip) => `${clip.name} ${clip.path} ${clip.duration}`));
    const kept = moving.filter((clip) => still.has(`${clip.name} ${clip.path} ${clip.duration}`));
    if (!kept.length || kept.length < moving.length) return [];
    const smil = kept.every((clip) => clip.smil);
    return [problem('reduced-motion', `It keeps moving for people who turn motion off${smil ? '. SMIL animations cannot follow that setting, so the page has to show a still picture instead' : ''}.`, { severity: 'warning', ...(smil ? { depends: true as const } : {}), measured: { movingAnimations: kept.length }, limit: { movingAnimations: 0 }, where: { layers: refs(kept) } })];
  } finally { if (stage !== normal) await stage.close(); }
}

const signature = (inventory: Inventory) => JSON.stringify(inventory.clips);

// ---- tested fixes

const usable = (selector: string) => selector.length > 0 && selector.length < 300 && !/[<{};@]|&/.test(selector);
function proposeStyles(run: Run): Fix[] {
  const { inventory, pivots } = run.stage;
  const failing = new Set(run.findings.map((item) => item.rule));
  const out: Fix[] = [];
  const add = (targets: { selector: string; inline: boolean }[], css: string, explains: (names: string) => string, wrap = (rule: string) => rule) => {
    const selectors = [...new Set(targets.map((target) => target.selector))].filter(usable);
    if (!selectors.length) return;
    const force = targets.some((target) => target.inline) ? ' !important' : '';
    const body = css.split('; ').map((line) => `${line}${force};`).join(' ');
    const shown = selectors.slice(0, 3).map(plainText).join(', ') + (selectors.length > 3 ? ` and ${selectors.length - 3} more` : '');
    out.push({ css: wrap(`${selectors.join(', ')} { ${body} }`), explains: explains(shown), selectors });
  };
  if (failing.has('broken-keyframes')) for (const fault of inventory.faults) {
    if (fault.kind === 'missing-keyframes' && fault.instead && /^[\w\-, ]+$/.test(fault.instead)) add([fault], `animation-name: ${fault.instead}`, (names) => `Use the keyframes that do exist on ${names}: animation-name: ${fault.instead}.`);
    if (fault.kind === 'no-duration') add([fault], 'animation-duration: 1s', (names) => `Give ${names} a duration of one second.`);
  }
  if (failing.has('wrong-pivot') && pivots.length) add(pivots, 'transform-box: fill-box; transform-origin: center', (names) => `Turn ${names} round its own middle.`);
  if (failing.has('snap') || failing.has('blank')) {
    const loose = inventory.clips.filter((clip) => !clip.smil && ((clip.iterations !== null && !clip.holdsEnd) || (clip.delay > 0 && !clip.holdsStart)));
    if (loose.length) add(loose, 'animation-fill-mode: both', (names) => `Hold the first and last keyframes of ${names}.`);
  }
  const moving = inventory.clips.filter((clip) => !clip.smil && clip.moves);
  if (failing.has('reduced-motion') && moving.length) {
    const wrap = (rule: string) => `@media (prefers-reduced-motion: reduce) { ${rule} }`;
    if (run.findings.some((item) => item.rule === 'reduced-motion' && item.severity === 'warning')) add(moving, 'animation: none', (names) => `Stop ${names} for people who turn motion off.`, wrap);
  }
  if (failing.has('reduced-motion')) {
    // the names are written out, because a rule that says animation: none has removed them
    const named = new Map<string, FoundClip[]>();
    for (const clip of inventory.clips) if (!clip.smil && /^[\w-]+$/.test(clip.name)) named.set(clip.selector, [...(named.get(clip.selector) ?? []).filter((other) => other.name !== clip.name), clip]);
    const groups = new Map<string, FoundClip[]>();
    for (const clips of named.values()) { const key = clips.map((clip) => clip.name).join(', '); groups.set(key, [...(groups.get(key) ?? []), ...clips]); }
    const before = out.length;
    for (const [names, clips] of groups) add(clips, `animation-name: ${names}; animation-duration: 0.01ms; animation-delay: 0s; animation-iteration-count: 1; animation-fill-mode: forwards`, (targets) => `Go straight to the end of ${targets} for people who turn motion off.`, (rule) => `@media (prefers-reduced-motion: reduce) { ${rule} }`);
    // they only work together, so they are tried together
    const parts = out.splice(before);
    if (parts.length) out.push({ css: parts.map((part) => part.css).join('\n'), explains: parts.map((part) => part.explains).join(' '), selectors: parts.flatMap((part) => part.selectors) });
  }
  return out;
}

/** Adds one small rule at a time, plays the whole thing again, and keeps only what helps. */
async function findSuggestion(browser: Browser, bench: Bench, source: WebSource, first: Run, backgrounds: string[], options: CheckOptions): Promise<Suggestion | undefined> {
  const blocking = (items: Finding[]) => new Set(items.filter((item) => item.severity === 'error' || (options.strict && !item.depends)).map((item) => item.rule));
  const weight = (items: Finding[]) => items.reduce((sum, item) => sum + (item.severity === 'error' ? 100 : item.depends ? 0 : 10) + (item.where.layers?.length ?? 0), 0);
  const start = blocking(first.findings);
  let state = first;
  let text = source.text;
  const patch: PatchOperation[] = [];
  const explains: string[] = [];
  const tried = new Set<string>();
  for (let round = 0; round < 6 && blocking(state.findings).size; round += 1) {
    const fix = proposeStyles(state).find((item) => !tried.has(item.css));
    if (!fix) break;
    tried.add(fix.css);
    let run: Run | undefined;
    try {
      const operation = addStyles({ ...source, text }, fix.css);
      const next = applyPatch(text, [operation]);
      run = await play(browser, bench, { ...source, text: next }, backgrounds, options);
      // once it plays, more can be seen, so a new warning is progress but a new error is not
      const before = new Set(state.findings.map((item) => item.rule));
      if (run.measured && !run.findings.some((item) => item.severity === 'error' && !before.has(item.rule)) && weight(run.findings) < weight(state.findings)) {
        state = run; text = next; patch.push(operation); explains.push(fix.explains);
      }
    } catch { /* a change that cannot be played is not a fix */ } finally { await run?.stage.close(); }
  }
  const left = blocking(state.findings);
  const clears = [...start].filter((rule) => !left.has(rule));
  return clears.length ? { patch, explains, clears, leaves: [...left] } : undefined;
}
