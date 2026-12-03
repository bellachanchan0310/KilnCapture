// Realistic irregular pot footprints (cm, centred), generated deterministically.
import { centerPoly } from "@/lib/geometry/polygon";

const N = 72;
const polar = (rf, sx = 1, sy = 1, rot = 0) => {
  const c = Math.cos(rot), s = Math.sin(rot), pts = [];
  for (let k = 0; k < N; k++) {
    const t = (2 * Math.PI * k) / N, r = rf(t), x = r * Math.cos(t) * sx, y = r * Math.sin(t) * sy;
    pts.push({ x: x * c - y * s, y: x * s + y * c });
  }
  return pts;
};
const poly = (pts) => { const p = centerPoly(pts); return { type: "poly", pts: p, basePts: p, scale: 100 }; };
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

export const SHAPES = {
  // kidney / bean dish: an ellipse with one side pushed in
  bean: (L = 13) => poly(polar((t) => (L / 2) * (1 - 0.28 * Math.max(0, Math.sin(t)) ** 2), 1, 0.62)),
  // peanut / figure-8 dish with a waist
  peanut: (L = 14) => poly(polar((t) => (L / 2) * (0.72 + 0.28 * Math.cos(2 * t)), 1, 0.75)),
  // teardrop / spoon rest
  teardrop: (L = 12) => poly(polar((t) => (L / 2) * (0.62 + 0.38 * Math.cos(t)) ** 0.9, 1, 0.8)),
  // L-shaped slab piece with rounded-ish corners
  slabL: (L = 14) => {
    const a = L, b = L * 0.45;
    return poly([{ x: 0, y: 0 }, { x: a, y: 0 }, { x: a, y: b }, { x: b, y: b }, { x: b, y: a * 0.8 }, { x: 0, y: a * 0.8 }]);
  },
  // leaf / almond plate
  leaf: (L = 15) => poly(polar((t) => (L / 2) * Math.abs(Math.cos(t)) ** 0.25 * (0.55 + 0.45 * Math.abs(Math.cos(t))), 1, 0.55)),
  // rounded triangle
  triangle: (L = 12) => poly(polar((t) => (L / 2) * (0.78 + 0.22 * Math.cos(3 * t)))),
  // hand-built organic blob with a few random harmonics
  blob: (L = 12, seed = 3) => {
    const r = seeded(seed), h = [1, 2, 3, 4].map((k) => [((r() - 0.5) * 0.3) / k, r() * 6.28]);
    return poly(polar((t) => (L / 2) * (1 + h.reduce((s, [a, p], i) => s + a * Math.cos((i + 2) * t + p), 0)), 1, 0.85));
  },
};
