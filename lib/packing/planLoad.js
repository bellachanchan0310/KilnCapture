import { BOTTOM_MIN, IN, RES, SHELF_T } from "@/lib/constants";
import { fpArea } from "@/lib/geometry/footprint";
import { kilnGeom } from "@/lib/kilnGeometry";
import { greedyFill, packSequence } from "@/lib/packing/greedyFill";
import { latticeFill } from "@/lib/packing/lattice";
import { halfPostObstacles, postObstacles } from "@/lib/packing/shelfFurniture";
import { compactAndRefill, spreadOut, squeezeIn } from "@/lib/packing/improveShelf";

/* ---------------- Layer planner ---------------- */

export const layerAllPots = (l) =>
  l.kind === "split" ? [...l.tall.pots, ...l.tier1.pots, ...l.tier2.pots] : l.pots;

function buildNormalLayer(remaining, kiln, gap) {
  const fill = greedyFill(remaining, kiln, gap, postObstacles(kiln, gap), null);
  if (!fill.pots.length) return null;
  return {
    kind: "normal", pots: fill.pots, placements: fill.placements, rest: fill.rest,
    posts: postObstacles(kiln, 0), halfPosts: [],
    tallest: fill.pots[0].h, count: fill.pots.length, hasPostsAbove: true,
  };
}

// Same shelf, filled starting from tidy rows of the biggest batch of identical pots.
function buildRowsLayer(remaining, kiln, gap) {
  const fill = latticeFill(remaining, kiln, gap, postObstacles(kiln, gap));
  if (!fill || !fill.pots.length) return null;
  return {
    kind: "normal", pots: fill.pots, placements: fill.placements, rest: fill.rest,
    posts: postObstacles(kiln, 0), halfPosts: [],
    tallest: Math.max(...fill.pots.map((p) => p.h)), count: fill.pots.length, hasPostsAbove: true,
  };
}

function buildSplitLayer(remaining, kiln, gap, headroom) {
  const { D } = kilnGeom(kiln);
  const gd = Math.round(D / RES);
  const midCell = Math.floor(gd / 2);
  const regionA = { min: 0, max: midCell - 1 };
  const regionB = { min: midCell, max: gd - 1 };
  const mid = D / 2;
  const mainInf = postObstacles(kiln, gap);
  const postsA = mainInf.filter((p) => p.y <= mid);
  const postsB = mainInf.filter((p) => p.y > mid);
  const halfInf = halfPostObstacles(kiln, gap);

  const tall = greedyFill(remaining, kiln, gap, postsA, regionA);
  if (!tall.pots.length) return null;
  const T = tall.pots[0].h;
  // tier1 + headroom + half shelf + tier2 + headroom <= T + headroom
  const budget = T - SHELF_T - headroom;
  if (budget < 2) return null;

  const cap1 = budget / 2;
  const t1 = greedyFill(tall.rest.filter((p) => p.h <= cap1), kiln, gap, [...postsB, ...halfInf], regionB);
  if (!t1.pots.length) return null;
  const cap2 = budget - t1.pots[0].h;
  const t2 = greedyFill(t1.rest.filter((p) => p.h <= cap2), kiln, gap, postsB, regionB);
  if (!t2.pots.length) return null;

  const placedIds = new Set([...tall.pots, ...t1.pots, ...t2.pots].map((p) => p.id));
  return {
    kind: "split", tallest: T, hasPostsAbove: true,
    count: tall.pots.length + t1.pots.length + t2.pots.length,
    rest: remaining.filter((p) => !placedIds.has(p.id)),
    posts: postObstacles(kiln, 0), halfPosts: halfPostObstacles(kiln, 0),
    tall: { pots: tall.pots, placements: tall.placements },
    tier1: { pots: t1.pots, placements: t1.placements },
    tier2: { pots: t2.pots, placements: t2.placements },
    mid,
  };
}

// Improve a filled shelf. Two routes, each wins on some loads, so both run and the fuller shelf
// is kept (the compacted one on a tie): compact-and-refill then squeeze in, or squeeze in straight
// from the greedy layout. `candidates` are the pots that may be added. Returns { pots, placements, rest }.
function* improveFill(fill, candidates, kiln, gap, postCircles, squeeze) {
  const progress = squeeze.progress, gained = progress ? progress.gained || 0 : 0;
  const opts = { effort: squeeze.effort, progress };
  const packed = yield* compactAndRefill(fill, candidates, kiln, gap, postCircles, opts);
  const left = candidates.filter((p) => packed.rest.some((q) => q.id === p.id));
  const a = yield* squeezeIn(packed, left, kiln, gap, postCircles, opts);
  const b = yield* squeezeIn(fill, candidates, kiln, gap, postCircles, { ...opts, progress: progress && { get stop() { return progress.stop; } } });
  const best = b.pots.length > a.pots.length ? b : a;
  if (progress) progress.gained = gained + best.pots.length - fill.pots.length;
  return best;
}

