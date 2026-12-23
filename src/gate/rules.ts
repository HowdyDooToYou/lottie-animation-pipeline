import type { RuleId } from './types.ts';

/**
 * Every limit in one place, with the reason for it. Each limit is tested from both sides: files
 * that must be stopped and good files that must not be (see corpus/).
 */
export const LIMITS = {
  /** Lottie JSON is parsed on the main thread; past this it is felt on a phone. */
  maxBytes: 500_000,
  /** Every frame is checked, so a very long file would take minutes. */
  maxFrames: 1_800,
  maxSeconds: 120,
  minSeconds: 0.1,
  /** Looking at layers one at a time is the slow part. Bigger files get an even sample. */
  maxLayersInspected: 80,
  /** Movement smaller than this share of the longer side is a wobble nobody sees. */
  minShiftShare: 0.005,
  /** Something must be on screen for at least this share of the time. Leaves room for a slow entrance and an exit. */
  minVisibleShare: 0.5,
  /** Content below this share of the canvas is a speck (about 13 x 13 px on a 400 x 300 canvas). */
  minContentShare: 0.0015,
  /** At its busiest, the picture must visibly differ from an earlier frame over at least this share of the canvas. */
  minMotionShare: 0.0015,
  /** WCAG 2.3.1: no more than three flashes (six opposing changes) in any one second. */
  maxLuminanceSwingsPerSecond: 6,
  /** WCAG 2.3.1 sets 25% of the central field of view. Display size is unknown, so the canvas is the field. */
  flashAreaShare: 0.25,
  /** Smaller patches are reported as a warning from this size. */
  flashWarnShare: 0.1,
  /** When this share of the drawn layers (and more than one) can never be seen, the picture is not the one that was made. */
  maxHiddenLayerShare: 0.5,
  /** A layer parked this far outside the canvas for the whole animation is misplaced: 75% is what a position left at [0, 0] gives. */
  maxParkedOutside: 0.7,
  /** From here it is a warning, because artwork is sometimes meant to run off the edge. */
  parkedOutsideWarn: 0.5,
  /** WCAG 1.4.11: graphics people need to see. */
  minContrast: 3,
  /** The seam may change at most this many times more than an ordinary step, and this share of the canvas. */
  loopJumpRatio: 6,
  loopJumpShare: 0.03,
} as const;

export interface Rule { id: RuleId; catches: string; why: string; fix: string }

export const RULES: Record<RuleId, Rule> = {
  'file-invalid': { id: 'file-invalid', catches: 'JSON that is not a complete Lottie animation.', why: 'Players draw nothing, or draw it differently from each other.', fix: 'Correct the fields listed in the problem. Every layer needs numeric ty, ip, op and st plus a ks transform, and every shape group needs a tr item last.' },
  'file-unsafe': { id: 'file-unsafe', catches: 'Expressions, images, audio, remote files and remote fonts.', why: 'Expressions run as code in full players, and outside files break or leak when the animation is moved.', fix: 'Bake expressions into keyframes, redraw images as shapes, and convert text to shapes.' },
  'broken-keyframes': { id: 'broken-keyframes', catches: 'Keyframes with no easing between them.', why: 'Players compute an impossible value and keep whatever they drew before, so the animation looks different every time.', fix: 'Give every keyframe except the last both easing handles, for example "i": {"x": [0.833], "y": [0.833]}, "o": {"x": [0.167], "y": [0.167]}, or "h": 1 to hold.' },
  'file-too-big': { id: 'file-too-big', catches: 'Files over 500 kB.', why: 'The whole file is parsed before the first frame shows.', fix: 'Remove keyframes that do not change the picture, round numbers to two decimals, and reuse repeated artwork as a precomp.' },
  duration: { id: 'duration', catches: 'Animations over 1,800 frames or two minutes, or under a tenth of a second.', why: 'A very long one is better as video, and a very short one is over before anyone sees it.', fix: 'Set fr to the real frame rate (usually 30 or 60) and op to the number of frames, then trim or stretch the keyframes to match.' },
  blank: { id: 'blank', catches: 'Animations that show nothing, or show something less than half the time.', why: 'A viewer sees an empty box.', fix: 'Check that layer opacity rises above 0, that ip and op cover the whole timeline, that positions are inside the canvas, and that no layer higher in the list covers the rest.' },
  'too-small': { id: 'too-small', catches: 'Content no bigger than a speck.', why: 'It paints pixels, but nobody would notice it.', fix: 'Scale the artwork up. The main subject should usually fill at least a third of the canvas in one direction.' },
  frozen: { id: 'frozen', catches: 'Animations where nothing visibly moves.', why: 'It is a still picture with the cost of an animation.', fix: 'Animate position, scale, rotation, opacity or a trim path on the main subject, with keyframe values that really differ. If it should be still, ship an SVG.' },
  flashing: { id: 'flashing', catches: 'More than three flashes in one second over a quarter of the canvas.', why: 'It can trigger seizures. WCAG 2.3.1 prohibits it.', fix: 'Slow the change to under three a second, shrink the area that flashes, or fade between closer brightness levels.' },
  'hidden-layers': { id: 'hidden-layers', catches: 'Layers that never change a single visible pixel.', why: 'The file contains a picture the viewer never gets.', fix: 'For each layer listed: move it above whatever covers it (earlier in the list is in front), raise its opacity, bring it onto the canvas, or change its colour. Delete it if it is not needed.' },
  'cut-off': { id: 'cut-off', catches: 'Layers that sit mostly outside the canvas the whole time.', why: 'Usually a position left at [0, 0] when the artwork is drawn around its centre.', fix: 'Set the layer position to where its centre belongs, for example [width / 2, height / 2], or set the anchor point to match the artwork.' },
  'low-contrast': { id: 'low-contrast', catches: 'Animations where nothing reaches 3:1 contrast with what is behind it.', why: 'People with low vision, or a phone in sunlight, will not see it. WCAG 1.4.11.', fix: 'Darken or lighten the main subject until it reaches 3:1 against its background.' },
  'background-dependent': { id: 'background-dependent', catches: 'Animations that vanish on a light page or on a dark one.', why: 'It will disappear when the theme changes.', fix: 'Pass the real page colour with --background, or give the animation its own backdrop.' },
  'loop-jump': { id: 'loop-jump', catches: 'A visible jump from the last frame back to the first.', why: 'It reads as a glitch every time the animation repeats.', fix: 'Make the last keyframe of every animated property equal its first, or fade out before the end.' },
};
