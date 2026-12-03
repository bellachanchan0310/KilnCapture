# Kiln Loader

Scan pots, pick a kiln, and get an optimised shelf-by-shelf load plan.

## Run it on your computer

Requires Node.js 18.17 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. The live camera scan uses your computer's webcam here.

## Use the live camera scan on your phone

Phones only allow websites to use the camera over HTTPS, so the app needs a
real HTTPS address. The simplest free option is Vercel:

1. Create a free account at https://vercel.com (sign in with GitHub).
2. Put this folder in a GitHub repository.
3. In Vercel, click "Add New → Project", import the repository, and press Deploy.
   No settings need changing; Vercel detects Next.js automatically.
4. Open the https://….vercel.app address it gives you on your phone.
   The browser asks for camera permission the first time you start a live scan.

Tip: from the phone's browser menu choose "Add to Home Screen" to open it like an app.

## Getting good live scans

The live detector separates the pot from the background by colour, so:

- Put the pot on a plain surface that contrasts with it (dark pot on white paper, pale pot on a dark cloth).
- Hold the phone level, directly above the pot.
- Use the sensitivity slider until the outline hugs the pot, then capture.

If the outline won't settle, use "Photo + trace by hand" instead.

## Loading rules built into the planner

- 0.6 cm default gap between pots and 1.0 cm headroom above them (both editable)
- Every pot at least 1" from the kiln wall
- Four 1" x 1" posts per supporting shelf, in the same four spots on every layer
- 1" thick shelves, first shelf raised on 1" risers
- The bottom layer keeps a band of at least 4" for tall pots, and only takes
  short pots if there are no tall ones
- Optional half-shelf split layers

## How the optimiser packs a shelf

1. **Greedy fill**: pots go in largest first, each at the snuggest spot near the packing front,
   tried from four directions; a tidy-rows pattern is also tried for batches of identical pots.
2. **Compact and refill**: every pot is pulled toward one side while they push each other apart,
   so scattered slivers of free space merge into one opening, which the greedy fill then uses.
   Repeated from 8 directions.
3. **Squeeze in**: one more pot is dropped into each of the best near-miss holes and everything
   is jostled apart; kept only if nothing overlaps.

Every final layout is re-checked with exact geometry (`lib/packing/validate.js`). The optimiser
is deterministic: its work is counted in steps, never in time, so the same pots always give the
same plan on every device.

## Development

```bash
npm run dev     # start the app at http://localhost:3000
npm test        # unit tests (Vitest)
npm run lint    # ESLint (Next.js rules)
npm run build   # production build
npm run bench   # packing benchmark: irregular pots, pots per shelf, shelves, rule checks
```

## Project structure

```
app/                    Next.js routes: layout, page, global CSS
components/
  KilnLoadingPlanner.jsx  app shell: state and tab switching
  pots/                 Pots tab, manual size form, pot details modal
  scan/                 photo scan modal and the measuring/tracing surface
  kiln/                 Kiln tab: kiln picker, custom kiln form, half shelves
  plan/                 Plan tab: progress, summary, shelf steps, drawings
  insights/             Insights tab: charts and firing history
  footprint/            pot outline drawings
  layout/               bottom navigation, logo
  ui/                   shared inputs, buttons, toast, styles
hooks/                  React hooks: pots, load plan, firing log, toast, haptics
lib/                    plain JavaScript, no React
  constants.js          loading rules (wall clearance, shelf and post sizes)
  geometry/             footprint maths, polygons, hand-drawn shape recognition
  packing/              the planner: raster nesting, exact clearance,
                        squeeze-in optimiser, lattice rows, shelf posts, layers
  vision/               on-device AI outlining and colour segmentation
  firings.js            firing records and statistics
  format.js, kilns.js, haptics.js
public/ai/              MediaPipe model and WebAssembly files
```

Imports use the `@/` alias for the project root (see `jsconfig.json`).
Tests sit next to the code they cover, as `*.test.js`.
