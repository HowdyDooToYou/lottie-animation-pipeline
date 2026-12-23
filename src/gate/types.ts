import type { Look } from './look.ts';

/** The report is the product: agents read it, people read it, CI acts on it. */
export const REPORT_SCHEMA = 'motionproof/report@3';

export type Severity = 'error' | 'warning';
export type RuleId =
  | 'file-invalid' | 'file-unsafe' | 'broken-keyframes' | 'file-too-big' | 'duration'
  | 'blank' | 'too-small' | 'frozen' | 'flashing' | 'hidden-layers'
  | 'cut-off' | 'low-contrast' | 'background-dependent' | 'loop-jump'
  | 'snap' | 'wrong-pivot' | 'reduced-motion' | 'sliced';

export type Format = 'lottie' | 'svg' | 'css';

/** `path` is a JSON Pointer in a Lottie file and a CSS selector in SVG and CSS. */
export interface LayerRef { index: number; name: string; path: string }

export interface Finding {
  rule: RuleId;
  severity: Severity;
  /** One plain sentence: what a viewer would notice. */
  problem: string;
  /** What to change in the source to fix it. */
  fix: string;
  /** It turns on something the file cannot say, such as where it will be used. Strict mode leaves it a warning. */
  depends?: true;
  /** What was measured, and the limit it broke. */
  measured: Record<string, number | string>;
  limit: Record<string, number | string>;
  /** Where to look. Frames are inclusive, in the animation's own numbering. */
  where: { frames?: [number, number]; seconds?: [number, number]; layers?: LayerRef[]; /** JSON Pointers into the file. */ paths?: string[]; box?: [number, number, number, number] };
  /** PNG showing the problem, when evidence was requested. */
  evidence?: string;
}

/** RFC 6902 JSON Patch for Lottie. For SVG and CSS, `insert` puts text at a character offset (`line` is there for people). */
export type PatchOperation =
  | { op: 'replace' | 'add'; path: string; value: unknown }
  | { op: 'move'; from: string; path: string }
  | { op: 'insert'; offset: number; line: number; value: string };

export interface Suggestion {
  patch: PatchOperation[];
  explains: string[];
  /** Rules that stop failing once the patch is applied, confirmed by running the gate again. */
  clears: RuleId[];
  /** Errors still left after the patch. */
  leaves: RuleId[];
}

export interface CheckOptions {
  /** Background colours the animation will sit on. Without one, white and near-black are both tried. */
  backgrounds?: string[];
  /** Skip looking for a tested fix. */
  suggest?: boolean;
  /** true: it will loop, so a visible jump at the seam is an error. false: it plays once, so the seam is ignored. */
  loop?: boolean;
  /** CSS only: the markup the styles are for. */
  html?: string;
  /** CSS and HTML only: the size of the area it plays in, in CSS pixels. */
  size?: { width: number; height: number };
  /** A loading placeholder or pure decoration: nobody has to make it out, so it may be faint. */
  decorative?: boolean;
  /** What was asked for, repeated in the report next to the film. */
  ask?: string;
  /** Where to save the film: twenty moments on one sheet, to look at. */
  film?: string;
  /** Treat warnings as errors. Recommended for files an agent has just made. */
  strict?: boolean;
  /** Folder for evidence images. Nothing is written without it. */
  evidenceDirectory?: string;
  /** Return evidence images in memory as well (used by the MCP server). */
  inlineEvidence?: boolean;
  chromiumPath?: string;
  /** An earlier report for the same animation, to say what was fixed. */
  since?: Pick<MotionReport, 'findings'>;
}

export interface MotionReport {
  schema: typeof REPORT_SCHEMA;
  /** The only field to act on. True means no errors were found by the rules listed in `checked`. */
  ok: boolean;
  summary: string;
  animation: { format: Format; sha256: string; bytes: number; width?: number; height?: number; fps?: number; frames?: number; seconds?: number; layers?: number; /** SVG and CSS: whether the file repeats forever by itself. */ loops?: boolean; /** Present when the whole timeline could not be played. */ coverage?: string };
  findings: Finding[];
  /** Rules that ran. A rule missing here was not checked. */
  checked: RuleId[];
  backgrounds: { color: string; visible: boolean; contrast: number }[];
  /** A good still for people who turn motion off. */
  still?: { frame: number; seconds: number };
  /** A change the gate worked out and then re-checked. Never applied for you. */
  suggestion?: Suggestion;
  progress?: { fixed: RuleId[]; remaining: RuleId[]; introduced: RuleId[] };
  evidence?: { film?: string; images?: { rule: RuleId | 'film'; png: string }[] };
  /** What to do with the film. Present whenever one was made. */
  look?: Look;
}

/** What the browser measured. Kept free of judgement so the rules can be tested without a browser. */
export interface Measurements {
  width: number; height: number; fps: number; firstFrame: number; frames: number;
  /** Pixels in the analysis raster. */
  pixels: number;
  backgrounds: BackgroundMeasurements[];
  /** Layers looked at one by one. In a very large file this is an even sample. */
  layers: LayerMeasurements[];
  layerCount: number;
  /** SVG and CSS draw the first element at the back. Lottie draws the first layer in front. */
  firstIsBack?: boolean;
  /** What to call a layer in the report. */
  noun?: string;
}
export interface BackgroundMeasurements {
  color: string;
  /** Per frame: pixels that stand out from the frame's dominant colour. */
  visible: number[];
  /** Most pixels that stand out at all, however faintly. */
  faintPeak: number;
  /** Per frame: box round those pixels as [x, y, w, h] in canvas units, or null. */
  box: ([number, number, number, number] | null)[];
  /** Per frame: most pixels visibly different from the frame before, a quarter second before, a second before, or the first frame. A shift too small to notice does not count, and counting stops at a hundredth of the canvas. */
  moving: number[];
  /** Best contrast ratio of the visible content against the frame's dominant colour. */
  contrast: number;
  /** Visibly different pixels between the last and the first frame. */
  seam: number;
  /** Median of visibly different pixels between neighbouring frames that differ at all. */
  step: number;
  /** How many frames differ from the one before. */
  stepCount: number;
  /** Per frame: relative luminance (0-1000) at a fixed grid of points, and saturated-red strength. */
  luminance: number[][];
  red: number[][];
}
export interface LayerMeasurements {
  index: number; name: string; path: string;
  /** Not a drawing in its own right: guides, nulls, mattes, or marked hidden on purpose. */
  skip: boolean;
  /** Best contrast ratio against whatever is behind it, per background. 0 when never visible. */
  contrast: number[];
  /** Most pixels it ever visibly contributes, per background. */
  shown: number[];
  /** Most pixels it ever changes at all, however faintly. */
  faint: number;
  /** Covers nearly the whole canvas, so it is a backdrop rather than content. */
  backdrop: boolean;
  /** Smallest share of the layer that sat outside the canvas at any sampled moment it was present. */
  /** The worst straight cut the edge of the picture makes through it: share of that side, and how many of the looked-at moments showed one. */
  sliced?: { share: number; moments: number; of: number; frame: number; side: 'top' | 'right' | 'bottom' | 'left' };
  outsideMin: number;
  outsideMax: number;
  box: [number, number, number, number] | null;
}
