import { describe, expect, it } from "vitest";
import { randomPots } from "@/lib/challenge/randomPots";
import { kilnFullness } from "@/lib/fullness";
import { libraryKiln } from "@/lib/kilnLibrary";
import { planLoad } from "@/lib/packing/planLoad";

const settings = { gap: 0.6, headroom: 1, halfShelves: false, shelves: null };
const kiln = libraryKiln("km818");

describe("kiln fullness", () => {
  it("warns for a few pots and not for a big load", () => {
    const few = kilnFullness(planLoad(randomPots(4, kiln, 11, settings), kiln, settings), kiln);
    const many = kilnFullness(planLoad(randomPots(90, kiln, 11, settings), kiln, settings), kiln);
    expect(few.level).toBe("warn");
    expect(few.morePots).toBeGreaterThan(4);
    expect(many.fullness).toBeGreaterThan(few.fullness);
    expect(many.level).not.toBe("warn");
    expect(many.fullness).toBeLessThanOrEqual(1);
  });
  it("is null with nothing planned", () => {
    expect(kilnFullness(null, kiln)).toBeNull();
  });
});
