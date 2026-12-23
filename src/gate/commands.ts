import fs from 'node:fs/promises';
import path from 'node:path';

import { CannotCheckError, checkMotion } from './check.ts';
import { formatReport } from './format.ts';
import { LIMITS, RULES } from './rules.ts';
import { applyPatch } from './suggest.ts';
import type { CheckOptions, MotionReport } from './types.ts';

interface Io { stdout: { write(text: string): unknown }; stderr: { write(text: string): unknown } }

/** 0 passed, 1 blocked, 2 wrong usage, 3 could not be checked. Only 0 means ship it. */
export const EXIT = { passed: 0, blocked: 1, usage: 2, notChecked: 3 } as const;

export const CHECK_HELP = `motionproof check <file...> [options]

  Plays each file in a real browser and says what a viewer would see go wrong.
  Files: Lottie (.json), animated SVG (.svg), or HTML with CSS animations (.html).
  For a .css file, give the markup as well: --html '<div class="loader"></div>'

  --background <#rrggbb>   The page colour it will sit on. Repeat for more than one.
  --loop                   Lottie: it will loop, so a jump at the seam is a failure.
  --html <markup or file>  CSS: the markup the styles are for.
  --size <width>x<height>  CSS and HTML: the exact box it plays in. Without it, what is drawn is framed.
  --strict                 Treat warnings as failures. Use this for files you just made.
  --evidence <folder>      Save pictures of every problem.
  --film <file.png>        Save twenty moments on one sheet, to look at.
  --ask <text>             What was asked for. Printed next to the film.
  --decorative             A loading placeholder or pure decoration, which may be faint.
  --since <report.json>    Say what changed since an earlier --json result.
  --write-fix <file>       Save a copy with the tested fix applied. The original is not touched.
  --no-suggest             Skip looking for a fix (faster).
  --chromium <path>        Browser to use.
  --json                   Print JSON only.

  motionproof look <file> --ask "what was asked for" [options]
  Checks with --strict, makes the film, and lists what to look for in it. Use this before
  saying an animation is ready. Saves <name>.film.png here unless --film says otherwise.

  Exit codes: 0 passed, 1 blocked, 2 wrong usage, 3 could not be checked.
  motionproof rules [rule] [--json] explains every rule and its limit.
`;

class UsageError extends Error {}

export async function runLook(args: string[], io: Io): Promise<number> {
  const file = args.find((arg, i) => !arg.startsWith('--') && !(args[i - 1]?.startsWith('--') && !FLAGS.has(args[i - 1].slice(2))));
  const film = args.includes('--film') || !file ? [] : ['--film', `${path.basename(file, path.extname(file))}.film.png`];
  return await runCheck([...args, ...film, ...(args.includes('--strict') ? [] : ['--strict'])], io);
}

const FLAGS = new Set(['loop', 'strict', 'json', 'no-suggest', 'help', 'decorative']);

