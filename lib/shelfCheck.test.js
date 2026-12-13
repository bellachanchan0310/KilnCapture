import { describe, expect, it } from "vitest";
import { libraryKiln } from "@/lib/kilnLibrary";
import { currentLayout, photoToPlan, potsFromPhoto, rearranged } from "@/lib/shelfCheck";
import { kilnGeom } from "@/lib/kilnGeometry";

const kiln = libraryKiln("km818");
const outline = { cx: 300, cy: 360, R: 280, rot: 0.25 };
const pxPerCm = 280 / (kiln.dia / 2);
// a circle of `dia` cm drawn in the photo at plan position (x, y)
const fromPlan = (x, y) => {
  const g = kilnGeom(kiln), c = Math.cos(outline.rot), s = Math.sin(outline.rot);
  const dx = (x - g.cx) * pxPerCm, dy = (y - g.cy) * pxPerCm;
  return { x: outline.cx + dx * c - dy * s, y: outline.cy + dx * s + dy * c };
};
const circle = (x, y, dia) => {
  const o = fromPlan(x, y), r = (dia / 2) * pxPerCm;
  return { pts: Array.from({ length: 60 }, (_, i) => ({ x: o.x + r * Math.cos((i * Math.PI) / 30), y: o.y + r * Math.sin((i * Math.PI) / 30) })) };
};

describe("shelf photo check", () => {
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
