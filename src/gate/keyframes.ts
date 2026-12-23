import type { PatchOperation } from './types.ts';

export interface BrokenKeyframe { path: string; layer: number | null }

/**
 * A keyframe that leads into another one must say how to get there: easing handles (i and o), or
 * a hold (h: 1). Without them players compute NaN and draw whatever they drew last, so the picture
 * depends on which frame was shown before. Generated files leave them out often.
 */
export function brokenKeyframes(animation: unknown): BrokenKeyframe[] {
  const out: BrokenKeyframe[] = [];
  const visit = (node: unknown, path: string) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((child, i) => visit(child, `${path}/${i}`)); return; }
    const record = node as Record<string, unknown>;
    const keys = record.k;
    if (Array.isArray(keys) && keys.length > 1 && keys.every((key) => key && typeof key === 'object' && typeof (key as { t?: unknown }).t === 'number')) {
      keys.slice(0, -1).forEach((key, i) => {
        const { i: into, o: outOf, h, s, e } = key as Record<string, unknown>;
        if (h === 1 || (usable(into) && usable(outOf))) return;
        if (s && !Array.isArray(s) && typeof s === 'object') return; // text content switches, it does not ease
        const next = (keys[i + 1] as Record<string, unknown>).s ?? e;
        if (s !== undefined && JSON.stringify(s) === JSON.stringify(next)) return; // nothing changes, so nothing to ease
        const layer = /^\/layers\/(\d+)\//.exec(`${path}/`);
        out.push({ path: `${path}/k/${i}`, layer: layer ? Number(layer[1]) : null });
      });
    }
    for (const [name, child] of Object.entries(record)) visit(child, `${path}/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`);
  };
  visit(animation, '');
  return out;
}

function usable(handle: unknown): boolean {
  if (!handle || typeof handle !== 'object') return false;
  const { x, y } = handle as { x?: unknown; y?: unknown };
  const numeric = (value: unknown) => (Array.isArray(value) ? value.length > 0 && value.every(Number.isFinite) : Number.isFinite(value));
  return numeric(x) && numeric(y);
}

/** Straight-line timing, the way After Effects writes it. */
export function linearEasing(broken: BrokenKeyframe[]): PatchOperation[] {
  return broken.flatMap(({ path }) => [
    { op: 'add' as const, path: `${path}/i`, value: { x: [0.833], y: [0.833] } },
    { op: 'add' as const, path: `${path}/o`, value: { x: [0.167], y: [0.167] } },
  ]);
}
