import { findFlashing } from './flash.ts';
import { LIMITS, RULES } from './rules.ts';
import type { BackgroundMeasurements, CheckOptions, Finding, LayerMeasurements, Measurements, MotionReport, RuleId, Severity } from './types.ts';

const pct = (share: number) => `${(share * 100).toFixed(share < 0.01 ? 2 : 0)}%`;
const round = (value: number, digits = 2) => Number(value.toFixed(digits));
const ref = ({ index, name, path }: LayerMeasurements) => ({ index, name: plainName(name, index), path });
const names = (layers: LayerMeasurements[]) => {
  const shown = layers.slice(0, 3).map((layer) => `“${plainName(layer.name, layer.index)}”`).join(', ');
  return layers.length > 3 ? `${shown} and ${layers.length - 3} more` : shown;
};

/** Layer names come from the file and end up in front of an agent, so they are kept short and on one line. */
export function plainName(name: unknown, index: number, noun = 'Layer'): string {
  const text = typeof name === 'string' ? name.replace(/[\p{C}\s]+/gu, ' ').trim() : '';
  return !text ? `${noun} ${index + 1}` : text.length > 40 ? `${text.slice(0, 39)}…` : text;
}

/** Something is there, but so faint that nothing counts as visible. Measure again, counting faint differences. */
export function onlyFaint(m: Measurements): boolean {
  const speck = m.pixels * LIMITS.minContentShare;
  return m.backgrounds.every((background) => Math.max(0, ...background.visible) <= speck) && m.backgrounds.some((background) => background.faintPeak > speck);
}

export interface Judgement { findings: Finding[]; checked: RuleId[]; backgrounds: MotionReport['backgrounds']; still?: MotionReport['still'] }

