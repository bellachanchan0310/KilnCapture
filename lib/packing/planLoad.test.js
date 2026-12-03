import { describe, expect, it } from "vitest";
import { SHELF_T, WALL_CLEAR } from "@/lib/constants";
import { layerAllPots, planLoad } from "@/lib/packing/planLoad";

const roundKiln = { id: "k", shape: "round", dia: 45, height: 45 };
const settings = { gap: 0.6, headroom: 1, halfShelves: false };
const mug = (i, h = 11) => ({ id: "m" + i, footprint: { type: "circle", dia: 9 }, h });
const placed = (r) => r.layers.flatMap(layerAllPots);

describe("planLoad", () => {
  it("places every pot when they fit", () => {
    const pots = Array.from({ length: 8 }, (_, i) => mug(i));
    const r = planLoad(pots, roundKiln, settings);
    expect(placed(r)).toHaveLength(8);
    expect(r.unplaceable).toHaveLength(0);
    expect(r.overflow).toHaveLength(0);
    expect(r.usedHeight).toBeLessThanOrEqual(roundKiln.height);
  });

  it("reports pots too large for the kiln as unplaceable", () => {
    const r = planLoad([mug(1), { id: "big", footprint: { type: "circle", dia: 60 }, h: 10 }], roundKiln, settings);
    expect(r.unplaceable.map((p) => p.id)).toEqual(["big"]);
  });

  it("keeps pots 1 inch from the wall and apart by the gap", () => {
    const pots = Array.from({ length: 12 }, (_, i) => mug(i, 8));
    const r = planLoad(pots, roundKiln, settings);
    const R = roundKiln.dia / 2;
    for (const layer of r.layers) {
      const ps = layer.pots.map((p, i) => ({ ...layer.placements[i], r: p.footprint.dia / 2 }));
      for (const p of ps) expect(Math.hypot(p.x - R, p.y - R) + p.r).toBeLessThanOrEqual(R - WALL_CLEAR + 1e-6);
      for (let i = 0; i < ps.length; i++)
        for (let j = i + 1; j < ps.length; j++)
          expect(Math.hypot(ps[i].x - ps[j].x, ps[i].y - ps[j].y) - ps[i].r - ps[j].r).toBeGreaterThanOrEqual(settings.gap - 1e-6);
    }
  });

  it("stacks onto more shelves when one is not enough, and overflows past the kiln height", () => {
    const pots = Array.from({ length: 60 }, (_, i) => mug(i, 15));
    const r = planLoad(pots, roundKiln, settings);
    expect(r.layers.length).toBeGreaterThan(1);
    expect(r.usedHeight).toBeLessThanOrEqual(roundKiln.height + SHELF_T);
    expect(placed(r).length + r.overflow.flatMap(layerAllPots).length).toBe(60);
  });
});