// Height of the space above a shelf (the posts to the next shelf): its tallest pot plus
// headroom; the bottom shelf keeps at least a 4" band even if its pots are shorter.
export const shelfBand = (tallest, headroom, isBottom) => Math.max(tallest + headroom, isBottom ? BOTTOM_MIN : 0);

// more pots placed wins, then fewer shelves, then less height
export const placedCount = (r) => r.layers.reduce((n, l) => n + layerAllPots(l).length, 0);
export const isBetterPlan = (a, b) => placedCount(a) !== placedCount(b) ? placedCount(a) > placedCount(b)
  : a.layers.length !== b.layers.length ? a.layers.length < b.layers.length : a.usedHeight <= b.usedHeight;

// Quick plan (greedy only): runs straight through.
export function planLoad(pots, kiln, settings) {
  const steps = planSteps(pots, kiln, settings, null);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

// The planner as a generator. With `squeeze` ({ effort, progress }) each shelf, after its
// greedy fill, gets the squeeze-in step to fit extra pots; it yields while working so the app
// can stay responsive and show progress.
export function* planSteps(pots, kiln, settings, squeeze) {
  const { gap, headroom, halfShelves } = settings;
  const { usableArea: usable } = kilnGeom(kiln);
  const unplaceable = [];
  const candidates = [];
  for (const p of pots) {
    if (!packSequence([p], kiln, gap, [], null)) unplaceable.push(p);
    else candidates.push(p);
  }

  let remaining = [...candidates].sort((a, b) => b.h - a.h);
  const layers = [];
  let isBottom = true;

  while (remaining.length) {
    // Would ALL remaining pots fit on one shelf (this also covers a single-layer load)?
    let finalFill = null, finalMethod = "Free-form";
    const finalPlc = packSequence(remaining, kiln, gap, [], null);
    if (finalPlc) finalFill = { pots: remaining, placements: finalPlc };
    else if (remaining.reduce((t, p) => t + fpArea(p.footprint), 0) < usable * 0.9) {
      // tidy rows may fit what free-form could not
      const rowsFill = latticeFill(remaining, kiln, gap, []);
      if (rowsFill && !rowsFill.rest.length) { finalFill = rowsFill; finalMethod = "Tidy rows"; }
      // nearly fits? try squeezing the last few in, so the load ends on this shelf
      else if (squeeze) {
        let g = greedyFill(remaining, kiln, gap, [], null);
        if (rowsFill && rowsFill.pots.length > g.pots.length) g = rowsFill;
        if (g.rest.length <= Math.max(3, Math.ceil(remaining.length * 0.2))) {
          if (squeeze.progress) squeeze.progress.shelf = layers.length + 1;
          const sq = yield* improveFill(g, g.rest, kiln, gap, [], squeeze);
          if (!sq.rest.length) { finalFill = sq; finalMethod = g === rowsFill ? "Tidy rows" : "Free-form"; }
        }
      }
    }
    if (finalFill) {
      layers.push({
        kind: "normal", pots: finalFill.pots, placements: finalFill.placements, posts: [], halfPosts: [],
        tallest: Math.max(...finalFill.pots.map((p) => p.h)), count: finalFill.pots.length, hasPostsAbove: false, isBottom,
        method: finalMethod,
      });
      remaining = [];
      break;
    }
    // Bottom layer: prefer pots tall enough to justify its reserved 4-5" band.
    // Shorter pots only end up here if no tall pots exist ("no other options").
    let pool = remaining;
    if (isBottom) {
      const tallEnough = remaining.filter((p) => p.h >= BOTTOM_MIN - headroom);
      if (tallEnough.length) pool = tallEnough;
    }
    // Portfolio: fill the shelf with each method that suits these shapes, keep the fullest.
    // Ties go to tidy rows (easier to load by eye).
    const free = buildNormalLayer(pool, kiln, gap);
    const rows = buildRowsLayer(pool, kiln, gap);
    let normal = free;
    if (rows && (!free || rows.count >= free.count)) normal = rows;
    if (normal) {
      normal.method = normal === rows ? "Tidy rows" : "Free-form";
      normal.tried = [{ name: "Free-form", count: free ? free.count : 0 }, ...(rows ? [{ name: "Tidy rows", count: rows.count }] : [])];
    }
    let chosen = normal;
    if (halfShelves) {
      const split = buildSplitLayer(pool, kiln, gap, headroom);
      if (split) {
        split.method = "Half shelf";
        split.tried = [...(normal ? normal.tried : []), { name: "Half shelf", count: split.count }];
        if (!normal || split.count > normal.count) chosen = split;
      }
    }
    if (!chosen) {
      unplaceable.push(remaining.shift());
      continue;
    }
    if (squeeze && chosen === normal && normal.rest.length) {
      // Improve the free-form layout (tidy rows are already locked tight), and the tidy rows too
      // when they started ahead; keep whichever ends fuller (tidy rows on a tie).
      if (squeeze.progress) squeeze.progress.shelf = layers.length + 1;
      const posts = postObstacles(kiln, gap);
      let best = normal;
      if (free) {
        const sq = yield* improveFill(free, free.rest, kiln, gap, posts, squeeze);
        const cand = { ...free, pots: sq.pots, placements: sq.placements, rest: sq.rest, count: sq.pots.length, squeezed: sq.pots.length - free.pots.length, method: "Free-form" };
        if (cand.count > normal.count) best = cand;
      }
      if (rows && rows.count > (free ? free.count : 0) && rows.rest.length) {
        const sq = yield* improveFill(rows, rows.rest, kiln, gap, posts, squeeze);
        const cand = { ...rows, pots: sq.pots, placements: sq.placements, rest: sq.rest, count: sq.pots.length, squeezed: sq.pots.length - rows.pots.length };
        if (cand.count >= best.count) best = cand;
      }
      best.tried = normal.tried;
      chosen = best;
    }
    // rest must be computed against the FULL remaining list (pool may be a subset)
    const placedIds = new Set(layerAllPots(chosen).map((p) => p.id));
    chosen.rest = remaining.filter((p) => !placedIds.has(p.id));
    // a squeezed-in pot can be taller than the shelf's first pot: the shelf height follows the tallest
    if (chosen.kind === "normal") { chosen.tallest = Math.max(...chosen.pots.map((p) => p.h)); chosen.count = chosen.pots.length; }
    chosen.isBottom = isBottom;
    layers.push(chosen);
    remaining = chosen.rest;
    isBottom = false;
  }

  const placedLayers = [], overflowLayers = [];
  let usedH = IN; // bottom riser posts
  // The shelves the user owns, when they told us: each level stands on a full shelf or on two
  // half shelves side by side, and a split level also needs a half shelf for its upper tier.
  let full = settings.shelves ? settings.shelves.full : Infinity;
  let half = settings.shelves ? settings.shelves.half : Infinity;
  const takeShelves = (layer) => {
    const extra = layer.kind === "split" ? 1 : 0;
    if (full >= 1 && half >= extra) { full--; half -= extra; return "full"; }
    if (half >= 2 + extra) { half -= 2 + extra; return "halves"; }
    return null;
  };
  for (const layer of layers) {
    const band = shelfBand(layer.tallest, headroom, layer.isBottom);
    const cost = SHELF_T + band;
    layer.band = band;
    if (usedH + cost > kiln.height + 0.01) { layer.overflowReason = "height"; overflowLayers.push(layer); continue; }
    const use = takeShelves(layer);
    if (!use) { layer.overflowReason = "shelves"; overflowLayers.push(layer); continue; }
    layer.shelfUse = use;
    usedH += cost; placedLayers.push(layer);
  }
  // Shelves with room to spare: keep the middle tight and give the edge the extra space, for an
  // even firing (rows of identical pots too: the room matters more than straight rows). Not on
  // half-shelf layers, whose two halves are planned separately.
  if (squeeze && !(squeeze.progress && squeeze.progress.stop)) {
    for (const [i, layer] of placedLayers.entries()) {
      if (layer.kind !== "normal") continue;
      if (squeeze.progress) { squeeze.progress.shelf = i + 1; squeeze.progress.spacing = true; }
      const last = i === placedLayers.length - 1; // nothing stands on the top shelf: no posts
      const spread = yield* spreadOut(layer, kiln, gap, last ? [] : postObstacles(kiln, gap), { progress: squeeze.progress });
      if (spread) {
        layer.placements = spread.placements; layer.spread = spread.extra;
        if (layer.method === "Tidy rows") layer.method = "Rows, spaced out";
      }
    }
    if (squeeze.progress) squeeze.progress.spacing = false;
  }
  return { layers: placedLayers, overflow: overflowLayers, unplaceable, usedHeight: usedH };
}
