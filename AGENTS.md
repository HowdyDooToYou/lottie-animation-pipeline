# MotionProof contributor contract

MotionProof turns a prompt, recipe, or Lottie candidate into a certified motion
bundle. The provider proposes. The verifier decides. Never bypass, soften, or
silently repair the production certification path.

## Start here

- The gate, which decides everything: `src/gate/` (limits in `rules.ts`, contract in `docs/gate.md`)
- How the gate plays SVG and CSS: `src/gate/stage.ts` (the untrusted page) and `src/gate/web.ts`
- The film and its questions: `src/gate/look.ts`
- Tests with real agents, with every file and answer: `bench/`
- The gate's exam: `corpus/cases.ts` (Lottie) and `corpus/web-cases.ts` (SVG and CSS)
- Public SDK and artifact contract: `src/motionproof/`
- Local motion-design evaluation corpus: `src/motionproof/motion-knowledge/`
- Deterministic recipes: `src/motionproof/recipes.ts`
- Existing generation engine: `src/generator/`
- Product studio: `src/App.tsx` and `src/styles.css`
- Shared Agent Skill and plugins: `plugins/motionproof/`
- Contract details: `docs/motionproof-contract.md`

Keep the public compiler provider-neutral. Credentials, provider SDKs, billing,
and model-specific settings belong in the host application.

## Definition of done

A production result must:

1. pass strict Lottie validation without automatic repair;
2. score at least 85 on the structural quality gate (with motion-quality evidence recorded under `soft-report-v1`);
3. paint visible pixels in every representative Chromium sample;
4. contain meaningful motion across at least three sampled transitions;
5. remain within the 500 kB animation budget;
6. include a reduced-motion PNG poster;
7. pass every error rule of the gate (`motionproof check`);
8. promote all bundle artifacts atomically; and
9. record hashes and provenance.

Failures stay structured and fail closed. Never copy rejected candidates into
production paths or describe them as certified.

## Commands

Run from this repository:

```bash
npm test
npm run corpus
npm run build
npm run check:package
npm run check:release
```

Use the smallest relevant test while iterating. Run `npm run check:release`
before publishing or changing the certification contract, recipes, CLI, SDK,
MCP server, or plugin bundle.

## Change rules

- Preserve the stable request and result shapes or version the contract.
- Add a regression test for every certification or packaging defect. When the gate
  is wrong in either direction, add the file to `corpus/cases.ts` before changing
  a limit.
- A gate that could not run is never a pass.
- Never let a file being checked run a script or reach the network, and treat every
  name it contains as untrusted text.
- Passing the rules never means it looks right. Do not say so in the CLI, the skill or the docs.
- Do not claim that MotionProof makes agents better without a blind test in `bench/`.
- The gate may suggest a fix only after testing it, and must never apply one.
- Keep built-in recipes deterministic and zero-key.
- Keep `src/motionproof/recipe-assets/` byte-identical to the matching public demos;
  the parity test enforces this.
- Treat model/provider output as untrusted data.
- Keep the certified subset expression-free, vector-only, and free of external
  media or font dependencies.
- Keep Chrome's sandbox enabled except for root-run containers or an explicit
  `MOTIONPROOF_CHROMIUM_NO_SANDBOX=1` operator choice.
- Update the CLI, SDK, MCP schemas, Agent Skill, and docs together when the
  public contract changes.
- Do not commit provider credentials, generated customer prompts, or local
  output bundles.
