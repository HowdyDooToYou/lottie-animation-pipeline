# Does MotionProof help agents? Plan, written before any result

Question: do coding agents hand over fewer broken animations when they can use MotionProof?

- 30 ordinary requests (10 SVG, 10 CSS, 10 Lottie), listed in tasks.json. None mentions a MotionProof rule.
- Every request is done twice: once WITHOUT and once WITH `motionproof check`. 60 files.
- Same prompt, same model for both. The only difference is one paragraph about the checker.
- Batches 1-3 use Claude Sonnet, batches 4-6 use Claude Haiku. One agent does five requests.
- No other browser or screenshots for either side.

Judging
- MotionProof does not judge. A separate renderer plays each file in real time and saves pictures.
- Judges are fresh agents that are not told about MotionProof, or that there are two groups. File names are random.
- Each file is judged twice, separately. If they disagree on "would you ship it", a third judge decides.

Main result: how many files the judges would NOT ship, with against without.
Also reported: how well it matches the request (1-5), what the defects were, time and tokens spent,
and files the judges reject although MotionProof passed them.

What the main result will mean, decided now:
- Clearly helps: at least a third fewer rejected files, and the paired difference is unlikely to be chance (exact McNemar p < 0.05).
- Suggestive: at least a third fewer, but it could be chance.
- Does not help: anything else. Say so plainly.

Known weak points: small sample; one maker of models; judges are models, not people; judges see still
pictures, so they can miss speed problems; the requests were written by the author of the checker.

## Changes after the plan was fixed
- The first judging round was thrown away before anyone read the answers. Judges had saved zoomed crops under
  the same names in /tmp and may have looked at each other's pictures. The second round gave each judge a folder.
