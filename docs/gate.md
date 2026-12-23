# The gate

`motionproof check` answers one question: if this animation shipped now, what
would a viewer see go wrong?

It plays **every frame** in Chromium, turns each into pixels, and measures what
stands out, what moves, what flashes, and which layers can never be seen. Fixed
rules turn the measurements into findings. No model takes part in the decision.

> New since 2.0.0 and not released yet. From this repository, use
> `npm run motionproof -- check` wherever you see `npx motionproof check`.

## Rules

| Rule | Stops | Limit |
| --- | --- | --- |
| `file-invalid` | A file players cannot draw | None missing |
| `file-unsafe` | Expressions, linked images, audio, remote fonts | None |
| `broken-keyframes` | Keyframes with no easing, which look different on every play | None |
| `file-too-big` | Heavy files | 500 kB |
| `duration` | Far too long, or over before it is seen | 0.1 s to 2 min, 1,800 frames |
| `blank` | An empty canvas | Something visible at least half the time |
| `too-small` | A speck | 0.15% of the canvas |
| `frozen` | Nothing visibly moves | 0.15% of the canvas changes |
| `flashing` | A seizure risk ([WCAG 2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold)) | Three flashes a second over 25% of the canvas |
| `hidden-layers` | Artwork nobody can ever see | Half of the layers, and more than one |
| `cut-off` | A layer parked outside the canvas | 70% outside, the whole time |
| `low-contrast` | Artwork too faint to make out ([WCAG 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast)) | 3:1 |
| `background-dependent` | Vanishes on a light or a dark page | Warning |
| `loop-jump` | A visible jump when it repeats | Failure with `--loop`, otherwise a warning |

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

- `ok` is the only field to act on.
- `checked` lists what ran. A rule missing from it was not checked.
- `suggestion` is offered only after the patch was applied to a copy and the gate
  ran on the result. It is never applied for you: whoever makes the animation
  still does not get to approve it, and the gate does not get to redraw it.
- `still` is a good frame to show people who turn motion off.

Exit codes: `0` passed, `1` blocked, `2` wrong usage, `3` could not be checked.
Anything that stops the gate from doing its job is a `3`, never a pass.

## What it cannot tell you

- Whether the animation matches what was asked for, or whether it is any good.
- How it looks in players other than lottie-web's SVG renderer, or in browsers
  other than Chromium.
- Whether text is spelled right, or big enough to read.
- That flashing is safe at every size. Display size is unknown, so the canvas is
  treated as the whole field of view.
- Anything inside a nested composition, layer by layer. Nested artwork is judged
  as one layer.
- In files with more than 80 layers, `hidden-layers` and `cut-off` look at an even
  sample of 80.

## Testing the gate

```bash
npm run corpus                 # its own exam: bad files stopped, good files blocked
npm run corpus -- ./folder     # try it on your own files
```

The exam is [`corpus/cases.ts`](../corpus/cases.ts). It includes the five fakes
that MotionProof 2 certified at 99 or 100. When the gate gets something wrong, in
either direction, add the case there first.
