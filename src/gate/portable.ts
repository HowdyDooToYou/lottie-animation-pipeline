/** Everything in the file that runs code or depends on something outside it. */
export function portabilityProblems(animation: Record<string, unknown>, options: { embeddedImages?: boolean } = {}): string[] {
  const assets = Array.isArray(animation.assets) ? animation.assets.filter(isRecord) : [];
  // an image stored inside the file travels with it
  const embedded = new Set(options.embeddedImages ? assets.filter((asset) => (asset.e === 1 || !asset.u) && typeof asset.p === 'string' && /^data:image\/(?:png|jpe?g|webp|gif);/i.test(asset.p)).map((asset) => asset.id) : []);
  const violations: string[] = [];
  visit(animation, [], (value, path) => {
    if (typeof value.x === 'string' && value.x.trim()) {
      violations.push(`${formatPath(path)}.x (executable expression)`);
    }
    if (value.xt === true || value.xt === 1) {
      violations.push(`${formatPath(path)}.xt (expression composition)`);
    }
    if (typeof value.fPath === 'string' && value.fPath.trim()) {
      violations.push(`${formatPath(path)}.fPath (external font path)`);
    }
    if (
      typeof value.ty === 'number'
      && isRecord(value.ks)
      && typeof value.ip === 'number'
      && typeof value.op === 'number'
      && (value.ty === 6 || (value.ty === 2 && !embedded.has(value.refId)))
    ) {
      violations.push(
        `${formatPath(path)} (unsupported ${value.ty === 2 ? 'image' : 'audio'} layer)`,
      );
    }
  });

  if (Array.isArray(animation.assets)) {
    animation.assets.forEach((asset, index) => {
      if (!isRecord(asset) || embedded.has(asset.id)) return;
      if (
        (typeof asset.p === 'string' && asset.p.trim())
        || (typeof asset.u === 'string' && asset.u.trim())
      ) {
        violations.push(`assets[${index}] (external or embedded media asset)`);
      }
    });
  }

  return violations;
}

function visit(
  value: unknown,
  path: Array<string | number>,
  visitor: (value: Record<string, unknown>, path: Array<string | number>) => void,
): void {
  if (Array.isArray(value)) {
    value.forEach((child, index) => visit(child, [...path, index], visitor));
    return;
  }
  if (!isRecord(value)) return;
  visitor(value, path);
  for (const [key, child] of Object.entries(value)) {
    visit(child, [...path, key], visitor);
  }
}

function formatPath(path: Array<string | number>): string {
  if (path.length === 0) return 'animation';
  return path.reduce<string>((result, part) => (
    typeof part === 'number'
      ? `${result}[${part}]`
      : result ? `${result}.${part}` : part
  ), '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
