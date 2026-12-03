import { describe, expect, it } from "vitest";
import { POST_SIDE, WALL_CLEAR } from "@/lib/constants";
import { depth, inset, intersect, kilnGeom, regionArea, regularPolygon } from "@/lib/kilnGeometry";
import { placedOutline } from "@/lib/kilnScene";
import { PRESET_KILNS } from "@/lib/kilns";
import { layerAllPots, planLoad } from "@/lib/packing/planLoad";
import { validateLayer } from "@/lib/packing/validate";

describe("kiln outlines", () => {
  it("builds a regular polygon with a flat side at the front, measured corner to corner", () => {
    const oct = regularPolygon(20, 20, 20, 8);
    expect(oct.pts).toHaveLength(8);
    for (const p of oct.pts) expect(Math.hypot(p.x - 20, p.y - 20)).toBeCloseTo(20);
    const front = Math.max(...oct.pts.map((p) => p.y));
    expect(oct.pts.filter((p) => Math.abs(p.y - front) < 1e-9)).toHaveLength(2); // a flat edge, not a corner
    expect(depth(oct, 20, 20)).toBeCloseTo(20 * Math.cos(Math.PI / 8)); // centre to a flat side
  });

  it("pulls a polygon in evenly", () => {
    const hex = regularPolygon(0, 0, 10, 6), small = inset(hex, 1);
    expect(depth(small, 0, 0)).toBeCloseTo(depth(hex, 0, 0) - 1);
    for (const p of small.pts) expect(depth(hex, p.x, p.y)).toBeGreaterThan(0.99);
  });

  it("cuts a round shelf by a many-sided wall", () => {
    const wall = regularPolygon(0, 0, 10, 10), shelf = { type: "circle", cx: 0, cy: 0, r: 9.8 };
    const both = intersect(wall, shelf);
    expect(regionArea(both)).toBeLessThan(Math.min(regionArea(wall), regionArea(shelf)));
    for (const p of both.pts) { expect(depth(wall, p.x, p.y)).toBeGreaterThan(-1e-9); expect(depth(shelf, p.x, p.y)).toBeGreaterThan(-1e-6); }
  });
});

// sample a placed pot's outline densely, for a check that doesn't use the planner's own code
const outlineOf = (pot, plc) => {
  const o = placedOutline(pot.footprint, plc);
  if (o.circle) return Array.from({ length: 72 }, (_, k) => ({ x: o.x + o.circle * Math.cos((k * Math.PI) / 36), y: o.y + o.circle * Math.sin((k * Math.PI) / 36) }));
  return o.pts;
};
const groupsOf = (l) => (l.kind === "split" ? [l.tall, l.tier1, l.tier2] : [l]);

describe.each(PRESET_KILNS.map((k) => [k.name, k]))("planning in a %s", (_, kiln) => {
  const g = kilnGeom(kiln);
  const pots = [
    ...Array.from({ length: 14 }, (_, i) => ({ id: "m" + i, label: "Mug", footprint: { type: "circle", dia: 9 }, h: 11 })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: "d" + i, label: "Dish", footprint: { type: "rect", w: 14, d: 9 }, h: 5 })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: "v" + i, label: "Vase", footprint: { type: "circle", dia: 12 }, h: 24 })),
  ];
  const result = planLoad(pots, kiln, { gap: 0.6, headroom: 1, halfShelves: false });

  it("keeps every pot on the shelf and 1 inch from the wall", () => {
    expect(result.layers.length).toBeGreaterThan(0);
    for (const layer of result.layers) {
      expect(validateLayer(layer, kiln, 0.6)).toEqual([]);
      for (const grp of groupsOf(layer)) grp.pots.forEach((pot, i) => {
        for (const p of outlineOf(pot, grp.placements[i])) {
          expect(depth(g.chamber, p.x, p.y)).toBeGreaterThan(WALL_CLEAR - 1e-6);
          expect(depth(g.shelf, p.x, p.y)).toBeGreaterThan(-1e-6);
        }
      });
    }
    expect(result.layers.flatMap(layerAllPots).length + result.unplaceable.length + result.overflow.flatMap(layerAllPots).length).toBe(pots.length);
  });

  it("stands the posts on the shelf", () => {
    for (const post of result.layers[0].posts) {
      const a = (post.angle * Math.PI) / 180, h = POST_SIDE / 2;
      for (const [u, v] of [[h, h], [h, -h], [-h, h], [-h, -h]]) {
        expect(depth(g.shelf, post.x + u * Math.cos(a) - v * Math.sin(a), post.y + u * Math.sin(a) + v * Math.cos(a))).toBeGreaterThan(-1e-6);
      }
    }
  });
});