/** Turns measurements into findings. Pure, so every rule can be tested without a browser. */
export function judge(m: Measurements, options: Pick<CheckOptions, 'loop' | 'backgrounds' | 'decorative'> = {}): Judgement {
  const findings: Finding[] = [];
  const add = (rule: RuleId, severity: Severity, problem: string, rest: Partial<Finding> = {}) => {
    findings.push({ rule, severity, problem, fix: RULES[rule].fix, measured: {}, limit: {}, where: {}, ...rest });
  };
  const at = (from: number, to: number): Finding['where'] => ({
    frames: [m.firstFrame + from, m.firstFrame + to],
    seconds: [round(from / m.fps), round(to / m.fps)],
  });
  const noun = m.noun ?? 'layer';
  const declared = Boolean(options.backgrounds?.length);
  const drawn = m.layers.filter((layer) => !layer.skip);
  const content = drawn.filter((layer) => !layer.backdrop);
  const speck = m.pixels * LIMITS.minContentShare;
  // a few stray antialiased pixels are not content
  const trace = Math.max(3, m.pixels * 0.00005);

  const views = m.backgrounds.map((background, i) => {
    const seen = background.visible.filter((count) => count > trace).length / m.frames;
    const peak = Math.max(0, ...background.visible);
    const motion = Math.max(0, ...background.moving);
    const subject = content.filter((layer) => layer.shown[i] > trace);
    // a full-screen gradient or colour field has no subject to measure against a background
    const contrast = subject.length ? Math.max(background.contrast, ...subject.map((layer) => layer.contrast[i])) : drawn.some((layer) => layer.shown[i] > trace) ? 21 : 0;
    return { background, i, seen, peak, motion, contrast, score: (peak > speck ? 2 : 0) + (contrast >= LIMITS.minContrast ? 2 : 0) + seen + Math.min(1, contrast / 21) };
  });
  // With no declared background, judge the animation where it looks best; otherwise where it looks worst.
  const ordered = [...views].sort((a, b) => b.score - a.score);
  const view = declared ? ordered[ordered.length - 1] : ordered[0];
  const { background } = view;
  const on = declared && m.backgrounds.length > 1 ? ` on ${background.color}` : '';

  // ---- is there anything to see?
  let nothing = false;
  // a frame filled edge to edge with one colour has nothing standing out, but if that colour changes there is something to see
  const fills = view.peak <= trace && view.motion > speck;
  if (fills) {
    // judged by the flashing rule
  } else if (view.peak <= trace) {
    nothing = true;
    add('blank', 'error', drawn.some((layer) => layer.backdrop) ? 'All a viewer ever sees is an empty backdrop.' : `Nothing is ever visible${on}.`, { measured: { visibleFrames: 0, frames: m.frames }, limit: { visibleShare: LIMITS.minVisibleShare }, where: at(0, m.frames - 1) });
  } else if (view.seen < LIMITS.minVisibleShare) {
    const gap = longestGap(background, trace);
    add('blank', 'error', `The canvas is empty for ${pct(1 - view.seen)} of the animation${on}.`, { measured: { visibleShare: round(view.seen) }, limit: { visibleShare: LIMITS.minVisibleShare }, where: at(...gap) });
  } else if (view.peak < speck) {
    const frame = background.visible.indexOf(view.peak);
    add('too-small', 'error', `The only thing visible is a speck: ${pct(view.peak / m.pixels)} of the canvas${on}.`, { measured: { contentShare: round(view.peak / m.pixels, 5) }, limit: { contentShare: LIMITS.minContentShare }, where: { ...at(frame, frame), box: background.box[frame] ?? undefined } });
  }

  // ---- does it move?
  if (!nothing && view.motion < m.pixels * LIMITS.minMotionShare) {
    const frame = Math.max(0, background.moving.indexOf(view.motion));
    add('frozen', 'error', view.motion <= trace ? 'Nothing moves.' : `The only movement is too small to notice: at most ${pct(view.motion / m.pixels)} of the canvas ever changes.`, { measured: { motionShare: round(view.motion / m.pixels, 5) }, limit: { motionShare: LIMITS.minMotionShare }, where: at(0, frame) });
  }

  // ---- is it safe? judged on every background, whichever is worst
  const worst = (repeat: boolean) => m.backgrounds
    .map((candidate) => findFlashing(candidate.luminance, candidate.red, m.fps, repeat))
    .reduce((a, b) => (b && (!a || b.share > a.share) ? b : a), null);
  const once = worst(false);
  const looped = options.loop === false || (once && once.share >= LIMITS.flashAreaShare) ? once : worst(true);
  const flash = looped;
  const onlyLooped = looped !== once && !(once && once.share >= LIMITS.flashAreaShare);
  if (flash && flash.share >= LIMITS.flashWarnShare) {
    const wide = flash.share >= LIMITS.flashAreaShare;
    add('flashing', wide && (!onlyLooped || options.loop) ? 'error' : 'warning', `${pct(flash.share)} of the canvas flashes ${flash.kind === 'red' ? 'red ' : ''}about ${round(flash.perSecond, 1)} times a second${onlyLooped && !options.loop ? ' if it loops' : ''}.`, { measured: { flashesPerSecond: round(flash.perSecond, 1), areaShare: round(flash.share) }, limit: { flashesPerSecond: LIMITS.maxLuminanceSwingsPerSecond / 2, areaShare: LIMITS.flashAreaShare }, where: at(...flash.frames) });
  }

  // ---- does the viewer get the picture that was made?
  const hidden = drawn.filter((layer) => m.backgrounds.every((_, i) => layer.shown[i] <= trace) && layer.faint <= trace);
  // fully outside is hidden, not cut off, and is reported above
  const parked = drawn.filter((layer) => layer.outsideMin >= LIMITS.parkedOutsideWarn && layer.outsideMin < 0.995 && fits(layer, m));
  // a full-size backdrop that matches the page, or sits behind the artwork, costs the viewer nothing
  const lost = hidden.filter((layer) => !(drawn.length > 1 && covers(layer, m) && layer.index === (m.firstIsBack ? Math.min : Math.max)(...drawn.map((other) => other.index))));
  if (lost.length || (hidden.length && nothing)) {
    const share = lost.length / drawn.length;
    // when nothing shows at all, the hidden layers are the reason; otherwise one spare layer is not worth blocking
    add('hidden-layers', nothing || lost.length === drawn.length || (lost.length > 1 && share >= LIMITS.maxHiddenLayerShare) ? 'error' : 'warning', `${(nothing ? hidden : lost).length} of ${drawn.length} ${noun}s ${m.layers.length < m.layerCount ? `looked at (the file has ${m.layerCount}) ` : ''}can never be seen: ${names(nothing ? hidden : lost)}.`, { measured: { hiddenLayers: (nothing ? hidden : lost).length, layers: drawn.length }, limit: { hiddenShare: LIMITS.maxHiddenLayerShare }, where: { layers: (nothing ? hidden : lost).map(ref) } });
  }
  for (const [severity, group] of [['error', parked.filter((layer) => layer.outsideMin >= LIMITS.maxParkedOutside)], ['warning', parked.filter((layer) => layer.outsideMin < LIMITS.maxParkedOutside)]] as const) {
    if (!group.length) continue;
    const least = Math.min(...group.map((layer) => layer.outsideMin));
    add('cut-off', severity, `${names(group)} ${group.length === 1 ? 'sits' : 'sit'} ${group.length === 1 ? '' : 'at least '}${pct(least)} outside the canvas for the whole animation.`, { measured: { outsideShare: round(least) }, limit: { outsideShare: severity === 'error' ? LIMITS.maxParkedOutside : LIMITS.parkedOutsideWarn }, where: { layers: group.map(ref), box: group[0].box ?? undefined } });
  }

  // ---- can people make it out?
  const cut = drawn.filter((layer) => layer.sliced && layer.sliced.share >= LIMITS.minSlicedShare && layer.sliced.moments / layer.sliced.of >= LIMITS.minSlicedTime
    && (layer.sliced.moments / layer.sliced.of) * (m.frames / m.fps) >= LIMITS.minSlicedSeconds);
  if (cut.length) {
    const worst = cut.reduce((a, b) => (b.sliced!.share > a.sliced!.share ? b : a)).sliced!;
    add('sliced', 'warning', `${names(cut)} ${cut.length === 1 ? 'is' : 'are'} sliced off in a straight line at the ${worst.side} edge of the picture.`, { measured: { timeShare: round(worst.moments / worst.of), edgeShare: round(worst.share) }, limit: { timeShare: LIMITS.minSlicedTime, edgeShare: LIMITS.minSlicedShare }, where: { ...at(worst.frame, worst.frame), layers: cut.map(ref) } });
  }
  if (options.decorative) {
    // nobody has to make it out
  } else if (!nothing && !fills && drawn.length > 0 && view.contrast < LIMITS.minContrast) {
    const best = [...(content.length ? content : drawn)].sort((a, b) => b.contrast[view.i] - a.contrast[view.i]).slice(0, 3);
    add('low-contrast', 'error', `Nothing stands out from what is behind it${on}: the strongest contrast is ${round(view.contrast, 1)}:1.`, { measured: { contrast: round(view.contrast, 1) }, limit: { contrast: LIMITS.minContrast }, where: { layers: best.map(ref) } });
  } else if (!declared && !nothing) {
    const lost = views.filter((other) => other !== view && other.contrast < LIMITS.minContrast);
    for (const other of lost) add('background-dependent', 'warning', `It is hard to see on ${other.background.color}: the strongest contrast there is ${round(other.contrast, 1)}:1.`, { depends: true, measured: { contrast: round(other.contrast, 1), background: other.background.color }, limit: { contrast: LIMITS.minContrast } });
  }

  // ---- does it loop cleanly?
  if (options.loop !== false && !nothing && background.seam > m.pixels * LIMITS.loopJumpShare && background.seam > background.step * LIMITS.loopJumpRatio) {
    add('loop-jump', options.loop ? 'error' : 'warning', `${pct(background.seam / m.pixels)} of the canvas jumps when the last frame returns to the first${options.loop ? '' : '. This only matters if it loops'}.`, { ...(options.loop ? {} : { depends: true as const }), measured: { seamShare: round(background.seam / m.pixels) }, limit: { seamShare: LIMITS.loopJumpShare }, where: at(m.frames - 1, m.frames - 1) });
  }

  findings.sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'));
  const checked: RuleId[] = ['blank', 'too-small', 'frozen', 'flashing', 'hidden-layers', 'cut-off', 'sliced', 'loop-jump'];
  if (!options.decorative) checked.push('low-contrast');
  if (!declared && !options.decorative) checked.push('background-dependent');
  return {
    findings,
    checked,
    backgrounds: views.map((v) => ({ color: v.background.color, visible: v.peak > speck && v.seen >= LIMITS.minVisibleShare, contrast: round(v.contrast, 1) })),
    still: nothing ? undefined : pickStill(background, m),
  };
}

