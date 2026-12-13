/* Random pots for the human-vs-algorithm challenge. Seeded, so the same code always gives the
   same pots: two people (or a person and the algorithm) can be given exactly the same load. */

import { IN, SHELF_T } from "@/lib/constants";
import { packSequence } from "@/lib/packing/greedyFill";

// small fast seeded random numbers (mulberry32): a seed gives the same sequence every time
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const half = (x) => Math.round(x * 2) / 2;
const ellipse = (a, b, n = 28) => Array.from({ length: n }, (_, k) => ({ x: a * Math.cos((2 * Math.PI * k) / n), y: b * Math.sin((2 * Math.PI * k) / n) }));

// the kinds of pot a studio fires, with how often they turn up
export const POT_KINDS = [
  { kind: "Mug", weight: 3, color: "#C4552D", make: (r) => ({ footprint: { type: "circle", dia: half(r(7, 10)) }, h: half(r(8, 12)) }) },
  { kind: "Bowl", weight: 3, color: "#3E6B62", make: (r) => ({ footprint: { type: "circle", dia: half(r(11, 20)) }, h: half(r(5, 10)) }) },
  { kind: "Plate", weight: 2, color: "#B8860B", make: (r) => ({ footprint: { type: "circle", dia: half(r(18, 27)) }, h: half(r(2.5, 4.5)) }) },
  { kind: "Vase", weight: 2, color: "#8A5A83", make: (r) => ({ footprint: { type: "circle", dia: half(r(8, 14)) }, h: half(r(15, 30)) }) },
  { kind: "Dish", weight: 2, color: "#5B7A9D", make: (r) => ({ footprint: { type: "rect", w: half(r(10, 22)), d: half(r(8, 15)) }, h: half(r(3, 7)) }) },
  { kind: "Oval dish", weight: 1, color: "#6B8E23", make: (r) => ({ footprint: { type: "poly", pts: ellipse(half(r(7, 12)), half(r(4, 7.5))) }, h: half(r(3, 6)) }) },
];

const shrink = (fp, f) => (fp.type === "circle" ? { ...fp, dia: half(fp.dia * f) }
  : fp.type === "rect" ? { ...fp, w: half(fp.w * f), d: half(fp.d * f) }
  : { ...fp, pts: fp.pts.map((p) => ({ x: p.x * f, y: p.y * f })) });

// `count` pots that each fit this kiln on their own (shrunk if a random one was too big)
export function randomPots(count, kiln, seed, { gap = 0.6, headroom = 1 } = {}) {
  const rand = seededRandom(seed);
  const r = (lo, hi) => lo + rand() * (hi - lo);
  const total = POT_KINDS.reduce((n, k) => n + k.weight, 0);
  const maxH = kiln.height - IN - SHELF_T - headroom; // one shelf on its risers, with headroom
  const pots = [];
  for (let i = 0; i < count; i++) {
    let pick = rand() * total, kind = POT_KINDS[0];
    for (const k of POT_KINDS) { if ((pick -= k.weight) < 0) { kind = k; break; } }
    let { footprint, h } = kind.make(r);
    h = Math.min(h, half(maxH));
    const pot = { id: `p${i + 1}`, label: `#${i + 1}`, kind: kind.kind, color: kind.color, footprint, h };
    for (let t = 0; t < 12 && !packSequence([pot], kiln, gap, [], null); t++) pot.footprint = footprint = shrink(footprint, 0.85);
    pots.push(pot);
  }
  return pots;
}

export const newSeed = () => Math.floor(Math.random() * 900000) + 100000;
