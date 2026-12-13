import { describe, expect, it } from "vitest";
import { removeStaged, stage, stagedCount, updateStaged } from "@/lib/staging";

const mug = { footprint: { type: "circle", dia: 9 }, h: 10 };

describe("pots waiting for review", () => {
  it("groups identical pots into one entry with a count", () => {
    let list = stage([], [mug, mug], "type");
    list = stage(list, [{ ...mug, count: 10 }], "type");
    expect(list).toHaveLength(1);
    expect(list[0].count).toBe(12);
    expect(stagedCount(list)).toBe(12);
  });
  it("keeps different pots, named pots and photographed pots apart", () => {
    const list = stage([], [mug, { ...mug, h: 12 }, { ...mug, name: "Jo's mug" }, { ...mug, photo: "data:x" }, { ...mug, photo: "data:x" }]);
    expect(list).toHaveLength(5);
  });
  it("edits and removes entries", () => {
    let list = stage([], [mug, { footprint: { type: "rect", w: 20, d: 10 }, h: 3 }]);
    list = updateStaged(list, list[0].id, { h: 11, count: 3 });
    expect(list[0]).toMatchObject({ h: 11, count: 3 });
    list = updateStaged(list, list[0].id, { count: 0 });
    expect(list[0].count).toBe(1); // at least one; removing is its own action
    list = removeStaged(list, list[1].id);
    expect(stagedCount(list)).toBe(1);
  });
});
