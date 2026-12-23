export interface StructureProblem { path: string; problem: string }

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * What a player needs in order to draw the file at all. It says nothing about style, and it does not
 * list the shapes it knows: whether an unusual feature draws is settled by playing it.
 */
export function structureProblems(animation: Record<string, unknown>): StructureProblem[] {
  const out: StructureProblem[] = [];
  const need = (ok: boolean, path: string, problem: string) => { if (!ok) out.push({ path, problem }); return ok; };

  for (const key of ['w', 'h', 'fr'] as const) need(isNumber(animation[key]) && (animation[key] as number) > 0, `/${key}`, 'must be a number above 0');
  const timed = [need(isNumber(animation.ip), '/ip', 'must be a number'), need(isNumber(animation.op), '/op', 'must be a number')];
  if (timed.every(Boolean)) need((animation.op as number) > (animation.ip as number), '/op', 'must be after ip');
  if (!need(Array.isArray(animation.layers) && animation.layers.length > 0, '/layers', 'must list at least one layer')) return out;

  const assets = Array.isArray(animation.assets) ? animation.assets : [];
  const ids = new Set(assets.filter(isObject).map((asset) => asset.id));
  const layers = (list: unknown[], base: string) => list.forEach((layer, i) => {
    const path = `${base}/${i}`;
    if (!isObject(layer)) { out.push({ path, problem: 'must be an object' }); return; }
    need(isNumber(layer.ty), `${path}/ty`, 'must be a number');
    for (const key of ['ip', 'op', 'st'] as const) need(isNumber(layer[key]), `${path}/${key}`, 'must be a number');
    if (layer.ty !== 6) need(isObject(layer.ks), `${path}/ks`, 'must be a transform object');
    if (layer.ty === 0 || layer.ty === 2) need(ids.has(layer.refId), `${path}/refId`, 'must match the id of an entry in assets');
    if (layer.ty === 4) need(Array.isArray(layer.shapes), `${path}/shapes`, 'must be a list');
    if (Array.isArray(layer.shapes)) shapes(layer.shapes, `${path}/shapes`);
    if (isObject(layer.ks)) properties(layer.ks, `${path}/ks`);
  });
  const shapes = (list: unknown[], base: string) => list.forEach((shape, i) => {
    const path = `${base}/${i}`;
    if (!isObject(shape)) { out.push({ path, problem: 'must be an object' }); return; }
    need(typeof shape.ty === 'string', `${path}/ty`, 'must name the kind of shape');
    if (shape.ty === 'gr') {
      if (!need(Array.isArray(shape.it), `${path}/it`, 'must be a list')) return;
      const items = shape.it as unknown[];
      need(items.some((item) => isObject(item) && item.ty === 'tr'), `${path}/it`, 'must end with a transform item (ty: "tr"), or players skip the whole layer');
      shapes(items, `${path}/it`);
    } else properties(shape, path);
  });
  const properties = (holder: Record<string, unknown>, base: string) => {
    for (const [key, value] of Object.entries(holder)) {
      if (!isObject(value) || value.a !== 1 || !('k' in value)) continue;
      const keys = value.k;
      need(Array.isArray(keys) && keys.length > 0 && keys.every((item) => isObject(item) && isNumber(item.t)), `${base}/${key}/k`, 'is marked as animated, so it must be a list of keyframes that each have a time (t)');
    }
  };

  layers(animation.layers as unknown[], '/layers');
  assets.forEach((asset, i) => { if (isObject(asset) && Array.isArray(asset.layers)) layers(asset.layers, `/assets/${i}/layers`); });
  return out;
}
