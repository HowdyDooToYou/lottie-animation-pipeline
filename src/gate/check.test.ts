import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { CASES } from '../../corpus/cases.ts';
import { createMotion } from '../motionproof/create-motion.ts';
import { handleMcpRequest } from '../motionproof/mcp.ts';
import { createCandidateProvider } from '../motionproof/provider.ts';
import { checkMotion } from './check.ts';
import { runCheck } from './commands.ts';
import { applyPatch } from './suggest.ts';
import type { MotionReport } from './types.ts';

const named = (name: string) => { const found = CASES.find((item) => item.name === name); assert.ok(found, name); return found; };
const errorsOf = (report: MotionReport) => report.findings.filter((finding) => finding.severity === 'error').map((finding) => finding.rule);

for (const item of CASES) {
  test(`${item.expect === 'pass' ? 'passes' : 'blocks'}: ${item.name}`, async () => {
    const report = await checkMotion(item.animation, item.options);
    if (item.expect === 'pass') { assert.deepEqual(errorsOf(report), []); assert.equal(report.ok, true); return; }
    assert.equal(report.ok, false);
    for (const rule of item.expect) assert.ok(errorsOf(report).includes(rule), `expected ${rule}, got ${errorsOf(report).join(', ')}`);
    if (item.fixable) {
      assert.ok(report.suggestion, 'expected a tested fix');
      // believe the file, not the report: apply the patch and start again
      const again = await checkMotion(applyPatch(item.animation, report.suggestion.patch), { ...item.options, suggest: false });
      assert.deepEqual(errorsOf(again), report.suggestion.leaves);
      assert.equal(again.ok, true);
    }
  });
}

test('an agent can follow the loop over MCP: see the problem, apply the fix, pass', async () => {
  const call = async (args: Record<string, unknown>) => {
    const response = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'check_motion', arguments: args } });
    return response?.result as { isError?: boolean; structuredContent: MotionReport; content: { type: string; data?: string; mimeType?: string }[] };
  };
  const { animation } = named('backdrop drawn in front');
  const first = await call({ animation });
  assert.equal(first.structuredContent.ok, false);
  assert.equal(first.isError, undefined, 'a blocked animation is an answer, not a broken tool');
  const pictures = first.content.filter((part) => part.type === 'image');
  assert.ok(pictures.length >= 2);
  assert.equal(Buffer.from(pictures[0].data!, 'base64').subarray(1, 4).toString(), 'PNG');
  assert.equal('evidence' in first.structuredContent, false, 'pictures are not repeated as text');

  const second = await call({ animation: applyPatch(animation, first.structuredContent.suggestion!.patch), since: errorsOf(first.structuredContent), images: false });
  assert.equal(second.structuredContent.ok, true);
  assert.deepEqual(second.structuredContent.progress, { fixed: ['blank', 'hidden-layers'], remaining: [], introduced: [] });
});

test('strict mode does not punish choices the file cannot explain', async () => {
  const once = await checkMotion(named('starts empty, then pops in').animation, { strict: true });
  assert.equal(once.ok, true);
  assert.ok(once.findings.some((finding) => finding.rule === 'loop-jump' && finding.severity === 'warning'));
  const settled = await checkMotion(named('starts empty, then pops in').animation, { strict: true, loop: false });
  assert.ok(!settled.findings.some((finding) => finding.rule === 'loop-jump'));
  assert.equal((await checkMotion(named('one guide layer nobody sees').animation, { strict: true })).ok, false);
});

test('certify uses the same gate: none of the five old fakes gets a bundle', async (t) => {
  const outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'motionproof-fakes-'));
  t.after(async () => fs.rm(outputDirectory, { recursive: true, force: true }));
  for (const item of CASES.filter((candidate) => candidate.name.startsWith('v2 fake'))) {
    const result = await createMotion({ prompt: 'A birthday cake with candles', id: 'fake', maxAttempts: 1 }, { provider: createCandidateProvider(item.animation as Record<string, unknown>), outputDirectory });
    assert.equal(result.ok, false, item.name);
  }
  assert.deepEqual(await fs.readdir(outputDirectory), []);
});

test('evidence and a fixed copy are written only where asked', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'motionproof-check-'));
  t.after(async () => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'covered.json');
  const original = JSON.stringify(named('backdrop drawn in front').animation);
  await fs.writeFile(file, original);
  const out = { text: '' };
  const io = { stdout: { write: (text: string) => { out.text += text; } }, stderr: { write: () => undefined } };
  assert.equal(await runCheck([file, '--json', '--evidence', path.join(folder, 'evidence'), '--write-fix', path.join(folder, 'fixed.json')], io), 1);
  const { files } = JSON.parse(out.text) as { files: MotionReport[] };
  await fs.access(files[0].evidence!.overview!);
  await fs.access(files[0].findings[0].evidence!);
  assert.equal(await fs.readFile(file, 'utf8'), original);
  await fs.writeFile(path.join(folder, 'first.json'), out.text);
  out.text = '';
  assert.equal(await runCheck([path.join(folder, 'fixed.json'), '--json', '--since', path.join(folder, 'first.json')], io), 0);
});

test('the command in the README really runs', () => {
  const text = execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', '--silent', 'motionproof', '--', 'rules', 'frozen'], { encoding: 'utf8' });
  assert.match(text, /^frozen/);
});
