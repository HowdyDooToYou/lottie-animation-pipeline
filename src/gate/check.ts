import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

import type { Browser, Page } from 'puppeteer-core';

import { brokenKeyframes, linearEasing } from './keyframes.ts';
import { judge, onlyFaint, plainName, type Judgement } from './judge.ts';
import { portabilityProblems } from './portable.ts';
import { measure, preparePage } from './probe.ts';
import { LIMITS } from './rules.ts';
import { attachEvidence, CannotCheckError, DEFAULT_BACKGROUNDS, finding, finish, launch, list, message, normaliseColor } from './shared.ts';
import { structureProblems } from './structure.ts';
import { applyPatch, proposeFixes } from './suggest.ts';
import { REPORT_SCHEMA, type CheckOptions, type Finding, type Measurements, type MotionReport, type PatchOperation, type Suggestion } from './types.ts';
import { checkWebMotion } from './web.ts';

export { CannotCheckError };

const require = createRequire(import.meta.url);
const MAX_SUGGESTIONS = 6;
const SCOPE = { minShiftShare: LIMITS.minShiftShare, maxLayers: LIMITS.maxLayersInspected };

export async function checkMotion(source: unknown, options: CheckOptions = {}): Promise<MotionReport> {
  if (typeof source === 'string') return checkWebMotion(source, options);
  const backgrounds = (options.backgrounds?.length ? options.backgrounds : DEFAULT_BACKGROUNDS).map(normaliseColor);
  const text = JSON.stringify(source) ?? '';
  const report: MotionReport = {
    schema: REPORT_SCHEMA, ok: false, summary: '',
    animation: { format: 'lottie', sha256: createHash('sha256').update(text).digest('hex'), bytes: Buffer.byteLength(text) },
    findings: [], checked: [], backgrounds: [],
  };

  // ---- without playing it
  report.checked.push('file-invalid', 'file-unsafe', 'broken-keyframes', 'file-too-big', 'duration');
  report.findings.push(...fileFindings(source, report.animation.bytes));
  if (report.findings.some((finding) => finding.rule !== 'file-too-big')) return finish(report, options);
  // Files with broken keyframes look different every time, so there is no one picture to judge. Judge
  // the file with the easing filled in, and say so.
  const broken = brokenKeyframes(source);
  const easing = linearEasing(broken);
  const animation = applyPatch(source, easing) as Record<string, unknown> & { w: number; h: number; fr: number; ip: number; op: number; layers: { nm?: string }[] };
  if (broken.length) {
    const indexes = [...new Set(broken.map((item) => item.layer).filter((index) => index !== null))];
    report.findings.push(finding('broken-keyframes', `${broken.length} keyframe${broken.length === 1 ? ' has' : 's have'} no easing, so the animation looks different every time it plays. Anything else listed here describes it with straight-line easing filled in.`, {
      measured: { keyframes: broken.length }, limit: { keyframes: 0 },
      where: { paths: broken.slice(0, 20).map((item) => item.path), layers: indexes.map((index) => ({ index, name: plainName(animation.layers[index].nm, index), path: `/layers/${index}` })) },
    }));
  }
  const frames = Math.round(animation.op - animation.ip);
  Object.assign(report.animation, { width: animation.w, height: animation.h, fps: animation.fr, frames, seconds: Number((frames / animation.fr).toFixed(2)), layers: animation.layers.length });

  // ---- by playing it
  let browser: Browser | undefined;
  try {
    browser = await launch(options.chromiumPath);
    const page = await openPage(browser, animation);
    let measured: Measurements;
    try {
      measured = await measure(page, { animation, backgrounds, ...SCOPE });
      if (onlyFaint(measured)) measured = await measure(page, { animation, backgrounds, ...SCOPE, faint: true });
    } catch (error) {
      // a crash or a timeout is our problem, not a verdict on the file
      if (/timed out|Protocol error|Target closed|detached|crash/i.test(message(error))) throw error;
      report.checked.push('blank');
      report.findings.push(finding('blank', `The player could not draw it: ${message(error)}.`));
      return finish(report, options);
    }
    const judgement = judge(measured, { loop: options.loop, backgrounds: options.backgrounds, decorative: options.decorative });
    report.findings.push(...judgement.findings);
    report.checked.push(...judgement.checked);
    report.backgrounds = judgement.backgrounds;
    report.still = judgement.still;
    if (options.evidenceDirectory || options.inlineEvidence || options.film) await attachEvidence(page, report, measured, judgement, options);
    if (options.suggest !== false && report.findings.some((item) => item.severity === 'error')) {
      report.suggestion = await findSuggestion(page, animation, measured, report.findings, backgrounds, options, easing);
    }
  } catch (error) {
    if (error instanceof CannotCheckError) throw error;
    throw new CannotCheckError(`The animation could not be checked: ${message(error)}`);
  } finally {
    await browser?.close().catch(() => undefined);
  }
  return finish(report, options);
}

