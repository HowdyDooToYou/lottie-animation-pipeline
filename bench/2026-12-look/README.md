# Does `motionproof look` help agents? December 2026

No measurable difference in how the animations look. It did make agents support reduced motion
every time.

The first test ([`2026-12-agents`](../2026-12-agents/README.md)) found no clear benefit from the rules
alone, so `look` was built to let agents see their work. This is the test of that, on 30 new and harder
requests, written by an agent that knew nothing about MotionProof. The plan and pass marks came first:
[`PLAN.md`](PLAN.md).

## The result

| | Without | With `look` |
| --- | --- | --- |
| Files blind reviewers would not ship | 3 of 30 | 2 of 30 |
| Match to the request, out of 5 | 4.48 | 4.60 |
| Tokens used by the makers | 813,000 | 1,117,000 |

The plan called a third fewer rejected files "suggestive" at best, and 3 to 2 is exactly a third. It is
also one file (p = 1.00). It is not evidence that `look` helps.

- **Unaided agents were already good.** Claude Sonnet had 0 of 15 rejected here without any help, and
  1 of 15 in the first test. That leaves almost nothing for a checker to improve.
- **Looking caught some faults and missed others.** One agent saw in its film that its podium numbers
  were missing, and fixed them. The agent without `look` shipped the same scene with no numbers. But
  another looked at a safe whose bolts were left floating when the door opened, and a press whose rod
  came away from the ceiling, and passed both.
- **The rules caught none of the faults behind the five rejections.** In strict mode they also blocked
  one good file for its artwork being cut off.

## One thing it did change

This was counted afterwards and was not in the plan, so treat it as a lead, not a finding. Of the 20 SVG
and CSS files on each side, those with a `prefers-reduced-motion` rule:

| | Without | With |
| --- | --- | --- |
| This test, `look` | 12 of 20 | 20 of 20 |
| First test, `check` | 18 of 20 | 20 of 20 |

## Weak points

Thirty requests is a small sample. The request writer, makers and reviewers were all Claude models. Other
or older models may break more, and gain more. Reviewers saw still pictures. The side without `look` could
not see its work at all, so this says nothing about `look` against an agent's own screenshots.

## Run it again

```bash
npx tsx bench/score.ts bench/2026-12-look
```

`files/` holds exactly what the agents handed over, `judges/` every answer, and `REQUEST-WRITER.md` what the
request writer was told. `bench/film.mjs` is the camera.
