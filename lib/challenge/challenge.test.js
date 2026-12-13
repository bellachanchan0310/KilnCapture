import { describe, expect, it } from "vitest";
import { randomPots } from "@/lib/challenge/randomPots";
import { scoreLayout } from "@/lib/challenge/score";
import { libraryKiln } from "@/lib/kilnLibrary";
import { layerAllPots, planLoad } from "@/lib/packing/planLoad";
import { packSequence } from "@/lib/packing/greedyFill";

const settings = { gap: 0.6, headroom: 1, halfShelves: false, shelves: null };
const kiln = libraryKiln("km818");

describe("challenge pots", () => {
  it("are the same for the same code, and each fits the kiln", () => {
    const a = randomPots(30, kiln, 777, settings), b = randomPots(30, kiln, 777, settings), c = randomPots(30, kiln, 778, settings);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    for (const p of a) { expect(packSequence([p], kiln, 0.6, [], null)).toBeTruthy(); expect(p.h).toBeLessThan(kiln.height); }
  });
});

describe("scoring a person's layout", () => {
  const pots = randomPots(12, kiln, 4242, settings);
  const byId = Object.fromEntries(pots.map((p) => [p.id, p]));

  it("scores the algorithm's own plan the same way the algorithm does", () => {
    const plan = planLoad(pots, kiln, settings);
    const shelves = plan.layers.map((l) => ({ items: l.pots.map((p, i) => ({ id: p.id, ...l.placements[i] })) }));
    const s = scoreLayout(shelves, byId, kiln, settings);
    expect(s.problems).toBe(0);
    expect(s.fired).toBe(plan.layers.flatMap(layerAllPots).length);
    expect(s.shelvesUsed).toBe(plan.layers.length);
    expect(s.usedHeight).toBeCloseTo(plan.usedHeight);
  });

  it("does not count overlapping pots or pots off the shelf", () => {
    const [a, b] = pots;
    const s = scoreLayout([{ items: [{ id: a.id, x: 22, y: 22, rot: 0 }, { id: b.id, x: 23, y: 22, rot: 0 }] }, { items: [{ id: pots[2].id, x: 1, y: 1, rot: 0 }] }], byId, kiln, settings);
    expect(s.perShelf[0].bad.get(a.id)).toMatch(/another pot/);
    expect(s.perShelf[1].bad.get(pots[2].id)).toMatch(/wall/);
    expect(s.fired).toBe(0);
    expect(s.perShelf[0].withPosts).toBe(true);
    expect(s.perShelf[1].withPosts).toBe(false);
  });
});
