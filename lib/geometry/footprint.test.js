import { describe, expect, it } from "vitest";
import { describeFp, distToFp, fpArea, fpMaxDim, pointInFp } from "@/lib/geometry/footprint";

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
