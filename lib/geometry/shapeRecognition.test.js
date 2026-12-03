import { describe, expect, it } from "vitest";
import { recognizeShape } from "@/lib/geometry/shapeRecognition";

const ring = (fn, n = 120) => Array.from({ length: n }, (_, k) => fn((2 * Math.PI * k) / n));

describe("recognizeShape", () => {
  it("recognises a hand-drawn circle", () => {
    const r = recognizeShape(ring((t) => ({ x: 100 + 50 * Math.cos(t), y: 100 + 50 * Math.sin(t) })));
    expect(r.recommended).toBe("circle");
    const fp = r.options.find((o) => o.kind === "circle").toFp(0.1);
    expect(fp.type).toBe("circle");
    expect(fp.dia).toBeCloseTo(10, 0);
  });
  it("recognises an oval", () => {
    expect(recognizeShape(ring((t) => ({ x: 100 + 90 * Math.cos(t), y: 100 + 40 * Math.sin(t) }))).recommended).toBe("oval");
  });
  it("recognises a rectangle", () => {
    const r = recognizeShape(ring((t) => {
      const s = Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t)));
      return { x: 100 + (80 * Math.cos(t)) / s, y: 100 + (40 * Math.sin(t)) / s };
    }));
    expect(r.recommended).toBe("rect");
  });
  it("keeps a waisted (non-convex) shape free-form", () => {
    const r = recognizeShape(ring((t) => { const rr = 50 + 25 * Math.cos(2 * t); return { x: 100 + rr * Math.cos(t), y: 100 + rr * 0.6 * Math.sin(t) }; }));
    expect(r.recommended).toBe("smooth");
  });
});
