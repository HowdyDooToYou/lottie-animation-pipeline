/**
 * Rules find what is broken. They cannot tell whether a picture looks right, so whoever made the
 * animation has to look at it. These questions come from faults that people-style reviewers rejected
 * and every rule missed (see bench/).
 */
export const LOOK_QUESTIONS = [
  'Is everything that was asked for there, and does it happen in the right order?',
  'Do parts that belong together stay together the whole time: hinges, handles, outlines and their details, a trail and the thing leaving it?',
  'Does anything pass through, in front of or behind something it should not?',
  'Is anything sliced off in a straight line, or drawn over something it should not cover?',
  'Are repeated parts even, in spacing, angle and size?',
  'Would the first picture and the last picture look finished if it stopped there?',
] as const;

export interface Look { ask?: string; film?: string; how: string; questions: readonly string[] }

export function lookAt(ask: string | undefined, film: string | undefined): Look {
  return {
    ...(ask ? { ask } : {}),
    ...(film ? { film } : {}),
    how: `Open the film and look at every picture${ask ? ', next to what was asked for' : ''}. Answer each question with the time you looked at. If any answer is bad, fix it and film it again. The rules passing does not mean it looks right.`,
    questions: LOOK_QUESTIONS,
  };
}