function fileFindings(source: unknown, bytes: number): Finding[] {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return [finding('file-invalid', 'This is not a Lottie animation: the file must contain one JSON object.')];
  const out: Finding[] = [];
  const animation = source as Record<string, unknown>;
  const unsafe = portabilityProblems(animation, { embeddedImages: true });
  if (unsafe.length) out.push(finding('file-unsafe', `It relies on things that are not safe or portable: ${list(unsafe)}.`, { measured: { places: unsafe.length }, limit: { places: 0 } }));
  const broken = structureProblems(animation);
  if (broken.length) {
    out.push(finding('file-invalid', `It is not a complete Lottie animation: ${list(broken.map((item) => `${item.path} ${item.problem}`))}.`, { measured: { problems: broken.length }, limit: { problems: 0 }, where: { paths: broken.slice(0, 20).map((item) => item.path) } }));
    return out;
  }
  const frames = Number(animation.op) - Number(animation.ip);
  const seconds = Number((frames / Number(animation.fr)).toFixed(3));
  if (frames > LIMITS.maxFrames) out.push(finding('duration', `It is ${Math.round(frames)} frames long.`, { measured: { frames: Math.round(frames) }, limit: { frames: LIMITS.maxFrames } }));
  else if (seconds > LIMITS.maxSeconds || seconds < LIMITS.minSeconds) out.push(finding('duration', `It lasts ${seconds} seconds at ${animation.fr} frames a second.`, { measured: { seconds }, limit: { seconds: seconds < LIMITS.minSeconds ? LIMITS.minSeconds : LIMITS.maxSeconds } }));
  if (bytes > LIMITS.maxBytes) out.push(finding('file-too-big', `The file is ${Math.round(bytes / 1000)} kB.`, { measured: { bytes }, limit: { bytes: LIMITS.maxBytes } }));
  return out;
}

/** Try each small change, keep the ones that help, and only report what a fresh run confirms. */
async function findSuggestion(page: Page, animation: Record<string, unknown>, measured: Measurements, findings: Finding[], backgrounds: string[], options: CheckOptions, easing: PatchOperation[]): Promise<Suggestion | undefined> {
  const errors = (items: Finding[]) => new Set(items.filter((item) => item.severity === 'error').map((item) => item.rule));
  const weight = (items: Finding[]) => items.reduce((sum, item) => sum + (item.severity === 'error' ? 100 : 1) + (item.where.layers?.length ?? 0), 0);
  const patch: PatchOperation[] = [...easing];
  const explains: string[] = easing.length ? [`Add straight-line easing to ${easing.length / 2} keyframe${easing.length === 2 ? '' : 's'}.`] : [];
  let current = animation;
  let state = { measured, findings: findings.filter((item) => item.rule !== 'broken-keyframes') };
  const tried = new Set<string>();
  for (let round = 0; round < MAX_SUGGESTIONS && errors(state.findings).size > 0; round += 1) {
    const candidate = proposeFixes(current, state.measured, state.findings).find((item) => !tried.has(JSON.stringify(item.patch)));
    if (!candidate) break;
    tried.add(JSON.stringify(candidate.patch));
    let next: Record<string, unknown>;
    let result: { measured: Measurements; judgement: Judgement };
    try {
      next = applyPatch(current, candidate.patch);
      const again = await measure(page, { animation: next, backgrounds, ...SCOPE });
      result = { measured: again, judgement: judge(again, { loop: options.loop, backgrounds: options.backgrounds, decorative: options.decorative }) };
    } catch { continue; }
    const before = errors(state.findings);
    const introduced = [...errors(result.judgement.findings)].some((rule) => !before.has(rule));
    if (introduced || weight(result.judgement.findings) >= weight(state.findings)) continue;
    current = next; state = { measured: result.measured, findings: result.judgement.findings };
    patch.push(...candidate.patch); explains.push(candidate.explains);
  }
  const start = errors(findings);
  const left = errors(state.findings);
  const clears = [...start].filter((rule) => !left.has(rule));
  return clears.length ? { patch, explains, clears, leaves: [...left] } : undefined;
}

async function openPage(browser: Browser, animation: { w: number; h: number }): Promise<Page> {
  const page = await browser.newPage();
  page.setDefaultTimeout(240_000);
  await page.setRequestInterception(true);
  page.on('request', (request) => { void (/^(?:https?|wss?|file):/i.test(request.url()) ? request.abort('blockedbyclient') : request.continue()); });
  await page.setViewport({ width: Math.min(2_000, Math.ceil(animation.w)), height: Math.min(2_000, Math.ceil(animation.h)), deviceScaleFactor: 1 });
  await page.setContent('<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}#anim{position:absolute;left:0;top:0}#anim svg{display:block;width:100%;height:100%}</style><div id="anim"></div>');
  await preparePage(page, require.resolve('lottie-web/build/player/lottie_light.min.js'));
  return page;
}

