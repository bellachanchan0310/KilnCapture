/* The shelves a user owns for one kiln, and what they mean for the plan.

   A shelf type: { id, kind: "full" | "half", shape: "round" | "poly" | "rect", dia, sides, w, d, qty }
   Round and many-sided shelves are measured across (corner to corner for many-sided, as makers
   quote them); a half shelf is half of that outline. Rectangular shelves are w x d; two
   rectangular half shelves sit side by side along their long edges.

   With shelves listed, the plan
     - stands every pot on the smallest shelf in the list (so it works on whichever shelf is used),
     - uses a full shelf or two half shelves per level, and no more levels than the shelves allow,
     - uses half shelves for split levels (tall pots on one half, two tiers of short pots on the
       other) only when there is a half shelf to spare.
   With none listed it plans as before: as many full shelves as the height allows. */

import { IN } from "@/lib/constants";
import { outlineOf, regionArea } from "@/lib/kilnGeometry";

const SIDES = { 6: "6-sided", 7: "7-sided", 8: "8-sided", 9: "9-sided", 10: "10-sided", 12: "12-sided" };
const round05 = (x) => Math.round(x * 2) / 2;
const inches = (cm) => `${+(cm / IN).toFixed(1)}″`;

// what one level of this shelf type covers: a half shelf counts as the whole outline it makes up
export function levelOutline(s) {
  if (s.shape !== "rect") return { shape: s.shape, dia: s.dia, sides: s.sides };
  if (s.kind !== "half") return { shape: "rect", w: s.w, d: s.d };
  return { shape: "rect", w: 2 * Math.min(s.w, s.d), d: Math.max(s.w, s.d) };
}

const validShelf = (s) => s.qty > 0 && (s.shape === "rect" ? s.w > 0 && s.d > 0 : s.dia > 0);

// The shelf most likely to fit this kiln: the maker's own where we know it, otherwise one a
// little smaller than the chamber (about 1" less across).
export function suggestedShelf(kiln) {
  if (kiln.shelf) return { kind: kiln.shelf.kind || "full", shape: kiln.shelf.shape, dia: kiln.shelf.dia, sides: kiln.shelf.sides, w: kiln.shelf.w, d: kiln.shelf.d };
  if (kiln.shape === "rect") return { kind: "full", shape: "rect", w: round05(kiln.w - IN), d: round05(kiln.d - IN) };
  return { kind: "full", shape: kiln.shape, sides: kiln.sides, dia: round05(kiln.dia - IN) };
}

// "Half shelf · 10-sided · 55.9 cm (22″) across" style label
export function shelfLabel(s) {
  const kind = s.kind === "half" ? "Half shelf" : "Full shelf";
  if (s.shape === "rect") return `${kind} · ${+s.w.toFixed(1)} × ${+s.d.toFixed(1)} cm (${inches(s.w)} × ${inches(s.d)})`;
  const shape = s.shape === "poly" ? SIDES[s.sides] ?? `${s.sides}-sided` : "round";
  return `${kind} · ${shape} · ${+s.dia.toFixed(1)} cm (${inches(s.dia)}) across`;
}

// { full, half } shelf counts, or null when the user hasn't listed any
export function shelfBudget(shelves) {
  const list = (shelves || []).filter(validShelf);
  if (!list.length) return null;
  const count = (kind) => list.filter((s) => s.kind === kind).reduce((n, s) => n + s.qty, 0);
  return { full: count("full"), half: count("half") };
}

// how many levels the shelves make (two halves make one)
export const levelsFrom = (b) => (b ? b.full + Math.floor(b.half / 2) : Infinity);

// The kiln as the planner should see it: standing on the smallest of the user's shelves.
export function planningKiln(kiln) {
  const list = (kiln.shelves || []).filter(validShelf);
  if (!list.length) return kiln;
  let best = null, bestArea = Infinity;
  for (const s of list) {
    const o = levelOutline(s);
    const a = regionArea(outlineOf(o, 0, 0));
    if (a < bestArea) { bestArea = a; best = o; }
  }
  return { ...kiln, shelf: best };
}

// Settings the planner needs from the shelves: the count, and whether split levels are possible.
export function shelfSettings(kiln) {
  const budget = shelfBudget(kiln.shelves);
  return { shelves: budget, halfShelves: !!budget && budget.half >= 1 && (budget.full >= 1 || budget.half >= 3) };
}