export async function runCheck(args: string[], io: Io): Promise<number> {
  const files: string[] = [];
  const backgrounds: string[] = [];
  const values: Record<string, string> = {};
  const flags = new Set<string>();
  try {
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if (!arg.startsWith('--')) { files.push(arg); continue; }
      const name = arg.slice(2);
      if (FLAGS.has(name)) { flags.add(name); continue; }
      if (!['background', 'evidence', 'since', 'write-fix', 'chromium', 'html', 'size', 'film', 'ask'].includes(name)) throw new UsageError(`Unknown option ${arg}`);
      const value = args[i += 1];
      if (!value || value.startsWith('--')) throw new UsageError(`${arg} needs a value`);
      if (name === 'background') backgrounds.push(value); else values[name] = value;
    }
    if (flags.has('help')) { io.stdout.write(CHECK_HELP); return EXIT.passed; }
    if (!files.length) throw new UsageError('Name at least one file to check.');
    if (files.length > 1 && (values.since || values['write-fix'] || values.film)) throw new UsageError('--since, --write-fix and --film work on one file at a time.');
    for (const color of backgrounds) if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) throw new UsageError(`--background needs a colour like #ffffff, not "${color}"`);
    if (values.size && !/^\d{2,4}x\d{2,4}$/i.test(values.size)) throw new UsageError(`--size needs width and height in pixels, like 400x300, not "${values.size}"`);
    if (values['write-fix'] && path.resolve(values['write-fix']) === path.resolve(files[0])) throw new UsageError('--write-fix must name a new file, so the original is kept.');
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    io.stderr.write(`${error.message}\n\n${CHECK_HELP}`);
    return EXIT.usage;
  }

  const json = flags.has('json');
  const [width, height] = (values.size ?? '').toLowerCase().split('x').map(Number);
  const results: ({ file: string } & (MotionReport | { ok: false; error: string }))[] = [];
  let code: number = EXIT.passed;
  for (const file of files) {
    try {
      const animation = await readAnimation(file);
      const options: CheckOptions = {
        backgrounds, loop: flags.has('loop'), strict: flags.has('strict'), suggest: !flags.has('no-suggest'), decorative: flags.has('decorative'), film: values.film, ask: values.ask, html: await readMarkup(values.html), size: values.size ? { width, height } : undefined, chromiumPath: values.chromium,
        evidenceDirectory: values.evidence && (files.length > 1 ? path.join(values.evidence, path.basename(file, path.extname(file))) : values.evidence),
        since: values.since ? await readSince(values.since, file) : undefined,
      };
      const report = await checkMotion(animation, options);
      results.push({ file, ...report });
      if (!report.ok) code = Math.max(code, EXIT.blocked);
      if (!json) io.stdout.write(`${formatReport(file, report)}\n`);
      if (values['write-fix']) {
        if (report.suggestion) {
          const fixed = applyPatch(animation, report.suggestion.patch);
          await fs.writeFile(values['write-fix'], typeof fixed === 'string' ? fixed : `${JSON.stringify(fixed)}\n`);
          io.stderr.write(`Saved a fixed copy to ${values['write-fix']}. Check it before you use it.\n`);
        } else io.stderr.write('There is no tested fix to save.\n');
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      results.push({ file, ok: false, error: text });
      code = EXIT.notChecked;
      if (!json) io.stderr.write(`NOT CHECKED  ${file}\n  ${text}\n`);
    }
  }
  if (json) io.stdout.write(`${JSON.stringify({ ok: code === EXIT.passed, files: results }, null, 2)}\n`);
  return code;
}

export function runRules(args: string[], io: Io): number {
  const wanted = args.find((arg) => !arg.startsWith('--'));
  const rules = Object.values(RULES).filter((rule) => !wanted || rule.id === wanted);
  if (!rules.length) { io.stderr.write(`No rule called "${wanted}". Rules: ${Object.keys(RULES).join(', ')}\n`); return EXIT.usage; }
  if (args.includes('--json')) io.stdout.write(`${JSON.stringify({ rules, limits: LIMITS }, null, 2)}\n`);
  else for (const rule of rules) io.stdout.write(`${rule.id}\n  Stops  ${rule.catches}\n  Why    ${rule.why}\n  Fix    ${rule.fix}\n\n`);
  return EXIT.passed;
}

export async function readAnimation(file: string): Promise<unknown> {
  if (/\.lottie$/i.test(file)) throw new CannotCheckError('.lottie archives are not supported yet. Unzip it and check the .json inside its animations folder.');
  let text: string;
  try { text = await fs.readFile(file, 'utf8'); } catch { throw new CannotCheckError(`There is no readable file at ${file}.`); }
  if (/\.(?:svg|html?|css)$/i.test(file)) return text.replace(/^\uFEFF/, '');
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch (error) { throw new CannotCheckError(`${file} is not valid JSON: ${error instanceof Error ? error.message : error}`); }
}

/** --html takes the markup itself, or a file that holds it. */
async function readMarkup(value: string | undefined): Promise<string | undefined> {
  if (value === undefined || value.includes('<')) return value;
  try { return await fs.readFile(value, 'utf8'); } catch { throw new CannotCheckError(`There is no readable file at ${value}.`); }
}

async function readSince(file: string, target: string): Promise<CheckOptions['since']> {
  const earlier = await readAnimation(file) as { files?: (Partial<MotionReport> & { file?: string })[]; findings?: MotionReport['findings'] };
  const report = Array.isArray(earlier.files) ? earlier.files.find((item) => item.file === target) ?? earlier.files[0] : earlier;
  if (!Array.isArray(report?.findings)) throw new CannotCheckError(`${file} is not a MotionProof report.`);
  return { findings: report.findings };
}
