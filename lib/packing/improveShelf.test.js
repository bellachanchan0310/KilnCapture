import { describe, expect, it } from "vitest";
import { centerPoly } from "@/lib/geometry/polygon";
import { layerAllPots, planSteps } from "@/lib/packing/planLoad";
import { validateLayer } from "@/lib/packing/validate";

const ring = (fn, n = 60) => centerPoly(Array.from({ length: n }, (_, k) => fn((2 * Math.PI * k) / n)));
const bean = { type: "poly", pts: ring((t) => { const r = 6.5 * (1 - 0.28 * Math.max(0, Math.sin(t)) ** 2); return { x: r * Math.cos(t), y: 0.62 * r * Math.sin(t) }; }) };
const peanut = { type: "poly", pts: ring((t) => { const r = 7 * (0.72 + 0.28 * Math.cos(2 * t)); return { x: r * Math.cos(t), y: 0.75 * r * Math.sin(t) }; }) };
const kiln = { id: "k", shape: "round", dia: 44.5, height: 45.7 };
const settings = { gap: 0.6, headroom: 1, halfShelves: false };
const pots = () => [
  ...Array.from({ length: 12 }, (_, i) => ({ id: "b" + i, label: "b" + i, footprint: bean, h: 6 })),
  ...Array.from({ length: 6 }, (_, i) => ({ id: "p" + i, label: "p" + i, footprint: peanut, h: 5 })),
  ...Array.from({ length: 4 }, (_, i) => ({ id: "c" + i, label: "c" + i, footprint: { type: "circle", dia: 9 }, h: 10 })),
];
const optimise = (list, s = settings) => {
  const it = planSteps(list, kiln, s, { effort: 12, progress: {} });
  let r = it.next(); while (!r.done) r = it.next();
  return r.value;
};

describe("optimised plan", () => {
  it("is the same every time (no randomness, no clock)", () => {
    const a = optimise(pots()), b = optimise(pots());
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  }, 120000);

  it("keeps every pot clear of walls, posts and each other", () => {
    for (const s of [settings, { ...settings, halfShelves: true }]) {
      const r = optimise(pots(), s);
      for (const layer of [...r.layers, ...r.overflow]) expect(validateLayer(layer, kiln, s.gap)).toEqual([]);
      const placed = [...r.layers, ...r.overflow].flatMap(layerAllPots).length;
      expect(placed + r.unplaceable.length).toBe(22);
    }
  }, 240000);

  it("sets each shelf's height from its tallest pot", () => {
    const r = optimise(pots());
    for (const layer of r.layers) expect(layer.tallest).toBe(Math.max(...layerAllPots(layer).map((p) => p.h)));
  }, 120000);
});
