#!/usr/bin/env tsx
/**
 * Scores a blind test: what the reviewers rejected, with and without MotionProof, and how today's
 * rules compare with them. Run: npx tsx bench/score.ts bench/2026-12-look
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { checkMotion } from '../src/gate/check.ts';

const folderName = process.argv[2];
if (!folderName) throw new Error('Name a test folder, for example bench/2026-12-look');
const here = pathToFileURL(`${path.resolve(folderName)}/`);
const read = (name: string) => JSON.parse(fs.readFileSync(new URL(name, here), 'utf8'));
interface Task { id: string; batch: number; format: 'svg' | 'html' | 'lottie'; bg: string; ask: string; loops?: boolean }
interface Answer { code: string; ship: boolean; match: number; defects: { what: string; level: string }[] }
const tasks: Task[] = read('tasks.json');
const key: Record<string, string> = read('judges/key.json');
const answers = new Map<string, Answer[]>();
for (const round of [1, 2]) for (const list of [1, 2, 3, 4]) for (const answer of read(`judges/answers-${round}${list}.json`) as Answer[]) answers.set(key[answer.code], [...(answers.get(key[answer.code]) ?? []), answer]);
const decider = new Map((read('judges/answers-3.json') as Answer[]).map((answer) => [key[answer.code], answer.ship]));
const ships = (id: string) => { const [a, b] = answers.get(id)!; return a.ship === b.ship ? a.ship : decider.get(id)!; };

const both = { A: 0, B: 0 };
let onlyWithout = 0;
let onlyWith = 0;
for (const { id } of tasks) {
  const without = ships(`A${id}`);
  const withIt = ships(`B${id}`);
  if (!without) both.A += 1;
  if (!withIt) both.B += 1;
  if (!without && withIt) onlyWithout += 1;
  if (without && !withIt) onlyWith += 1;
}
const choose = (n: number, k: number): number => (k === 0 ? 1 : (choose(n, k - 1) * (n - k + 1)) / k);
const n = onlyWithout + onlyWith;
const p = Math.min(1, (2 * Array.from({ length: Math.min(onlyWithout, onlyWith) + 1 }, (_, k) => choose(n, k)).reduce((a, b) => a + b, 0)) / 2 ** n);
console.log(`Rejected without MotionProof  ${both.A} of ${tasks.length}`);
console.log(`Rejected with MotionProof     ${both.B} of ${tasks.length}`);
console.log(`Chance alone would do this    p = ${p.toFixed(2)} (exact McNemar)\n`);

console.log('Today\'s rules, in strict mode, against the reviewers:');
const tally = { 'both reject': [] as string[], 'only the rules reject': [] as string[], 'only the reviewers reject': [] as string[] };
for (const [group, folder] of [['A', 'without'], ['B', 'with']] as const) for (const task of tasks) {
  const text = fs.readFileSync(new URL(`files/${folder}/${task.id}.${{ svg: 'svg', html: 'html', lottie: 'json' }[task.format]}`, here), 'utf8');
  const report = await checkMotion(task.format === 'lottie' ? JSON.parse(text) : text, { strict: true, suggest: false, backgrounds: [task.bg], loop: task.format === 'lottie' ? task.loops ?? /loops|repeats/i.test(task.ask) : undefined, decorative: /skeleton/i.test(task.ask) });
  const rules = [...new Set(report.findings.filter((item) => item.severity === 'error').map((item) => item.rule))].join(', ');
  const label = `${folder}/${task.id}${rules ? ` (${rules})` : ''}`;
  if (!report.ok && !ships(`${group}${task.id}`)) tally['both reject'].push(label);
  else if (!report.ok) tally['only the rules reject'].push(label);
  else if (!ships(`${group}${task.id}`)) tally['only the reviewers reject'].push(label);
}
for (const [name, list] of Object.entries(tally)) console.log(`  ${name.padEnd(26)} ${list.length}  ${list.join(', ')}`);
