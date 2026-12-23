import type { MotionReport } from './types.ts';

/** The report for people, and for agents reading a terminal. */
export function formatReport(file: string, report: MotionReport): string {
  const lines = [`${report.ok ? 'PASS' : 'BLOCKED'}  ${file}`, `  ${report.summary}`];
  for (const item of report.findings) {
    const where = [
      item.where.seconds && item.where.frames && `${item.where.seconds[0]}–${item.where.seconds[1]} s (frames ${item.where.frames[0]}–${item.where.frames[1]})`,
      item.where.layers?.length && item.where.layers.slice(0, 4).map((layer) => `${layer.name} at ${layer.path}`).join(', '),
      item.where.paths?.length && !item.where.layers?.length && item.where.paths.slice(0, 4).join(', '),
    ].filter(Boolean).join(' · ');
    lines.push('', `  ${item.severity === 'error' ? '✗' : '!'} ${item.rule}  ${item.problem}`);
    if (where) lines.push(`      Where  ${where}`);
    lines.push(`      Fix    ${item.fix}`);
    if (item.evidence) lines.push(`      See    ${item.evidence}`);
  }
  if (report.suggestion) {
    lines.push('', '  A fix that was tested:');
    for (const line of report.suggestion.explains) lines.push(`      ${line}`);
    lines.push(`      Clears ${report.suggestion.clears.join(', ')}.${report.suggestion.leaves.length ? ` Still to fix: ${report.suggestion.leaves.join(', ')}.` : ' The result passes.'}`);
  }
  if (report.progress) {
    const { fixed, remaining, introduced } = report.progress;
    lines.push('', `  Since last time: ${fixed.length} fixed, ${remaining.length} left, ${introduced.length} new${introduced.length ? ` (${introduced.join(', ')})` : ''}.`);
  }
  if (report.look) {
    lines.push('', `  Now look at it${report.look.film ? `: ${report.look.film}` : ''}`);
    if (report.look.ask) lines.push(`      Asked for  ${report.look.ask}`);
    lines.push(`      ${report.look.how}`);
    report.look.questions.forEach((question, i) => lines.push(`      ${i + 1}. ${question}`));
  } else if (report.ok) lines.push('', `  Rules cannot tell whether it looks right. Film it: motionproof look ${file} --ask "what was asked for"`);
  return `${lines.join('\n')}\n`;
}
