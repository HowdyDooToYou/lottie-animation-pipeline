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
  /** A cut has to be this long a share of the picture's side, and be there this share of the time. Something sliding in is cut only briefly. */
  minSlicedShare: 0.02,
  minSlicedTime: 0.25,
  minSlicedSeconds: 0.8,
  /** SVG and CSS: a jump is judged against the artwork, not the canvas, because the canvas is often mostly empty page. */
  snapShare: 0.25,
  /** SVG and CSS: how long a timeline is played. Loops of different lengths can take hours to line up again. */
  maxPlayedSeconds: 30,
  /** SVG: turning this far round the corner of the picture is never on purpose. */
  minPivotTurn: 20,
} as const;

export interface Rule { id: RuleId; catches: string; why: string; /** For Lottie, and for every format when web is missing. */ fix: string; /** For SVG and CSS. */ web?: string }

export const RULES: Record<RuleId, Rule> = {
  'file-invalid': { id: 'file-invalid', catches: 'JSON that is not a complete Lottie animation.', why: 'Players draw nothing, or draw it differently from each other.', fix: 'Correct the fields listed in the problem. Every layer needs numeric ty, ip, op and st plus a ks transform, and every shape group needs a tr item last.', web: 'Correct the error shown. An SVG file needs xmlns="http://www.w3.org/2000/svg" on its root, closed tags, and & written as &amp;.' },
  'file-unsafe': { id: 'file-unsafe', catches: 'Expressions, images, audio, remote files and remote fonts.', why: 'Expressions run as code in full players, and outside files break or leak when the animation is moved.', fix: 'Bake expressions into keyframes, redraw images as shapes, and convert text to shapes.', web: 'Remove scripts and on… handlers and animate with CSS or SMIL instead. Put images and fonts inside the file as data: URIs, or draw them as shapes.' },
  'broken-keyframes': { id: 'broken-keyframes', catches: 'Keyframes with no easing between them.', why: 'Players compute an impossible value and keep whatever they drew before, so the animation looks different every time.', fix: 'Give every keyframe except the last both easing handles, for example "i": {"x": [0.833], "y": [0.833]}, "o": {"x": [0.167], "y": [0.167]}, or "h": 1 to hold.', web: 'Make animation-name match an @keyframes name exactly (capitals count) and give it a duration, for example animation: spin 1s linear infinite. SMIL elements need dur and a target that exists.' },
  'file-too-big': { id: 'file-too-big', catches: 'Files over 500 kB.', why: 'The whole file is parsed before the first frame shows.', fix: 'Remove keyframes that do not change the picture, round numbers to two decimals, and reuse repeated artwork as a precomp.', web: 'Round path coordinates to two decimals, remove editor metadata, and reuse repeated shapes with <use>.' },
  duration: { id: 'duration', catches: 'Animations over 1,800 frames or two minutes, or under a tenth of a second.', why: 'A very long one is better as video, and a very short one is over before anyone sees it.', fix: 'Set fr to the real frame rate (usually 30 or 60) and op to the number of frames, then trim or stretch the keyframes to match.', web: 'Give the animation a duration people can see (150 ms or more). A long, slow loop is fine as it is.' },
  blank: { id: 'blank', catches: 'Animations that show nothing, or show something less than half the time.', why: 'A viewer sees an empty box.', fix: 'Check that layer opacity rises above 0, that ip and op cover the whole timeline, that positions are inside the canvas, and that no layer higher in the list covers the rest.', web: 'Check that something is visible when the animation starts and when it ends: opacity rises above 0, animation-fill-mode keeps the end state, and nothing drawn later covers the rest.' },
  'too-small': { id: 'too-small', catches: 'Content no bigger than a speck.', why: 'It paints pixels, but nobody would notice it.', fix: 'Scale the artwork up. The main subject should usually fill at least a third of the canvas in one direction.' },
  frozen: { id: 'frozen', catches: 'Animations where nothing visibly moves.', why: 'It is a still picture with the cost of an animation.', fix: 'Animate position, scale, rotation, opacity or a trim path on the main subject, with keyframe values that really differ. If it should be still, ship an SVG.', web: 'Check that the animation is applied: the selector matches, the @keyframes name is spelled the same, the duration is not 0, and the values really differ. MotionProof does not hover, click, scroll or run scripts.' },
  flashing: { id: 'flashing', catches: 'More than three flashes in one second over a quarter of the canvas.', why: 'It can trigger seizures. WCAG 2.3.1 prohibits it.', fix: 'Slow the change to under three a second, shrink the area that flashes, or fade between closer brightness levels.' },
  'hidden-layers': { id: 'hidden-layers', catches: 'Layers that never change a single visible pixel.', why: 'The file contains a picture the viewer never gets.', fix: 'For each layer listed: move it above whatever covers it (earlier in the list is in front), raise its opacity, bring it onto the canvas, or change its colour. Delete it if it is not needed.', web: 'For each element listed: move it later in the file so it is drawn on top, raise its opacity, bring it into view, or change its colour. Delete it if it is not needed.' },
  'cut-off': { id: 'cut-off', catches: 'Layers that sit mostly outside the canvas the whole time.', why: 'Usually a position left at [0, 0] when the artwork is drawn around its centre.', fix: 'Set the layer position to where its centre belongs, for example [width / 2, height / 2], or set the anchor point to match the artwork.', web: 'Move the element inside the viewBox, or make the viewBox bigger. For CSS, check left, top and transform, or pass --size if it needs more room.' },
  sliced: { id: 'sliced', catches: 'Artwork cut off in a straight line where the picture ends, with nothing there to explain it.', why: 'On a page the picture has no visible frame, so a cloud or a wisp of steam seems to be sliced in mid-air.', fix: 'Fade it out before it reaches the edge, keep it inside, make the canvas bigger, or give the scene its own background so the edge reads as a frame.' },
  'low-contrast': { id: 'low-contrast', catches: 'Animations where nothing reaches 3:1 contrast with what is behind it.', why: 'People with low vision, or a phone in sunlight, will not see it. WCAG 1.4.11.', fix: 'Darken or lighten the main subject until it reaches 3:1 against its background. If it is a loading placeholder or pure decoration, do not change it: pass --decorative (decorative: true over MCP).' },
  'background-dependent': { id: 'background-dependent', catches: 'Animations that vanish on a light page or on a dark one.', why: 'It will disappear when the theme changes.', fix: 'Pass the real page colour with --background, or give the animation its own backdrop.', web: 'Pass the real page colour with --background, use colours that work on both, or switch them with @media (prefers-color-scheme: dark).' },
  snap: { id: 'snap', catches: 'SVG and CSS that jumps when an animation starts late or finishes.', why: 'Without a fill mode the element goes back to its unanimated look in a single frame. A fade-in that forgets it ends by disappearing.', fix: 'Add animation-fill-mode: both (or forwards to keep the end, backwards to hold the start during a delay). In SMIL, add fill="freeze".' },
  'wrong-pivot': { id: 'wrong-pivot', catches: 'SVG shapes that turn or grow round the corner of the picture instead of their own middle.', why: 'In SVG, CSS transforms start from the top left of the viewBox unless told otherwise, so a spinner swings out of view.', fix: 'Add transform-box: fill-box; transform-origin: center to the element, or give transform-origin in viewBox units, for example 12px 12px.' },
  'reduced-motion': { id: 'reduced-motion', catches: 'SVG and CSS that ignores people who turn motion off, or shows them nothing.', why: 'Moving things make some people ill, and their system setting asks pages to stop. WCAG 2.3.3.', fix: 'Add @media (prefers-reduced-motion: reduce) with animation: none, and make sure the element is still visible without it. SMIL cannot do this, so show a still picture instead.' },
  'loop-jump': { id: 'loop-jump', catches: 'A visible jump from the last frame back to the first.', why: 'It reads as a glitch every time the animation repeats.', fix: 'Make the last keyframe of every animated property equal its first, or fade out before the end.', web: 'Make the last keyframe look the same as the first, use animation-direction: alternate, or fade out before the end.' },
};
