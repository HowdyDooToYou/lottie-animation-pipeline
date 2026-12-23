import { plainName } from './judge.ts';
import type { Finding, Measurements, PatchOperation } from './types.ts';

type Json = Record<string, unknown>;
export interface Candidate { patch: PatchOperation[]; explains: string }

/** Applies a patch to a copy. Supports the operations the gate itself writes. */
export function applyPatch<T>(source: T, patch: PatchOperation[]): T {
  if (typeof source === 'string') {
    // one after another, so every offset is counted in the text the edits before it left behind
    return patch.reduce<string>((text, operation) => {
      if (operation.op !== 'insert' || operation.offset < 0 || operation.offset > text.length) throw new Error('This patch does not fit this text.');
      return text.slice(0, operation.offset) + operation.value + text.slice(operation.offset);
    }, source) as T;
  }
  const root = JSON.parse(JSON.stringify(source)) as T;
  const walk = (path: string): [Record<string, unknown> | unknown[], string] => {
    const keys = path.split('/').slice(1).map((key) => key.replace(/~1/g, '/').replace(/~0/g, '~'));
    if (!keys.length || keys.some((key) => ['__proto__', 'constructor', 'prototype'].includes(key))) throw new Error(`Unusable patch path: ${path}`);
    let node: unknown = root;
    for (const key of keys.slice(0, -1)) {
      node = (node as Record<string, unknown> | undefined)?.[key];
      if (!node || typeof node !== 'object') throw new Error(`Patch path not found: ${path}`);
    }
    return [node as Record<string, unknown>, keys[keys.length - 1]];
  };
  const take = (path: string): unknown => {
    const [node, key] = walk(path);
    if (!(key in node)) throw new Error(`Patch path not found: ${path}`);
    if (Array.isArray(node)) return node.splice(Number(key), 1)[0];
    const value = node[key]; delete node[key]; return value;
  };
  const put = (path: string, value: unknown) => {
    const [node, key] = walk(path);
    if (Array.isArray(node)) node.splice(key === '-' ? node.length : Number(key), 0, value); else node[key] = value;
  };
  for (const operation of patch) {
    if (operation.op === 'insert') throw new Error('Text can only be inserted into SVG and CSS.');
    if (operation.op === 'move') put(operation.path, take(operation.from));
    else if (operation.op === 'replace') {
      const [node, key] = walk(operation.path);
      if (!(key in node)) throw new Error(`Patch path not found: ${operation.path}`);
      (node as Record<string, unknown>)[key] = operation.value;
    } else put(operation.path, operation.value);
  }
  return root;
}

/**
 * Small, mechanical changes that often fix what was found. These are guesses: nothing here reaches
 * the caller until the gate has run again on the result.
 */
export function proposeFixes(animation: Json, measurements: Measurements, findings: Finding[]): Candidate[] {
  const layers = animation.layers as Json[];
  if (measurements.layers.length < layers.length) return []; // too big to reason about from a sample
  const out: Candidate[] = [];
  const failing = new Set(findings.filter((finding) => finding.severity === 'error').map((finding) => finding.rule));
  const centre = [Math.round(measurements.width / 2), Math.round(measurements.height / 2)];
  const name = (index: number) => `“${plainName(measurements.layers[index].name, index)}”`;
  const still = (index: number, key: string): unknown => {
    const property = (layers[index]?.ks as Json | undefined)?.[key] as Json | undefined;
    return property && property.a !== 1 ? property.k : undefined;
  };
  const shown = (index: number) => Math.max(...measurements.layers[index].shown);
  const recentre = (index: number) => {
    const position = still(index, 'p');
    const { box } = measurements.layers[index];
    if (!Array.isArray(position) || !box || layers[index].parent !== undefined) return;
    // shift by however far the drawn artwork is from the middle, whatever its anchor point says
    const value = position.map((n, axis) => (axis > 1 ? n : Math.round((n as number) + centre[axis] - (box[axis] + box[axis + 2] / 2))));
    if (position[0] === value[0] && position[1] === value[1]) return;
    out.push({ patch: [{ op: 'replace', path: `/layers/${index}/ks/p/k`, value }], explains: `Set the position of ${name(index)} to [${value.join(', ')}], which centres its artwork on the canvas.` });
  };

  if (failing.has('cut-off')) for (const finding of findings) if (finding.rule === 'cut-off' && finding.severity === 'error') finding.where.layers!.forEach((layer) => recentre(layer.index));

  if (failing.has('hidden-layers') || failing.has('blank')) {
    // layers fully outside the canvas, or switched off
    for (const layer of measurements.layers) {
      if (layer.skip || shown(layer.index) > 0) continue;
      if (still(layer.index, 'o') === 0) out.push({ patch: [{ op: 'replace', path: `/layers/${layer.index}/ks/o/k`, value: 100 }], explains: `Raise the opacity of ${name(layer.index)} from 0 to 100.` });
      else if (layer.outsideMin > 0.98) recentre(layer.index);
    }
    // a backdrop drawn in front of everything it should sit behind
    const last = layers.length - 1;
    const cover = measurements.layers.find((layer) => layer.backdrop && layer.index < last
      && measurements.layers.some((other) => other.index > layer.index && !other.skip && shown(other.index) === 0));
    const matted = (index: number) => Boolean(layers[index]?.tt || layers[index]?.td || layers[index + 1]?.tt || layers[index - 1]?.td);
    if (cover && !matted(cover.index)) out.push({ patch: [{ op: 'move', from: `/layers/${cover.index}`, path: `/layers/${last}` }], explains: `Move ${name(cover.index)} to the end of the layer list, so it sits behind the others instead of covering them.` });
  }
  return out;
}
