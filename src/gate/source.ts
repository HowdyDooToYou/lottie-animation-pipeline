import type { PatchOperation } from './types.ts';

export type Kind = 'svg' | 'html' | 'css';
export interface WebSource { kind: Kind; text: string; html?: string }

/** The animation is in a file whose text starts like this. */
export function kindOf(text: string): Kind {
  const start = text.replace(/^\uFEFF/, '').replace(/^(?:\s+|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!doctype\s+svg[^>[]*(?:\[[\s\S]*?\])?\s*>)+/i, '');
  if (/^<svg(?:[\s>/]|$)/i.test(start) || /^<[\w-]+:svg[\s>]/i.test(start)) return 'svg';
  return start.startsWith('<') ? 'html' : 'css';
}

/** A whole page keeps its own layout. A snippet is put in the middle of an empty one. */
export const isWholePage = (html: string) => /<(?:!doctype|html|body)\b/i.test(html);

export function toDocument(source: WebSource): { body: string; type: string } {
  if (source.kind === 'svg') return { body: source.text, type: 'image/svg+xml; charset=utf-8' };
  const markup = source.kind === 'css' ? source.html ?? '' : source.text;
  // the stylesheet must not be able to end its own element and add markup
  const styles = source.kind === 'css' ? `<style>${source.text.replace(/<\/(?=style)/gi, '<\\/')}</style>` : '';
  const page = isWholePage(markup);
  return { body: `<!doctype html><meta charset="utf-8">${page ? '' : '<style>body{margin:0}</style>'}${styles}${page ? markup.replace(/<!doctype[^>]*>/i, '') : `<body>${markup}`}`, type: 'text/html; charset=utf-8' };
}

/** Adds rules after the ones already there, so they win without touching what the author wrote. */
export function addStyles(source: WebSource, css: string): PatchOperation {
  const at = (offset: number, value: string): PatchOperation => ({ op: 'insert', offset, line: source.text.slice(0, offset).split('\n').length, value });
  if (source.kind === 'css') return at(source.text.length, `${source.text.endsWith('\n') || !source.text ? '' : '\n'}${css}\n`);
  // comments are blanked out first, so a style block inside one is not mistaken for a real one
  const visible = source.text.replace(/<!--[\s\S]*?-->/g, (match) => ' '.repeat(match.length));
  const end = visible.toLowerCase().lastIndexOf('</style');
  if (end >= 0) return at(end, `\n${css}\n`);
  if (source.kind === 'html') return at(source.text.length, `\n<style>\n${css}\n</style>\n`);
  const root = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(visible);
  if (!root || root[0].endsWith('/>')) throw new Error('There is nowhere to put a style.');
  return at(root.index + root[0].length, `\n<style>\n${css}\n</style>`);
}
