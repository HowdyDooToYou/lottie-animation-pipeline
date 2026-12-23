# Do agents make better animations with MotionProof? December 2026

Not clearly, as it was. This is the test, what it showed, and what changed because of it.

## The test

Twelve Claude agents made 30 ordinary animations (10 SVG, 10 CSS, 10 Lottie) twice: once with
nothing but their own judgement, and once with `motionproof check --strict`. Same requests, same
models. A separate camera played every file in real time, and reviewers who had not been told about
MotionProof, or that there were two groups, said which ones they would not ship. The plan and the
pass marks were written first: [`PLAN.md`](PLAN.md).

## The result

| | Rejected by the reviewers |
| --- | --- |
| Without the checker | 5 of 30 |
| With the checker | 3 of 30 |

A gap that small happens by chance more often than not (p = 0.69). The reasons matter more:

- **The checker had caught none of the faults the reviewers rejected.** Steam and a cloud were sliced
  off at the edge of the picture. A padlock's shackle floated away, twice. A plane left its trail, an
  arrow flew past its cloud, a phone came apart, and a clock had uneven marks. None was blank, frozen
  or flashing.
- **It raised false alarms.** Run over the 30 unaided files, it blocked three that the reviewers would
  ship, and two that they rejected for a different reason. It also pushed one agent to darken a pale
  loading placeholder, which both reviewers then marked down, and another to speed up a clock.
- **Looking worked.** From twenty pictures on one sheet, two separate reviewers agreed on 59 of 60 files.

## What changed

- `motionproof look` gives the agent the same kind of sheet, next to the request, with questions
  drawn from the faults above. The agent skill now requires looking.
- A new rule, `sliced`, catches the two edge faults.
- The false alarms are fixed, and are now in the gate's exam.

These files were used to design `look`, so they could not be the ones to prove it. It was tested next,
on new requests: [`2026-12-look`](../2026-12-look/README.md).

## Weak points

Thirty requests is a small sample. The makers and reviewers were all Claude models, not people. The
requests were written by the author of the checker. Reviewers saw still pictures, so they could miss
problems of speed. One round of reviews was thrown away unread, because reviewers had been saving crops
over each other's files.

## Run it again

```bash
npx tsx bench/score.ts bench/2026-12-agents
```

`files/without` and `files/with` are exactly what the agents handed over. `judges/` holds every answer.
`bench/film.mjs` is the camera the reviewers' pictures came from.
