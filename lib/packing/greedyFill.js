import { RES, WALL_CLEAR } from "@/lib/constants";
import { fpArea } from "@/lib/geometry/footprint";
import { exactClear, placedShape } from "@/lib/packing/exactClearance";
import { cellOrder, clearance, cloneGrid, contact, fits, makeGrid, potKernel, rotationsFor, stampBody } from "@/lib/packing/rasterGrid";
import { shapeKey } from "@/lib/packing/shapeKey";

// tunables, exported so the benchmark can try variations
export const GREEDY = { perAngle: 6, window: 6, distW: 0.35, rotStep: 0, origins: 4 };
// Place one pot; returns {x, y, rot} in cm (its centre) or null. Marks the grid on success.
export function placeOne(grid, pot, gap, origin) {
  const order = cellOrder(grid.gw, grid.gd, origin.x, origin.y);
  const key = shapeKey(pot.footprint);
  const rots = GREEDY.rotStep && pot.footprint.type === "poly" ? Array.from({ length: Math.round(360 / GREEDY.rotStep) }, (_, i) => i * GREEDY.rotStep) : rotationsFor(pot.footprint);
  const kernels = rots.map((rot) => ({ rot, k: potKernel(pot.footprint, rot, gap, key) }));
  // only cells with enough free room around them can hold this pot's centre
  const need = Math.min(...kernels.map((x) => x.k.rIn)) * 0.95;
  const dt = clearance(grid);
  const cand = [];
  for (let i = 0; i < order.length; i++) if (dt[order[i]] >= need) cand.push(order[i]);
  let best = null;
  for (const { rot, k } of kernels) {
    let found = 0, firstDist = -1;
    for (let i = 0; i < cand.length && found < GREEDY.perAngle; i++) {
      const cell = cand[i], cx = cell % grid.gw, cy = (cell - cx) / grid.gw;
      if (dt[cell] < k.rIn * 0.95 || !fits(grid, k.test, cx, cy)) continue;
      const dist = Math.sqrt((cx - origin.x) ** 2 + (cy - origin.y) ** 2);
      if (firstDist >= 0 && dist > firstDist + GREEDY.window / RES) break; // stay near the packing front
      // the grid is generous; confirm the spot with exact geometry
      const x = (cx + 0.5) * RES, y = (cy + 0.5) * RES;
      const S = placedShape(pot, key, rot, x, y);
      if (!exactClear(grid, S)) continue;
      if (firstDist < 0) firstDist = dist;
      found++;
      // snug spots score high: touching cells, a little pull towards the fill origin
      const score = contact(grid, k.ring, cx, cy) - GREEDY.distW * dist;
      if (!best || score > best.score) best = { score, cx, cy, rot, k, S };
    }
  }
  if (!best) return null;
  stampBody(grid, best.k.body, best.cx, best.cy);
  grid.placed.push(best.S);
  return { x: best.S.x, y: best.S.y, rot: best.rot };
}

// fill origins to try: back edge, front edge, a side, a corner. Each wins on some loads
// (testing: beans favour an edge, slabs a corner); filling from the middle never won.
function fillOrigins(grid, region) {
  const y0 = region ? region.min : 0, y1 = region ? region.max : grid.gd - 1, xm = grid.gw / 2, ym = (y0 + y1) / 2;
  const base = [{ x: xm, y: y1 }, { x: xm, y: y0 }, { x: 0, y: ym }, { x: 0, y: y0 }];
  if (GREEDY.origins <= 4) return base.slice(0, GREEDY.origins);
  return [...base, { x: grid.gw - 1, y: ym }, { x: grid.gw - 1, y: y1 }, { x: 0, y: y1 }, { x: grid.gw - 1, y: y0 }];
}

// Pack a whole set (largest first); null if any pot fails in every fill direction.
const singleFitCache = new Map();
export function packSequence(pots, kiln, gap, postCircles, region) {
  // quick no: the pots' own area already exceeds the floor inside the 1" wall margin
  const W = kiln.shape === "round" ? kiln.dia : kiln.w, D = kiln.shape === "round" ? kiln.dia : kiln.d;
  const usable = kiln.shape === "round" ? Math.PI * (W / 2 - WALL_CLEAR) ** 2 : (W - 2 * WALL_CLEAR) * (D - 2 * WALL_CLEAR);
  let need = 0;
  for (const p of pots) need += fpArea(p.footprint);
  if (need > usable * (region ? (region.max - region.min + 1) / Math.round(D / RES) : 1)) return null;
  // one pot on an empty shelf: same answer for every copy of a shape
  const solo = pots.length === 1 && !postCircles.length && !region;
  const soloKey = solo && `${shapeKey(pots[0].footprint)}|${kiln.shape}|${W}|${D}|${gap}`;
  if (solo && singleFitCache.has(soloKey)) return singleFitCache.get(soloKey);
  const result = packSequenceRun(pots, kiln, gap, postCircles, region);
  if (solo) singleFitCache.set(soloKey, result);
  return result;
}
function packSequenceRun(pots, kiln, gap, postCircles, region) {
  const base = makeGrid(kiln, gap, postCircles, region);
  const order = pots.map((_, i) => i).sort((a, b) => fpArea(pots[b].footprint) - fpArea(pots[a].footprint));
  for (const origin of fillOrigins(base, region)) {
    const grid = cloneGrid(base);
    const placements = new Array(pots.length).fill(null);
    let ok = true;
    for (const idx of order) {
      const plc = placeOne(grid, pots[idx], gap, origin);
      if (!plc) { ok = false; break; }
      placements[idx] = plc;
    }
    if (ok) return placements;
  }
  return null;
}

// Fill a shelf with as many pots as fit, in the given (height-sorted) order; keeps the best fill direction.
export function greedyFill(remaining, kiln, gap, postCircles, region, startGrid) {
  const base = startGrid || makeGrid(kiln, gap, postCircles, region);
  let best = null;
  for (const origin of fillOrigins(base, region)) {
    const grid = cloneGrid(base);
    const pots = [], placements = [], rest = [];
    for (const p of remaining) {
      const plc = placeOne(grid, p, gap, origin);
      if (plc) { pots.push(p); placements.push(plc); } else rest.push(p);
    }
    const area = pots.reduce((t, p) => t + fpArea(p.footprint), 0);
    if (!best || pots.length > best.pots.length || (pots.length === best.pots.length && area > best.area)) best = { pots, placements, rest, area };
    if (!rest.length) break; // everything fitted: no need to try other directions
  }
  return { pots: best.pots, placements: best.placements, rest: best.rest };
}
