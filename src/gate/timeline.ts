import { LIMITS } from './rules.ts';

/** One running CSS or SMIL animation, in milliseconds. */
export interface Clip {
  name: string; path: string;
  delay: number; duration: number;
  /** null: forever. */
  iterations: number | null;
  alternate: boolean;
  holdsStart: boolean; holdsEnd: boolean;
  /** It moves, turns or resizes something, rather than only fading or recolouring it. */
  moves: boolean;
  /** SMIL that waits for another animation: its exact times are not known in advance. */
  chained?: boolean;
}
export interface Edge { ms: number; kind: 'start' | 'end' | 'loop'; clips: Clip[] }
export interface Timeline {
  fps: number; frames: number; seconds: number; loops: boolean;
  /** Milliseconds at which something starts late, ends, or begins again. */
  edges: Edge[];
  /** Seconds in one cycle that is too long to play whole. */
  tooLong?: number;
  /** Said in the report when not every combination was played. */
  coverage?: string;
}

const MAX_EDGES = 24;
const HOLD = 200;
/** Long enough for the flashing rule, which counts over a second. */
const MIN_LOOP = 2_000;

/** Decides how much of the timeline to play: every entrance, then at least one full cycle of everything. */
export function planTimeline(clips: Clip[]): Timeline {
  const cap = LIMITS.maxPlayedSeconds * 1_000;
  const forever = clips.filter((clip) => clip.iterations === null && clip.duration > 0);
  const once = clips.filter((clip) => clip.iterations !== null);
  const period = (clip: Clip) => Math.max(1, Math.round(clip.duration * (clip.alternate ? 2 : 1)));
  const intro = Math.max(0, ...once.map((clip) => clip.delay + clip.duration * clip.iterations!), ...forever.map((clip) => Math.max(0, clip.delay)));
  const longest = Math.max(0, ...forever.map(period));
  const cycle = forever.length ? forever.map(period).reduce((a, b) => Math.min(cap * 2, lcm(a, b)), 1) : 0;
  const chained = clips.some((clip) => clip.chained);
  let total = forever.length || chained ? intro + (cycle ? Math.ceil(MIN_LOOP / cycle) * cycle : MIN_LOOP) : intro + HOLD;
  // an animation that triggers the next one repeats after roughly the whole chain
  if (chained) total = Math.max(total, 3 * intro, MIN_LOOP);
  const seconds = Number((Math.min(total, cap) / 1_000).toFixed(3));
  const fps = seconds <= 10 ? 60 : 30;
  const timeline: Timeline = { fps, frames: Math.max(2, Math.round(seconds * fps)), seconds, loops: forever.length > 0 || chained, edges: edgesOf(clips) };
  if (longest > cap || intro > cap) timeline.tooLong = Number((Math.max(longest, intro) / 1_000).toFixed(1));
  else if (total > cap) timeline.coverage = `Played the first ${seconds} seconds. Its loops have different lengths, so they line up in ways that were not all seen.`;
  return timeline;
}

function edgesOf(clips: Clip[]): Edge[] {
  const found = new Map<string, Edge>();
  const add = (ms: number, kind: Edge['kind'], clip: Clip) => {
    if (!(ms > 0) || !Number.isFinite(ms)) return;
    const key = `${kind} ${Math.round(ms)}`;
    const edge = found.get(key);
    if (edge) edge.clips.push(clip); else found.set(key, { ms, kind, clips: [clip] });
  };
  for (const clip of clips) {
    if (clip.chained || clip.duration <= 0) continue;
    if (!clip.holdsStart) add(clip.delay, 'start', clip);
    if (clip.iterations !== null) { if (!clip.holdsEnd) add(clip.delay + clip.duration * clip.iterations, 'end', clip); }
    // the first moment after the start at which it begins again
    else if (!clip.alternate) add(clip.delay > 0 ? clip.delay + clip.duration : clip.delay + clip.duration * (Math.floor(-clip.delay / clip.duration) + 1), 'loop', clip);
  }
  const rank = { end: 0, loop: 1, start: 2 };
  return [...found.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || a.ms - b.ms).slice(0, MAX_EDGES);
}

function lcm(a: number, b: number): number {
  let [x, y] = [a, b];
  while (y) [x, y] = [y, x % y];
  return (a / x) * b;
}
