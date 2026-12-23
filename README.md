<p align="center">
  <strong>MOTIONPROOF</strong>
</p>

<h1 align="center">See and check an animation before it ships.</h1>

<p align="center">
  Films Lottie, SVG and CSS animations in a real browser on one sheet,<br />
  catches what is measurably broken, and tests the fix. For Claude Code, Codex, CI and people.
</p>

<p align="center">
  <a href="https://github.com/HowdyDooToYou/lottie-animation-pipeline/actions/workflows/ci.yml"><img alt="Production validation" src="https://github.com/HowdyDooToYou/lottie-animation-pipeline/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="LICENSE.md"><img alt="License: MIT or Apache-2.0" src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-2f70ff" /></a>
  <img alt="Node 22.12+" src="https://img.shields.io/badge/node-%3E%3D22.12-11151b" />
</p>

<p align="center">
  <a href="https://motionproof.misty-myna-3764.chatgpt.site"><strong>Open the live studio →</strong></a>
  ·
  <a href="https://moreproof.dev/work/motionproof">Read the production proof →</a>
</p>

<p align="center">
  <img src="docs/assets/production-motion-showcase.gif" width="960" alt="A responsive Lottie evidence flow rendered in desktop and mobile compositions." />
</p>

## Look at an animation

```bash
npm run motionproof -- look ./unlock.json --ask "A padlock that unlocks"
npm run motionproof -- look ./spinner.svg --ask "A ring that turns"
npm run motionproof -- look ./loader.css --html '<div class="loader"></div>' --ask "Three dots that take turns"
```

<img src="docs/assets/look-padlock.png" width="720" alt="Twenty pictures of a padlock animation. The shackle lifts right out of the body and ends up floating in the air." />

An agent made this padlock. Every rule passed it, and nothing in its code looks wrong. In the film,
the shackle is floating in mid-air. `look` saves the film, repeats the request, and asks six
questions that can only be answered by looking.

## Check an animation

`look` runs these rules too. Use `check` in CI:

```bash
npm run motionproof -- check ./animation.json ./spinner.svg --strict --evidence ./evidence
```

```text
BLOCKED  hero-orbit-card.json
  Blocked: 2 problems to fix. First: All a viewer ever sees is an empty backdrop.

  ✗ hidden-layers  6 of 7 layers can never be seen: “Ring 1 (Inner)”, “Ring 2 (Outer)”, “Orbit 1 (Mint)” and 3 more.
      Fix    For each layer listed: move it above whatever covers it…

  A fix that was tested:
      Move “Background Solid” to the end of the layer list, so it sits behind the others instead of covering them.
      Clears blank, hidden-layers. The result passes.
```

That is a real result, for a file this repository shipped as production-ready.

And one agents write all the time, a spinner without a `transform-origin`:

```text
BLOCKED  spinner.svg
  ✗ wrong-pivot  “spin” turns the artwork round the top left corner of the picture instead of its own middle.
  ✗ blank  The canvas is empty for 55% of the animation.

  A fix that was tested:
      Turn .s round its own middle.
      Clears wrong-pivot, blank. The result passes.
```

It stops animations that are blank, frozen, flashing, covered, cut off, sliced by the edge, too faint,
or different every time they play. In SVG and CSS it also stops entrances that
vanish when they finish, misspelled keyframes, and motion that shows nothing to
people who turn motion off. It runs no scripts, so it does not check GSAP, Framer
Motion or canvas. Fixed rules decide. No model does, and whatever
made the animation never approves it.

**For agents**, `check_motion` over MCP returns the film, the same report, and pictures of
each problem, so the agent can look, fix and look again. The
[`check-motion` skill](plugins/motionproof/skills/check-motion/SKILL.md) teaches the loop.

**For CI**, only exit code `0` is a pass. A file that could not be checked exits
`3`, never `0`.

Rules, limits, the report format, and what the gate cannot tell you:
[`docs/gate.md`](docs/gate.md).

### Does it help?

We tested it twice, blind, with 30 requests each time. Reviewers did not know which files were made with
MotionProof.

| Files reviewers would not ship | Without | With |
| --- | --- | --- |
| Rules alone ([test](bench/2026-12-agents/README.md)) | 5 of 30 | 3 of 30 |
| Rules and film ([test](bench/2026-12-look/README.md)) | 3 of 30 | 2 of 30 |

**Neither difference is more than chance.** Current Claude models rarely ship broken short animations, so
there is little left to catch. Do not add MotionProof expecting better-looking work from them.

What it is good for: a check in CI for things nobody notices in review, such as flashing that can cause
seizures, motion that ignores people who turn it off, or a fade-in that vanishes. In the second test, every
SVG and CSS file made with it supported reduced motion, against 12 of 20 without. That was counted
afterwards, so it is a lead and not a proven benefit.

### Why version 3

MotionProof 2 certified a blank card with a drifting speck, a full-screen strobe,
and three other fakes at 99 or 100 out of 100. It also refused
well-made files that used gradients or stars. Those fakes are now
[part of its exam](corpus/cases.ts), along with good animations it must not block.
`npm run corpus` runs it:

