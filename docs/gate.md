# The gate, and the film

`motionproof look` is for whoever makes the animation: it checks the file, films it,
and says what to look for. `motionproof check` is for CI: the rules only.

The rules answer one question: if this animation shipped now, is anything measurably
broken? They cannot say whether it looks right. In a
[blind test](../bench/2026-12-agents/README.md), reviewers rejected animations that
every rule had passed. So a pass always points at the film: twenty moments on one
sheet, next to the request, with six questions to answer by looking.

It checks three kinds of file: **Lottie** (`.json`), animated **SVG** (`.svg`,
with CSS or SMIL), and **CSS** animations with their HTML (`.html`, or `.css` with
`--html`).

It plays the animation frame by frame in Chromium, turns each frame into pixels,
and measures what stands out, what moves, what flashes, and which layers can never
be seen. Fixed
rules turn the measurements into findings. No model takes part in the decision.

> New since 2.0.0 and not released yet. From this repository, use
> `npm run motionproof -- check` wherever you see `npx motionproof check`.

## Rules

| Rule | Stops | Limit |
| --- | --- | --- |
| `file-invalid` | A file players or browsers cannot draw | None missing |
| `file-unsafe` | Expressions, scripts, linked images, audio, remote fonts | None |
| `broken-keyframes` | Lottie keyframes with no easing. CSS that names keyframes that do not exist, or has no duration. SMIL with no duration or target | None |
| `file-too-big` | Heavy files | 500 kB |
| `duration` | Far too long, or over before it is seen | 0.1 s to 2 min, 1,800 frames. SVG and CSS: a warning past 30 s, which `--strict` leaves alone |
| `blank` | An empty canvas | Something visible at least half the time |
| `too-small` | A speck | 0.15% of the canvas |
| `frozen` | Nothing visibly moves | 0.15% of the canvas changes |
| `flashing` | A seizure risk ([WCAG 2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold)) | Three flashes a second over 25% of the canvas |
| `hidden-layers` | Artwork nobody can ever see | Half of the layers, and more than one |
| `cut-off` | A layer parked outside the canvas | 70% outside, the whole time |
| `sliced` | Artwork cut in a straight line by the edge of the picture, with no background there to explain it | A warning, or a failure with `--strict`: a quarter of the time, and 0.8 s |
| `low-contrast` | Artwork too faint to make out ([WCAG 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast)) | 3:1, unless `--decorative` |
| `background-dependent` | Vanishes on a light or a dark page | Warning |
| `loop-jump` | A visible jump when it repeats | Lottie: failure with `--loop`, otherwise a warning. SVG and CSS: a warning, or a failure with `--strict` |

Three more apply to SVG and CSS only:

| Rule | Stops | Limit |
| --- | --- | --- |
| `snap` | A jump the moment an animation ends (a failure) or starts after a delay (a warning). The classic: a fade-in without `animation-fill-mode`, which disappears | A quarter of the artwork |
| `wrong-pivot` | An SVG shape that turns round the corner of the picture (a failure) or grows from it (a warning), because `transform-origin` was not set | 20 degrees, or a quarter bigger |
| `reduced-motion` | Showing nothing to people who turn motion off (a failure), or ignoring them (a warning) | None |

Every limit lives in [`src/gate/rules.ts`](../src/gate/rules.ts) with its reason.
`npx motionproof rules` prints how to fix each one.

## The report

```json
{
  "ok": false,
  "files": [{
    "file": "card.json",
    "schema": "motionproof/report@3",
    "ok": false,
    "summary": "Blocked: 2 problems to fix. First: All a viewer ever sees is an empty backdrop.",
    "findings": [{
      "rule": "hidden-layers",
      "severity": "error",
      "problem": "6 of 7 layers can never be seen: “Ring 1”, “Ring 2”, “Orbit 1” and 3 more.",
      "fix": "For each layer listed: move it above whatever covers it…",
      "measured": { "hiddenLayers": 6, "layers": 7 },
      "limit": { "hiddenShare": 0.5 },
      "where": { "layers": [{ "index": 1, "name": "Ring 1", "path": "/layers/1" }] }
    }],
    "suggestion": {
      "patch": [{ "op": "move", "from": "/layers/0", "path": "/layers/6" }],
      "explains": ["Move “Background” to the end of the layer list, so it sits behind the others instead of covering them."],
      "clears": ["blank", "hidden-layers"],
      "leaves": []
    },
    "checked": ["file-invalid", "…"],
    "still": { "frame": 119, "seconds": 1.98 }
  }]
}
```

For SVG and CSS, `path` is a CSS selector, and the patch inserts text, because
these files are text:

```json
{ "op": "insert", "offset": 149, "line": 1, "value": "\n.s { transform-box: fill-box; transform-origin: center; }\n" }
```

- `ok` is the only field to act on.
- `checked` lists what ran. A rule missing from it was not checked.
- `suggestion` is offered only after the patch was applied to a copy and the gate
  ran on the result. It is never applied for you: whoever makes the animation
  still does not get to approve it, and the gate does not get to redraw it.
- `look` is there when a film was made: the request, where the film is, and the questions.
- `still` is a good frame to show people who turn motion off.

Exit codes: `0` passed, `1` blocked, `2` wrong usage, `3` could not be checked.
Anything that stops the gate from doing its job is a `3`, never a pass.

## How SVG and CSS are played

The file is opened in a page of its own with scripts blocked and no way to reach
the network. Every animation is stopped, then moved by hand to each moment and
photographed. A second page, which never sees the file, measures the pictures.

- It plays every entrance and at least one full cycle of every loop, at 60 frames a
  second up to 10 seconds and 30 after that, for at most 30 seconds. When loops of
  different lengths would take longer to line up, `animation.coverage` says so.
- It also looks one millisecond before and after every start, end and repeat.
- It loads the file a second time with `prefers-reduced-motion: reduce`.
- Without `--size`, the picture is framed round whatever is drawn. A snippet gets a
  400 by 300 pixel box, and may draw outside it. With `--size`, that box is the canvas.

It cannot check these, and says so with exit code `3` instead of passing them:

- animations driven by scrolling, and shadow roots
- a GIF or animated SVG embedded as a picture
- an animation that only starts part-way through another one
- more than 5,000 elements, or more than 8,000 pixels on a side

It does not play these at all: hover, focus and click animations, CSS transitions,
and anything moved by a script (GSAP, Framer Motion, canvas).

## What it cannot tell you

- Whether the animation matches what was asked for, or whether it is any good. That is
  what the film is for.
- How it looks in players other than lottie-web's SVG renderer, or in browsers
  other than Chromium.
- How a component looks on your real page. Only the styles in the file are used.
- Whether text is spelled right, or big enough to read.
- That flashing is safe at every size. Display size is unknown, so the canvas is
  treated as the whole field of view.
- Anything inside a nested composition, layer by layer. Nested artwork is judged
  as one layer.
- In files with more than 80 layers or elements, `hidden-layers` and `cut-off` look at an even
  sample of 80.

## Testing the gate

```bash
npm run corpus                 # its own exam: bad files stopped, good files blocked
npm run corpus -- ./folder     # try it on your own files
```

The exam is [`corpus/cases.ts`](../corpus/cases.ts) for Lottie and
[`corpus/web-cases.ts`](../corpus/web-cases.ts) for SVG and CSS. It includes the five fakes
that MotionProof 2 certified at 99 or 100. When the gate gets something wrong, in
either direction, add the case there first.
