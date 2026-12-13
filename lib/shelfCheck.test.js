import { describe, expect, it } from "vitest";
import { libraryKiln } from "@/lib/kilnLibrary";
import { currentLayout, photoToPlan, potsFromPhoto, rearranged } from "@/lib/shelfCheck";
import { kilnGeom } from "@/lib/kilnGeometry";
import { fromUnit, makeOutline, outlineFromCircle } from "@/lib/vision/kilnOutline";

const kiln = libraryKiln("km818");
const outline = outlineFromCircle(300, 360, 280, 0.25, 8);
const pxPerCm = 280 / (kiln.dia / 2);
// a circle of `dia` cm drawn in the photo at plan position (x, y)
const fromPlan = (x, y) => { const g = kilnGeom(kiln); return fromUnit(outline, { x: (x - g.cx) / (kiln.dia / 2), y: (y - g.cy) / (kiln.dia / 2) }); };
const circle = (x, y, dia) => {
  const o = fromPlan(x, y), r = (dia / 2) * pxPerCm;
  return { pts: Array.from({ length: 60 }, (_, i) => ({ x: o.x + r * Math.cos((i * Math.PI) / 30), y: o.y + r * Math.sin((i * Math.PI) / 30) })) };
};

describe("shelf photo check", () => {
  it("undoes perspective: a tilted view of the plan maps back onto it", () => {
    const tilted = makeOutline([{ x: 560, y: 380 }, { x: 310, y: 560 }, { x: 60, y: 380 }, { x: 320, y: 170 }], 8);
    const g = kilnGeom(kiln), toPlan = photoToPlan(kiln, tilted);
    const p = toPlan(fromUnit(tilted, { x: (5 - g.cx) / (kiln.dia / 2), y: (30 - g.cy) / (kiln.dia / 2) }));
    expect(p.x).toBeCloseTo(5, 6);
    expect(p.y).toBeCloseTo(30, 6);
    // the four handles land on the plan's outline: straight right of the middle, at the wall
    const right = toPlan({ x: 560, y: 380 });
    expect(right.y).toBeCloseTo(g.cy, 6);
    expect(right.x - g.cx).toBeCloseTo((kiln.dia / 2) * Math.cos(Math.PI / 8), 6);
  });

  it("maps photo pixels back onto the kiln plan", () => {
    const toPlan = photoToPlan(kiln, outline), p = toPlan(fromPlan(12, 30));
    expect(p.x).toBeCloseTo(12, 6);
    expect(p.y).toBeCloseTo(30, 6);
  });

  const g = kilnGeom(kiln);
  // four 12 cm bowls spread out in a row, and two overlapping
  const regions = [[-11, 0], [0, -11], [11, 0], [0, 11]].map(([dx, dy]) => circle(g.cx + dx, g.cy + dy, 12));
  regions.push(circle(g.cx - 2, g.cy, 8));

  it("reads sizes and positions, and flags pots that are too close", () => {
    const pots = potsFromPhoto(regions, kiln, outline);
    expect(pots[0].footprint.type).toBe("circle");
    expect(pots[0].footprint.dia).toBeCloseTo(12, 0);
    expect(pots[1].at.y).toBeCloseTo(g.cy - 11, 0);
    const cur = currentLayout(pots, kiln, 0.6);
    // the 8 cm pot overlaps the left bowl: both are flagged, the others are fine
    expect([...cur.bad.keys()].sort()).toEqual(["photo-0", "photo-4"]);
    expect(cur.bad.get("photo-4")).toBe("touches #1");
  });

  it("corrects sizes from one pot of known size, keeping positions", () => {
    const pots = potsFromPhoto(regions, kiln, outline, 0.9);
    expect(pots[0].footprint.dia).toBeCloseTo(10.8, 0);
    expect(pots[0].across).toBeCloseTo(10.8, 0);
    expect(pots[1].at.y).toBeCloseTo(g.cy - 11, 0);
  });

  it("rearranges them and finds room for more", () => {
    // two 10 cm bowls on opposite sides: the middle is wasted
    const pots = potsFromPhoto([circle(g.cx - 11, g.cy, 10), circle(g.cx + 11, g.cy, 10)], kiln, outline);
    const r = rearranged(pots, kiln, 0.6);
    expect(r.placedOwn).toBe(2);
    expect(r.extra).toBeGreaterThanOrEqual(3);
    expect(r.layer.pots.filter((p) => p.ghost)).toHaveLength(r.extra);
    expect(r.coverage).toBeGreaterThan(currentLayout(pots, kiln, 0.6).coverage);
  });
});
