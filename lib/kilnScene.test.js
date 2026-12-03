import { describe, expect, it } from "vitest";
import { IN, SHELF_T } from "@/lib/constants";
import { buildKilnScene, placedOutline } from "@/lib/kilnScene";
import { planLoad } from "@/lib/packing/planLoad";

const kiln = { id: "k", shape: "round", dia: 45, height: 60 };
const mug = (i, h) => ({ id: "m" + i, footprint: { type: "circle", dia: 9 }, h });

describe("buildKilnScene", () => {
  const pots = Array.from({ length: 40 }, (_, i) => mug(i, 12));
  const result = planLoad(pots, kiln, { gap: 0.6, headroom: 1, halfShelves: false });
  const scene = buildKilnScene(result, kiln, 1);

  it("stacks shelves on risers, each above the last shelf's band", () => {
    expect(scene.levels.length).toBe(result.layers.length);
    expect(scene.levels[0].z).toBeCloseTo(IN);
    for (let i = 1; i < scene.levels.length; i++) {
      const prev = scene.levels[i - 1];
      expect(scene.levels[i].z).toBeCloseTo(prev.top + prev.band);
    }
    expect(scene.stackTop).toBeCloseTo(result.usedHeight);
  });

  it("stands pots on their shelf and posts up to the next one", () => {
    for (const l of scene.levels) {
      expect(l.top).toBeCloseTo(l.z + SHELF_T);
      for (const p of l.pots) expect(p.z).toBeCloseTo(l.top);
    }
    const last = scene.levels.at(-1);
    expect(last.posts).toHaveLength(0);
    if (scene.levels.length > 1) {
      const first = scene.levels[0];
      for (const p of first.posts) expect(p.z + p.h).toBeCloseTo(scene.levels[1].z);
    }
  });
});

describe("placedOutline", () => {
  it("rotates and moves a footprint into plan coordinates", () => {
    const { pts } = placedOutline({ type: "rect", w: 4, d: 2 }, { x: 10, y: 20, rot: 90 });
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(4);
    expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(10);
  });
});

describe("buildKilnScene with half shelves", () => {
  it("puts the half shelf above the lower tier and the upper tier on it", () => {
    const pots = [
      ...Array.from({ length: 4 }, (_, i) => ({ id: "v" + i, footprint: { type: "circle", dia: 10 }, h: 30 })),
      ...Array.from({ length: 40 }, (_, i) => ({ id: "c" + i, footprint: { type: "circle", dia: 8 }, h: 12 })),
    ];
    const kiln = { id: "k", shape: "round", dia: 50, height: 60 };
    const result = planLoad(pots, kiln, { gap: 0.6, headroom: 1, halfShelves: true });
    const level = buildKilnScene(result, kiln, 1).levels.find((l) => l.half);
    expect(level).toBeTruthy();
    expect(level.half.z).toBeCloseTo(level.top + 12 + 1);
    const onHalf = level.pots.filter((p) => p.z > level.top);
    expect(onHalf.length).toBeGreaterThan(0);
    for (const p of onHalf) expect(p.z).toBeCloseTo(level.half.z + SHELF_T);
    for (const p of level.half.posts) expect(p.z + p.h).toBeCloseTo(level.half.z);
  });
});
