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

## Files

- `app/KilnLoadingPlanner.jsx` — the whole app
- `app/page.js`, `app/layout.js` — Next.js shell