| | Version 2 | Now |
| --- | --- | --- |
| Its own fakes stopped | 0 of 5 | 5 of 5 |
| All bad files in the exam stopped | | 57 of 57 |
| Good files in the exam blocked | | 0 of 44 |
| Finished animations accepted from [Airbnb's Lottie samples](https://github.com/airbnb/lottie-ios/tree/master/Tests/Samples) | 22 of 68 | 62 of 68 |
| Open-source SVG and CSS loaders accepted | Not supported | 230 of 230 |
| The same loaders, broken on purpose, stopped | Not supported | 108 of 108 |

Of the six it still blocks, five run code expressions and one keeps 14 of its 18
layers where a web player never shows them. The limits were adjusted while looking
at these files, so treat the numbers as a regression test, not as proof for files
it has never seen. The sample folders for bug reports and still pictures are left out,
and so are files over 400 kB. The version 2 figure counts only its file checks.

The loaders come from svg-spinners, SVG-Loaders, SpinKit, loaders.css, Load Awesome,
three-dots and SpinThatShit. The first runs wrongly blocked some of them. That was
fixed in how files are framed and photographed, not by moving a limit. The broken
copies were blunt: a misspelled name, a missing centre or duration, paused, invisible,
or covered.

> `look` and `check` are new and not in the 2.0.0 release yet. Run it from this repository.
> `certify` still uses the narrower 2.0 file format rules on top of the gate, so it
> refuses some files that `check` passes.

## Create and certify

The rest of this page covers the original compiler. `create` and `certify` now go
through the same gate.

MotionProof is a provider-neutral motion compiler. A model, coding agent, human, or
deterministic recipe may propose an animation. MotionProof decides whether it is
safe to ship.

It strictly validates the Lottie structure, evaluates local motion-design evidence
(easing, timing, choreography, and property communication), renders nine
representative frames in Chromium, measures visible pixels and meaningful motion,
captures a reduced-motion poster, hashes every artifact, and atomically promotes
the bundle. Anything below the bar returns a structured failure instead of
production files.

## Try it

Install the current public GitHub release from any project:

```bash
npm install https://github.com/HowdyDooToYou/lottie-animation-pipeline/releases/download/v2.0.0/motionproof-2.0.0.tgz
npx motionproof create \
  "A calm checkout success state" \
  --id checkout-success
```

For contributor development from this repository:

```bash
npm install
npm run motionproof -- create \
  "A calm checkout success state" \
  --id checkout-success
```

The npm registry package name is reserved for the next distribution step; no
registry publication is claimed until owner authentication is complete.

The zero-key path uses a deterministic production recipe:

```text
motionproof-output/checkout-success/
├── animation.json       editable Lottie
├── poster.png           reduced-motion fallback
├── preview.html         portable offline review
├── certification.json   checks and raster evidence
└── manifest.json        hashes and provenance
```

Open `preview.html`. It contains its own player, respects
`prefers-reduced-motion`, and needs no server.

## Use it in code

```ts
import { createMotion } from "motionproof";

const result = await createMotion({
  prompt: "Show three agents routing evidence into one verified decision",
  preset: "technical",
}, {
  outputDirectory: "./public/motion",
});

if (!result.ok) {
  throw new Error(result.issues.map((issue) => issue.message).join("\n"));
}

console.log(result.artifacts);
```

The default provider requires no model and no API key. Bring any model through
one small interface:

```ts
import { createMotion, defineMotionProvider } from "motionproof";

const provider = defineMotionProvider(
  "my-studio-agent",
  async ({ systemPrompt, request, previousIssues }) => {
    return callMyModel({
      system: systemPrompt,
      prompt: request.prompt,
      feedback: previousIssues,
    });
  },
);

const result = await createMotion(
  { prompt: "A restrained save confirmation", maxAttempts: 3 },
  { provider },
);
```

Providers may return:

- a Lottie object;
- JSON text, including a fenced JSON block; or
- `{ animation, model?, recipe?, notes? }`.

Credentials, billing, and model SDKs stay in the host application. MotionProof owns
the stable request, certification, and artifact contracts.

## Use it from any agent

Machine-readable CLI:

```bash
npm run motionproof -- create "A system routing data into a decision" --json
```

Certify Lottie created by another agent:

```bash
npm run motionproof -- certify ./candidate.json \
  --prompt "A compact completion confirmation" \
  --json
```

Local MCP server:

```bash
npm run motionproof -- mcp
```

It exposes:

- `create_motion`
- `certify_motion`
- `list_motion_recipes`

Successful results include `certification.quality.motion`: local evidence for
easing, timing, choreography, and property communication. It is advisory under
`soft-report-v1`; the structural quality floor remains fail-closed.

The shared Agent Skill and both plugin manifests live in
[`plugins/motionproof`](plugins/motionproof):

```text
plugins/motionproof/
├── .claude-plugin/plugin.json
├── .codex-plugin/plugin.json
├── .mcp.json
├── bin/motionproof-mcp.cjs
└── skills/create-motion/SKILL.md
```

Claude Code can load the bundle directly during development:

```bash
claude --plugin-dir ./plugins/motionproof
```

The plugin launcher uses the repository or installed package locally when it is
available. A standalone marketplace installation falls back to the exact plugin
version of `motionproof` through npm—never an unpinned latest release.

The same open Agent Skill works in Codex, ChatGPT, Claude Code, and other hosts
that implement the Agent Skills standard. See
[`docs/agent-integration.md`](docs/agent-integration.md) for SDK, CLI, MCP, and
plugin details.

## The MotionProof contract

Designed. Deployable. Defensible.

| Gate | Required evidence |
| --- | --- |
| Strict structure | Lottie schema passes without automatic repair |
| Motion quality | Structural score ≥85; displayed score includes 30% advisory motion evidence |
| Motion evidence | Easing, timing, choreography, and property communication recorded in `certification.json` |
| Visible rendering | Every representative sample paints pixels |
| Meaningful motion | At least three sampled transitions materially change |
| Delivery budget | Animation JSON is at most 500 kB |
| Reduced motion | A PNG poster is captured from the certified render |
| Atomic release | The complete bundle is promoted together or not at all |
| Provenance | SHA-256 hashes, provider, recipe, attempts, and prompt hash |

The model is a collaborator, never the quality authority.

Read the full contract in
[`docs/motionproof-contract.md`](docs/motionproof-contract.md).

## Built-in recipes

```bash
npm run motionproof -- recipes
```

| Recipe | Best for |
| --- | --- |
| `signal-flow` | Agents, data routing, pipelines, integrations |
| `success-seal` | Checkout, save, completion, confirmation |
| `milestone-bloom` | Launches, goals, progress, achievement |
| `executive-orbit` | Hero sections, platforms, ecosystems, ambient intelligence |

Recipes are deterministic, editable, themeable, and browser-certified. They
make the first run instant while custom model providers remain completely open.

## Product architecture

```text
prompt, recipe, or candidate JSON
                 │
                 ▼
          stable motion request
                 │
       ┌─────────┴─────────┐
       │ any provider      │ deterministic recipes
       └─────────┬─────────┘
                 ▼
       untrusted Lottie candidate
                 │
        strict + browser gates
                 │
       ┌─────────┴─────────┐
       │                   │
  structured failure   MotionProof bundle
```

The existing semantic motion specifications, responsive topology contracts,
runtime playback policy, and production Lottie builders remain available under
[`src/generator`](https://github.com/HowdyDooToYou/lottie-animation-pipeline/tree/master/src/generator).
MotionProof is the simpler public compiler surface over that proven engine.

## Development

```bash
npm run dev              # Product studio on http://localhost:3300
npm test                 # Unit + real Chromium tests
npm run build            # Studio + typed SDK + CLI
npm run check:accessibility # Built-studio WCAG A/AA audit
npm run check:production # Assets, tests, build, accessibility, rendering
npm run check:release    # Complete public release gate
```

Production builds write the npm SDK/CLI to `dist/` and the deployable product
studio to `studio-dist/`.

Coding agents entering the repository receive the same non-negotiable verifier
rules through [`AGENTS.md`](AGENTS.md) and [`CLAUDE.md`](CLAUDE.md).

Chrome or Chromium is required for certification. MotionProof auto-detects common
Linux, macOS, and Windows installations. Set `CHROMIUM_BIN` or pass
`--chromium <path>` when needed.

Chromium's sandbox remains enabled by default. Root-run containers automatically
receive the required no-sandbox flags; other containerized environments can set
`MOTIONPROOF_CHROMIUM_NO_SANDBOX=1` explicitly.

Node 22.12+ is supported.

## Open source, including commercial use

MotionProof Core is licensed under your choice of
[MIT or Apache-2.0](LICENSE.md). Use it in commercial production, client work,
products, hosted services, internal tools, and forks—no paid core license is
required.

The SDK, CLI, MCP server, Agent Skill, plugin bundles, deterministic recipes,
certifier, and local studio are all in the open core. If adoption earns it,
optional hosted capabilities, team controls, curated recipe packs, OEM help,
and support may follow as separate paid offerings. Released open-core rights do
not move backward. Read the plain-language [open-core boundary](OPEN_CORE.md).

Provider/API charges, provider terms, and rights in imported material remain
the operator's responsibility.

## Security and release integrity

- No provider credentials are required by the core package.
- The library does not inspect consumer CLI credentials.
- Provider errors are redacted before they enter structured results.
- Executable expressions, image/audio layers, external assets, and remote fonts
  are rejected before rendering.
- Certification uses the expression-free light player in a network-blocked
  Chromium page.
- Failed candidates never enter the output bundle.
- Dependency licensing, secrets, private paths, schema validity, Chromium
  rendering, and built-studio accessibility are checked by
  `npm run check:release`.

See [SECURITY.md](SECURITY.md), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md),
[TRADEMARKS.md](TRADEMARKS.md), and
[the public release audit](docs/public-release-audit.md).
