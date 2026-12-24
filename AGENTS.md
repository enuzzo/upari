# Notes for coding agents

Upari (https://upari.earth) is a free documentary about the Earth, told through today's data on a
3D globe, in twelve languages. It works when a visitor who knows nothing about the subject is
struck in the first seconds, stays to the end of a story, and can trust every number on screen.

## Language

Talk to the maintainer in Italian: every message they read (answers, summaries, questions,
end-of-turn recaps). Write everything else in English: code, comments, names, commit messages,
pull requests, documentation, data files, letters to third parties and messages to other agents
or sessions. The product's own Italian texts stay Italian: `src/i18n/it.ts` is the source
language of the site and defines the shape of every other dictionary.

## Data

Upari is a free project. Use only data whose licence allows reuse with credit (CC BY, CC BY-SA,
CC BY-NC, public domain, open government data), credit every source on the page and in
`THIRD_PARTY_NOTICES.md`, and never use paid data. Accounts, API keys and written permissions
belong to the maintainer: do not register anywhere on their behalf.

Every view that shows data names its rights holders on screen, always visible, each linked to
the holder's own page in a new tab, with the licence when there is one. Holders live in
`src/story/holders.ts`; every chapter declares `credit`, and an Explore layer without a
chapter declares its own.

Word facts as what was measured, not as a cause the data cannot isolate, and keep colour scales
symmetric around zero: effect comes from the picture, never from stretching a number.

## Storytelling (the maintainer's decisions)

- Magic first: strong pictures at a contemplative pace (22 December 2026). Visitors left the first
  story when it opened on slow, empty scenes; cutting it into fast scenes with flashes and thuds was
  rejected the same day ("a film run at double speed, nothing magical"). Open on a striking image,
  then let it breathe: the camera flies in one movement, one light fades into the next, the words
  stay long enough to be read. No cuts, no flashes, no low blows. `PACE` in `src/story/chapters.ts`
  sets the breath of every story at once.
- Sounds between chapters are bright and in the key of the score (`src/engine/chime.ts`). Codex
  (gpt-6.3-astra) can hear a clip: ask it before the maintainer listens.
- A narration is written in scenes divided by `|`, the same number in all twelve dictionaries (a test
  checks it); a shot says its scene with `part`. Chapters where people suffer keep `impact: 'none'` (no
  sound of their own).
- No view made only of countries coloured by a number (6 December 2026): find the physical or
  human picture behind it, or leave the view out.
- Names are evocative, never didactic. Raised geometry is crisp and lit, never jagged.

## Trying a change

- `npm test` (a second): scales, astronomy, statistics on disk. `npm run build` also checks the
  types, so a text missing from one of the twelve dictionaries stops it.
- Types: `npx tsc --project tsconfig.app.json --noEmit`. Plain `npx tsc --noEmit` checks nothing here (the
  root config only holds references) and always says yes.
- `npm run dev` serves http://127.0.0.1:4181. In development `window.upari` exposes `jump(i, story)`
  and `advance(seconds)`, which steps the engine without waiting.
- `node tools/shots.mjs http://127.0.0.1:4181/ shots/<name> [chapters]` takes screenshots in
  headless Chrome and cleans up after itself. `W=390 H=844 DPR=3 MOBILE=1` gives a phone.
- After a change to a shader or a camera, `tools/qa/survey.mjs` (usage in its header) photographs every
  chapter at several moments on a development build and fails if any pixel is not a finite number:
  one such pixel becomes a black or white square once the bloom spreads it.
- Anything visible is checked by looking at it, on a desktop and on a phone held upright. The site
  plays sound: mute it in any browser the maintainer may have open, and close the tab afterwards.
- CelesTrak does not answer from the maintainer's Mac: satellites and debris exist only in the
  workflow. A local stand-in says `LOCAL TEST` in its `source` and never goes into a build to publish.

## What needs a yes

A push to `main` publishes: the workflow tests, builds and uploads to upari.earth within minutes.
Commit and push only when the maintainer asks for it, and run `gitleaks git --redact=100 .` first.
Then follow the run to its end and look at the live page. Sending the letters in `docs/outreach/`,
accounts and keys are always the maintainer's.

The version in `package.json` goes up a minor for features and a patch for fixes.

Ultima visita: 22/12/2026
