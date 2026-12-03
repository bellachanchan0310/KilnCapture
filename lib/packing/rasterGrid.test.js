import { describe, expect, it } from "vitest";
import { placedShape } from "@/lib/packing/exactClearance";
import { makeGrid, potKernel, stampBody, stampShape } from "@/lib/packing/rasterGrid";
import { shapeKey } from "@/lib/packing/shapeKey";

const kiln = { shape: "rect", w: 40, d: 40, height: 40 };
const bean = { type: "poly", pts: Array.from({ length: 48 }, (_, k) => { const t = (2 * Math.PI * k) / 48, r = 6 * (1 - 0.25 * Math.max(0, Math.sin(t)) ** 2); return { x: r * Math.cos(t), y: 0.6 * r * Math.sin(t) }; }) };

describe("stampShape", () => {
  it("marks the same cells as a pot kernel's body", () => {
    for (const [fp, rot] of [[bean, 0], [bean, 37], [{ type: "rect", w: 7, d: 4 }, 90], [{ type: "circle", dia: 9 }, 0]]) {
      const key = shapeKey(fp), cx = 80, cy = 72, x = (cx + 0.5) * 0.25, y = (cy + 0.5) * 0.25;
      const a = makeGrid(kiln, 0.6, [], null), b = makeGrid(kiln, 0.6, [], null);
      stampBody(a, potKernel(fp, rot, 0.6, key).body, cx, cy);
      stampShape(b, placedShape({ footprint: fp }, key, rot, x, y));
      let diff = 0, cells = 0;
      for (let i = 0; i < a.occ.length; i++) { let v = (a.occ[i] ^ b.occ[i]) >>> 0; while (v) { diff += v & 1; v >>>= 1; } }
      for (let i = 0; i < a.occ.length; i++) { let v = a.occ[i] >>> 0; while (v) { cells += v & 1; v >>>= 1; } }
      // cells exactly on the outline can fall either way (resampled outline vs true shape)
      expect(diff / cells).toBeLessThan(0.03);
    }
  });
});
