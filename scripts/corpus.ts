#!/usr/bin/env tsx
/**
 * How often is the gate wrong? With no arguments, runs its own exam (corpus/cases.ts).
 * With a folder, runs every .json, .svg and .html in it and counts what was blocked, for trying it on real files.
 */
import fs from 'node:fs';
import path from 'node:path';

import { CASES } from '../corpus/cases.ts';
import { checkMotion } from '../src/gate/check.ts';
import { readAnimation } from '../src/gate/commands.ts';

const folder = process.argv[2];
if (folder) {
  const files = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(?:json|svg|html?)$/i.test(file)).sort();
  const reasons = new Map<string, number>();
  let passed = 0;
  let unchecked = 0;
  for (const file of files) {
    try {
      const report = await checkMotion(await readAnimation(path.join(folder, file)), { suggest: false });
      const rules = [...new Set(report.findings.filter((item) => item.severity === 'error').map((item) => item.rule))];
      if (report.ok) passed += 1;
      for (const rule of rules) reasons.set(rule, (reasons.get(rule) ?? 0) + 1);
      console.log(`${report.ok ? 'pass   ' : 'blocked'} ${file}${rules.length ? `  ${rules.join(', ')}` : ''}`);
    } catch (error) {
      unchecked += 1;
      console.log(`not checked ${file}  ${error instanceof Error ? error.message.split('\n')[0] : error}`);
    }
  }
  console.log(`\n${files.length} files: ${passed} passed, ${files.length - passed - unchecked} blocked, ${unchecked} not checked`);
  for (const [rule, count] of [...reasons].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(4)}  ${rule}`);
} else {
  const only = process.env.ONLY && new RegExp(process.env.ONLY, 'i');
  const wrong: string[] = [];
  const tally = { bad: 0, caught: 0, good: 0, blocked: 0, fixable: 0, fixed: 0 };
  for (const item of CASES.filter((one) => !only || only.test(one.name))) {
    const report = await checkMotion(item.animation, item.options);
    const errors = report.findings.filter((finding) => finding.severity === 'error').map((finding) => finding.rule);
    if (item.expect === 'pass') {
      tally.good += 1;
      if (!report.ok) { tally.blocked += 1; wrong.push(`blocked a good file: ${item.name} (${errors.join(', ')})`); }
    } else {
      tally.bad += 1;
      const missed = item.expect.filter((rule) => !errors.includes(rule));
      if (!report.ok) tally.caught += 1;
      if (missed.length) wrong.push(`${report.ok ? 'let a bad file through' : 'gave the wrong reason'}: ${item.name} (missed ${missed.join(', ')}; said ${errors.join(', ') || 'nothing'})`);
      if (item.fixable) { tally.fixable += 1; if (report.suggestion && !report.suggestion.leaves.length) tally.fixed += 1; else wrong.push(`found no fix: ${item.name}`); }
    }
  }
  console.log(`Bad files stopped     ${tally.caught} of ${tally.bad}`);
  console.log(`Good files blocked    ${tally.blocked} of ${tally.good}`);
  console.log(`Fixes found and tested ${tally.fixed} of ${tally.fixable}`);
  for (const line of wrong) console.log(`  ✗ ${line}`);
  process.exitCode = wrong.length ? 1 : 0;
}
