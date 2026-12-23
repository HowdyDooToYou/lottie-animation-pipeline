import fs from 'node:fs/promises';
import path from 'node:path';

import puppeteer, { type Browser, type Page } from 'puppeteer-core';

import { findChromium } from '../generator/render-validation.ts';
import { chromiumLaunchArguments } from '../motionproof/render.ts';
import type { Judgement } from './judge.ts';
import { lookAt } from './look.ts';
import { drawStrip } from './probe.ts';
import { RULES } from './rules.ts';
import type { CheckOptions, Finding, Measurements, MotionReport, RuleId } from './types.ts';

/** The gate could not do its job. This is never a pass. */
export class CannotCheckError extends Error {}

export const DEFAULT_BACKGROUNDS = ['#ffffff', '#0b0d10'];

export function finish(report: MotionReport, options: CheckOptions): MotionReport {
  if (options.strict) for (const item of report.findings) if (!item.depends) item.severity = 'error';
  report.findings.sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'));
  const errors = report.findings.filter((item) => item.severity === 'error');
  const warnings = report.findings.length - errors.length;
  report.ok = errors.length === 0;
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  report.summary = report.ok
    ? `Passed ${report.checked.length} checks${warnings ? ` with ${plural(warnings, 'warning')}` : ''}.`
    : `Blocked: ${plural(errors.length, 'problem')} to fix. First: ${errors[0].problem}`;
  if (options.since) {
    const before = new Set(options.since.findings.map((item) => item.rule));
    const now = new Set(report.findings.map((item) => item.rule));
    report.progress = { fixed: [...before].filter((rule) => !now.has(rule)), remaining: [...before].filter((rule) => now.has(rule)), introduced: [...now].filter((rule) => !before.has(rule)) };
  }
  return report;
}

export function finding(rule: RuleId, problem: string, extra: Partial<Finding> = {}): Finding {
  return { rule, severity: 'error', problem, fix: RULES[rule].fix, measured: {}, limit: {}, where: {}, ...extra };
}

export async function attachEvidence(page: Page, report: MotionReport, m: Measurements, judgement: Judgement, options: CheckOptions): Promise<void> {
  const directory = options.evidenceDirectory && path.resolve(options.evidenceDirectory);
  if (directory) await fs.mkdir(directory, { recursive: true });
  const best = [...judgement.backgrounds].sort((a, b) => b.contrast - a.contrast)[0]?.color ?? '#ffffff';
  const spread = (from: number, to: number, count: number) => [...new Set(Array.from({ length: count }, (_, i) => Math.round(from + ((to - from) * i) / Math.max(1, count - 1))))];
  const images: NonNullable<NonNullable<MotionReport['evidence']>['images']> = [];
  report.evidence = {};
  const save = async (name: string, rule: RuleId | 'film', png: string): Promise<string | undefined> => {
    if (options.inlineEvidence) images.push({ rule, png });
    if (!directory) return undefined;
    const file = path.join(directory, name);
    await fs.writeFile(file, Buffer.from(png, 'base64'));
    return file;
  };
  const film = await drawStrip(page, { frames: spread(0, m.frames - 1, 20), background: options.backgrounds?.length ? judgement.backgrounds[0].color : best, cell: 300, columns: 5 });
  report.evidence.film = await save('film.png', 'film', film);
  if (options.film) { report.evidence.film = path.resolve(options.film); await fs.mkdir(path.dirname(report.evidence.film), { recursive: true }); await fs.writeFile(report.evidence.film, Buffer.from(film, 'base64')); }
  report.look = lookAt(options.ask, report.evidence.film);
  if (!directory && !options.inlineEvidence) return;
  for (const [i, item] of report.findings.entries()) {
    const [from, to] = item.where.frames ?? [m.firstFrame, m.firstFrame + m.frames - 1];
    if (item.rule === 'hidden-layers' || item.rule === 'reduced-motion') continue; // nothing to photograph: that is the point
    const frames = item.rule === 'loop-jump' && report.animation.format === 'lottie' ? [m.frames - 1, 0]
      // neighbouring frames, so the flash itself is on the page
      : item.rule === 'flashing' ? spread(Math.max(0, to - m.firstFrame - 7), to - m.firstFrame, 8)
        : spread(from - m.firstFrame, to - m.firstFrame, 4);
    const background = String(item.measured.background ?? best);
    item.evidence = await save(`${String(i + 1).padStart(2, '0')}-${item.rule}.png`, item.rule, await drawStrip(page, { frames, background, box: item.where.box, tone: 'fail' }));
  }
  if (images.length) report.evidence.images = images;
}

export async function launch(chromiumPath?: string, extra: string[] = []): Promise<Browser> {
  try {
    return await puppeteer.launch({ executablePath: chromiumPath ?? findChromium(), headless: true, args: [...chromiumLaunchArguments(), ...extra], protocolTimeout: 900_000 });
  } catch (error) {
    throw new CannotCheckError(`No browser to play the animation in. Install one with "npx playwright install chromium", or set CHROMIUM_BIN. (${message(error)})`);
  }
}

export function normaliseColor(color: string): string {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color.trim());
  const full = short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : color.trim();
  if (!/^#[0-9a-f]{6}$/i.test(full)) throw new TypeError(`Background must be a colour like #ffffff, not "${color}".`);
  return full.toLowerCase();
}
export const list = (items: string[]) => (items.length > 4 ? `${items.slice(0, 4).join('; ')}; and ${items.length - 4} more` : items.join('; '));
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0].replace(/\.$/, '');
