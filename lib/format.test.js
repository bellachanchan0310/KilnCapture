import { describe, expect, it } from "vitest";
import { cmIn, plural, sizeLine } from "@/lib/format";

describe("format", () => {
  it("pluralises", () => {
    expect(plural(1, "pot")).toBe("1 pot");
    expect(plural(3, "shelf", "shelves")).toBe("3 shelves");
  });
  it("shows cm and inches", () => {
    expect(cmIn(2.54)).toBe("2.5 cm · 1.0″");
  });
  it("describes a pot's size", () => {
    expect(sizeLine({ footprint: { type: "circle", dia: 9 }, h: 11 })).toBe("⌀ 9 · 11 cm tall");
  });
});
