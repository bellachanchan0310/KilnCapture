import { describe, expect, it } from "vitest";
import { describeFp, distToFp, fpArea, fpMaxDim, longSide, pointInFp, widestSpan } from "@/lib/geometry/footprint";

const square = { type: "poly", pts: [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }] };

describe("footprint geometry", () => {
  it("computes areas", () => {
    expect(fpArea({ type: "circle", dia: 2 })).toBeCloseTo(Math.PI);
    expect(fpArea({ type: "rect", w: 3, d: 4 })).toBe(12);
    expect(fpArea(square)).toBe(4);
  });
  it("computes the widest dimension", () => {
    expect(fpMaxDim({ type: "circle", dia: 9 })).toBe(9);
    expect(fpMaxDim({ type: "rect", w: 3, d: 4 })).toBe(5);
    expect(fpMaxDim(square)).toBeCloseTo(2 * Math.SQRT2);
  });
  it("tests points and distances", () => {
    expect(pointInFp(square, 0.5, 0.5)).toBe(true);
    expect(pointInFp(square, 1.5, 0)).toBe(false);
    expect(distToFp(square, 3, 0)).toBeCloseTo(2);
    expect(distToFp({ type: "circle", dia: 2 }, 0, 0)).toBe(0);
  });
  it("describes footprints", () => {
    expect(describeFp({ type: "circle", dia: 9 })).toBe("⌀ 9.0 cm");
    expect(describeFp({ type: "rect", w: 3, d: 4 })).toBe("3.0 × 4.0 cm");
  });
});

describe("widestSpan", () => {
  it("draws the line longSide measures: a circle's diameter, a rectangle's long side", () => {
    const circle = Array.from({ length: 64 }, (_, i) => ({ x: 50 + 20 * Math.cos((i / 64) * 2 * Math.PI), y: 40 + 20 * Math.sin((i / 64) * 2 * Math.PI) }));
    const c = widestSpan(circle);
    expect(c.length).toBeCloseTo(longSide(circle));
    expect(Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y)).toBeCloseTo(40, 0);
    expect((c.a.x + c.b.x) / 2).toBeCloseTo(50, 0);
    const rect = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 10 }, { x: 0, y: 10 }];
    const r = widestSpan(rect);
    expect(r.length).toBeCloseTo(10);
    expect(Math.abs(r.b.x - r.a.x)).toBeCloseTo(0);
    expect((r.a.x + r.b.x) / 2).toBeCloseTo(2);
  });
});
