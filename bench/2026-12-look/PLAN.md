# Does `motionproof look` help agents? Plan, written before any request, file or result exists

The first test (../2026-12-agents) found no clear benefit from the rules alone, and `look` was designed from
its files. This one uses new requests, so those files cannot flatter it.

- An agent that has not been told about MotionProof writes 30 requests: 10 SVG, 10 CSS, 10 Lottie. They are
  used as written. They are harder than last time (at least four parts, two moving in relation to each other),
  because with only 1 in 6 files rejected, 30 requests could not have shown a benefit even if there was one.
- Every request is done twice, WITHOUT and WITH `motionproof look`. 60 files. Same prompt and model; the only
  difference is one paragraph about the tool and its skill.
- Requests 1-15 by Claude Sonnet, 16-30 by Claude Haiku. One agent does five.
- Neither side may use any other browser or screenshots.

Judging, as last time
- The same separate camera, and the same instructions to the reviewers, word for word.
- Reviewers are not told about MotionProof or that there are two groups. File names are random, and each
  reviewer has a private folder. Two reviews per file, and a third where they disagree on `ship`.

Main result: files the reviewers would not ship, with against without.
- Clearly helps: at least a third fewer, and exact McNemar p < 0.05.
- Suggestive: at least a third fewer, but p is 0.05 or more.
- Does not help: anything else.
Also reported: match (1-5), defects, tokens and time, and results by model and by format.

It is published whatever it shows. Nothing is re-run unless something breaks, and then it is said here.

Known weak points: small sample; makers, reviewers and the request writer are all Claude models; reviewers see
still pictures; the side without `look` had no way to see its work at all, so this does not show that `look`
is better than an agent taking its own screenshots.
