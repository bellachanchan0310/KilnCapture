import { describe, expect, it } from "vitest";
import { kilnGeom } from "@/lib/kilnGeometry";
import { FRONT_LOADERS, KILN_LIBRARY, TOP_LOADERS } from "@/lib/kilnLibrary";
import { layerAllPots, planLoad } from "@/lib/packing/planLoad";
import { validateLayer } from "@/lib/packing/validate";
import { levelsFrom, planningKiln, shelfBudget, shelfSettings, suggestedShelf } from "@/lib/shelves";

describe("the kiln library", () => {
  it("has 25 top loaders and 25 front loaders, each with a usable floor plan", () => {
    expect(TOP_LOADERS).toHaveLength(25);
    expect(FRONT_LOADERS).toHaveLength(25);
    expect(new Set(KILN_LIBRARY.map((k) => k.id)).size).toBe(50);
    for (const k of KILN_LIBRARY) {
      expect(k.height).toBeGreaterThan(20);
      expect(k.loading === "front" ? k.shape === "rect" : k.shape !== "rect").toBe(true);
      const g = kilnGeom(k);
      expect(g.usableArea).toBeGreaterThan(300);
      expect(g.usableArea).toBeLessThan(g.shelfArea + 1e-6);
      expect(k.thermocouples?.note).toBeTruthy();
      expect(k.maxC).toBeGreaterThan(1200);
    }
  });
});

const cyl = (i, dia, h) => ({ id: "p" + i, h, footprint: { type: "circle", dia } });
const settings = { gap: 0.6, headroom: 1 };
const potsOf = (r) => r.layers.flatMap(layerAllPots).length;

describe("the user's shelves", () => {
  const n100 = KILN_LIBRARY.find((k) => k.id === "n100");
  const km1027 = KILN_LIBRARY.find((k) => k.id === "km1027");

  it("counts levels: a full shelf or two halves each", () => {
    expect(shelfBudget([])).toBeNull();
    const b = shelfBudget([{ kind: "full", shape: "round", dia: 40, qty: 2 }, { kind: "half", shape: "round", dia: 40, qty: 5 }, { kind: "full", shape: "round", dia: 40, qty: 0 }]);
    expect(b).toEqual({ full: 2, half: 5 });
    expect(levelsFrom(b)).toBe(4);
  });

  it("suggests the maker's shelf where known, otherwise one a little smaller than the chamber", () => {
    expect(suggestedShelf(km1027)).toMatchObject({ kind: "half", shape: "poly", sides: 10 });
    const s = suggestedShelf(n100);
    expect(s).toMatchObject({ shape: "rect", kind: "full" });
    expect(s.w).toBeLessThan(n100.w);
  });

  it("plans on the smallest shelf listed, and pots stay on it", () => {
    const kiln = { ...n100, shelves: [{ kind: "full", shape: "rect", w: 30, d: 30, qty: 3 }, { kind: "full", shape: "rect", w: 36, d: 50, qty: 3 }] };
    const pk = planningKiln(kiln);
    expect(pk.shelf).toEqual({ shape: "rect", w: 30, d: 30 });
    expect(kilnGeom(pk).shelfArea).toBeCloseTo(900);
    const pots = Array.from({ length: 12 }, (_, i) => cyl(i, 8, 6));
    const r = planLoad(pots, pk, { ...settings, ...shelfSettings(kiln) });
    for (const l of r.layers) expect(validateLayer(l, pk, 0.6)).toEqual([]);
  });

  it("never uses more levels than the shelves make, and says why the rest is left out", () => {
    const pots = Array.from({ length: 60 }, (_, i) => cyl(i, 10, 5));
    const free = planLoad(pots, km1027, { ...settings, halfShelves: false });
    expect(free.layers.length).toBeGreaterThan(2);
    const kiln = { ...km1027, shelves: [{ kind: "half", shape: "poly", sides: 10, dia: 55.9, qty: 4 }] };
    const r = planLoad(pots, planningKiln(kiln), { ...settings, ...shelfSettings(kiln) });
    expect(r.layers).toHaveLength(2);
    expect(r.layers.every((l) => l.shelfUse === "halves")).toBe(true);
    expect(r.overflow.length).toBeGreaterThan(0);
    expect(r.overflow.some((l) => l.overflowReason === "shelves")).toBe(true);
    expect(potsOf(r) + r.overflow.flatMap(layerAllPots).length).toBe(60);
  });

  it("only splits a level when there is a half shelf to spare", () => {
    expect(shelfSettings({ shelves: [{ kind: "full", shape: "round", dia: 40, qty: 4 }] }).halfShelves).toBe(false);
    expect(shelfSettings({ shelves: [{ kind: "half", shape: "round", dia: 40, qty: 2 }] }).halfShelves).toBe(false);
    expect(shelfSettings({ shelves: [{ kind: "half", shape: "round", dia: 40, qty: 3 }] }).halfShelves).toBe(true);
    expect(shelfSettings({ shelves: [] })).toEqual({ shelves: null, halfShelves: false });
  });
});
