import { SHAPES } from "./shapes.js";

const KILNS = {
  round45: { id: "km818", name: "Round 44.5", shape: "round", dia: 44.5, height: 45.7 },
  round60: { id: "km1027", name: "Round 59.7", shape: "round", dia: 59.7, height: 68.6 },
  rect: { id: "n100", name: "Rect 40x53", shape: "rect", w: 40, d: 53, height: 46 },
};
let uid = 0;
const pots = (fp, n, h = 6) => Array.from({ length: n }, () => ({ id: "p" + uid++, footprint: fp, h }));
const mix = (list) => list.flat();

// Every scenario has far more pots than one shelf holds, all the same height, so the
// first shelf is a pure "how many fit" test.
export const SCENARIOS = [
  ["beans ×40", "round45", () => pots(SHAPES.bean(), 40)],
  ["peanuts ×40", "round45", () => pots(SHAPES.peanut(), 40)],
  ["teardrops ×40", "round45", () => pots(SHAPES.teardrop(), 40)],
  ["slab Ls ×40", "round45", () => pots(SHAPES.slabL(), 40)],
  ["leaves ×40", "round45", () => pots(SHAPES.leaf(), 40)],
  ["triangles ×40", "round45", () => pots(SHAPES.triangle(), 40)],
  ["mixed irregular", "round45", () => mix([pots(SHAPES.bean(), 8), pots(SHAPES.peanut(15), 6), pots(SHAPES.teardrop(10), 8), pots(SHAPES.leaf(), 6), pots(SHAPES.slabL(12), 6), pots(SHAPES.blob(12, 3), 4), pots(SHAPES.blob(10, 11), 4)])],
  ["mixed + round", "round45", () => mix([pots(SHAPES.bean(), 8), pots({ type: "circle", dia: 10 }, 10), pots(SHAPES.triangle(11), 6), pots({ type: "rect", w: 9, d: 13 }, 6), pots(SHAPES.blob(14, 7), 6)])],
  ["blobs (all different)", "round45", () => mix(Array.from({ length: 30 }, (_, i) => pots(SHAPES.blob(9 + (i % 5), 100 + i), 1)))],
  ["big kiln mixed", "round60", () => mix([pots(SHAPES.bean(16), 12), pots(SHAPES.peanut(), 12), pots(SHAPES.leaf(18), 10), pots(SHAPES.blob(13, 5), 10), pots(SHAPES.teardrop(), 10)])],
  ["rect kiln mixed", "rect", () => mix([pots(SHAPES.bean(), 10), pots(SHAPES.slabL(13), 8), pots(SHAPES.peanut(), 8), pots(SHAPES.blob(11, 9), 10)])],
].map(([name, kiln, make]) => ({ name, kiln: KILNS[kiln], make }));
