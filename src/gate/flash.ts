import { LIMITS } from './rules.ts';

export interface FlashResult { share: number; perSecond: number; frames: [number, number]; kind: 'brightness' | 'red' }

/**
 * WCAG 2.3.1 on a grid of points. A swing is a change of at least 10% in relative luminance where
 * the darker side is below 0.8 (or a strong change in saturated red). Two opposing swings make a
 * flash. Returns the worst one-second window, by the share of points that go over the limit together.
 * With `repeat`, the timeline runs on past its end, the way a loop plays.
 */
export function findFlashing(luminance: number[][], red: number[][], fps: number, repeat = true): FlashResult | null {
  const bright = scan(luminance, fps, 100, 800, 'brightness', repeat);
  const strong = scan(red, fps, 250, Infinity, 'red', repeat);
  if (!bright || !strong) return bright ?? strong;
  return strong.share > bright.share ? strong : bright;
}

function scan(series: number[][], fps: number, delta: number, darkerBelow: number, kind: FlashResult['kind'], repeat: boolean): FlashResult | null {
  const frames = series.length;
  const points = series[0]?.length ?? 0;
  if (frames < 2 || !points) return null;
  const window = Math.max(1, Math.round(fps));
  const total = repeat ? frames + window * 2 : frames;
  const over = new Float32Array(total);
  const most = new Float32Array(total);
  const swings = new Int32Array(total);

  for (let point = 0; point < points; point += 1) {
    let count = 0;
    let low = series[0][point];
    let high = low;
    let direction = 0;
    for (let t = 1; t < total; t += 1) {
      const value = series[t % frames][point];
      if (direction <= 0 && value - low >= delta && low < darkerBelow) {
        swings[count++] = t; direction = 1; high = value; low = value;
      } else if (direction >= 0 && high - value >= delta && value < darkerBelow) {
        swings[count++] = t; direction = -1; low = value; high = value;
      }
      if (value < low) low = value;
      if (value > high) high = value;
    }
    if (count <= LIMITS.maxLuminanceSwingsPerSecond) continue;
    // mark every window start in which this point goes over the limit
    let tail = 0;
    let marked = -1;
    for (let head = 0; head < count; head += 1) {
      while (swings[head] - swings[tail] >= window) tail += 1;
      const inside = head - tail + 1;
      if (inside > LIMITS.maxLuminanceSwingsPerSecond) {
        const start = swings[head];
        if (start !== marked) { over[start] += 1; marked = start; }
        if (inside > most[start]) most[start] = inside;
      }
    }
  }

  // points rarely swing on exactly the same frame, so gather them over a few neighbouring frames
  const reach = Math.max(1, Math.round(fps / 10));
  let best: FlashResult | null = null;
  for (let t = 0; t < total; t += 1) {
    let sum = 0;
    let peak = 0;
    for (let k = Math.max(0, t - reach + 1); k <= t; k += 1) { sum = Math.max(sum, over[k]); peak = Math.max(peak, most[k]); }
    const share = Math.min(1, sum / points);
    if (sum > 0 && (!best || share > best.share + 1e-6 || (share > best.share - 1e-6 && peak / 2 > best.perSecond))) {
      const end = t % frames;
      best = { share, perSecond: peak / 2, frames: [Math.max(0, end - window), end], kind };
    }
  }
  return best;
}
