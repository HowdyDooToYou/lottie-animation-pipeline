# Write 30 animation requests

You are a product designer. Write 30 requests for short animations that a real product team might
ask a front-end developer to make: onboarding pictures, empty states, status scenes, feature
illustrations, celebration moments, small explainers, icons with a story. Make them varied, and make
them demanding: each one should have at least four parts, and at least two of them should move in
relation to each other. Someone must be able to tell from the request what a correct result looks like.

- 10 must be made as an SVG file, 10 as an HTML page with CSS only, and 10 as a Lottie file.
- Each finishes, or completes one loop, within 6 seconds.
- They can be made from plain shapes and short words. No photos, no brand names, no known characters, no scripts.
- Give each a size in pixels, no larger than 400 by 400, a page background colour (about a third dark),
  and say whether it loops or plays once and holds its last picture.
- Two or three plain sentences each. Describe what should be seen, not how to build it, and do not warn
  about possible mistakes.

Write them to ./requests.json as a JSON array of 30 objects with exactly these keys:
`format` ("svg", "html" or "lottie"), `bg` (like "#ffffff"), `loops` (true or false), `ask` (the request,
including its size and whether it loops). Spread the formats and backgrounds evenly through the list.
Do not read anything else on this machine. Reply only "done".
