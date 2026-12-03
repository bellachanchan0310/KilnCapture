import { cmIn } from "@/lib/format";

const SIDES = { 6: "6-sided", 7: "7-sided", 8: "8-sided", 9: "9-sided", 10: "10-sided", 12: "12-sided" };

// "8-sided · 44.5 cm · 17.5″ across · height …" style one-liner for a kiln's interior
export const kilnSize = (k) => {
  const plan = k.shape === "rect" ? `${k.w} × ${k.d} cm`
    : k.shape === "poly" ? `${SIDES[k.sides] ?? `${k.sides}-sided`} · ${cmIn(k.dia)} across`
    : `round · ⌀ ${cmIn(k.dia)}`;
  return `${plan} · height ${cmIn(k.height)}`;
};