function covers(layer: LayerMeasurements, m: Measurements): boolean {
  return Boolean(layer.box) && layer.box![2] >= m.width * 0.9 && layer.box![3] >= m.height * 0.9;
}

/** Artwork larger than the canvas bleeds off it on purpose. */
function fits(layer: LayerMeasurements, m: Measurements): boolean {
  return Boolean(layer.box) && layer.box![2] <= m.width * 1.05 && layer.box![3] <= m.height * 1.05;
}

function longestGap(background: BackgroundMeasurements, trace: number): [number, number] {
  let best: [number, number] = [0, 0];
  let start = -1;
  background.visible.forEach((count, i) => {
    if (count > trace) { start = -1; return; }
    if (start < 0) start = i;
    if (i - start >= best[1] - best[0]) best = [start, i];
  });
  return best;
}

/** The fullest frame, preferring later ones, because animations usually end on their point. */
function pickStill(background: BackgroundMeasurements, m: Measurements): { frame: number; seconds: number } {
  const peak = Math.max(...background.visible);
  let best = 0;
  let score = -1;
  background.visible.forEach((count, i) => {
    const calm = 1 - Math.min(1, background.moving[i] / Math.max(1, count));
    const value = count / peak + 0.25 * (i / m.frames) + 0.25 * calm;
    if (value > score) { score = value; best = i; }
  });
  return { frame: m.firstFrame + best, seconds: round(best / m.fps) };
}
