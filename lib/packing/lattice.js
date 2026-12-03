import { RES } from "@/lib/constants";
import { distToFp, fpArea, fpMaxDim } from "@/lib/geometry/footprint";
import { apart, exactClear, placedShape, postShape } from "@/lib/packing/exactClearance";
import { greedyFill } from "@/lib/packing/greedyFill";
import { makeGrid, potKernel, stampBody } from "@/lib/packing/rasterGrid";
import { shapeKey } from "@/lib/packing/shapeKey";

/* ---------------- Tidy rows (lattice packing for batches of identical pots) ----------------
   Potters batch: 30 identical mugs, 20 matching bean dishes. For a batch, the tightest layout
   is usually a repeating pattern, like bricks in a wall: rows of pots at one spacing, each row
   shifted against the last. Non-symmetric shapes (beans) can also alternate, every other row
   turned 180 degrees so the shapes nest into each other.
   1. For the shape, find the tightest patterns: for several turns of the pot, the shortest
      spacing along a row, then the row shift and row distance that pack rows closest.
   2. Lay the best patterns over the shelf at many angles and offsets, keep every pot that
      clears the wall and posts, and keep the arrangement that fits the most. */
const latticeCache = new Map();
function patternsFor(pot, gap) {
  const key = shapeKey(pot.footprint), ck = `${key}|${gap}`;
  if (latticeCache.has(ck)) return latticeCache.get(ck);
  const fp = pot.footprint, R = fpMaxDim(fp) / 2;
  const shapeAt = (rot, x, y) => { const S = placedShape(pot, key, ((rot % 360) + 360) % 360, x, y); return S; };
  const ok = (A, B) => apart(A, B, gap);
  // rows alternate 180 degrees only for shapes that look different upside down (beans, triangles)
  const tol = 0.03 * 2 * R;
  const flips = fp.type === "poly" && fp.pts.some((q) => distToFp(fp, -q.x, -q.y) > tol);
  const thetas = fp.type === "circle" ? [0] : fp.type === "rect" ? [0, 90] : [0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5];
  const out = [];
  for (const th of thetas) {
    // tightest spacing along a row: walk in from "clearly apart" until the next step would touch
    const A = shapeAt(th, 0, 0);
    let dx = 2 * R + gap;
    for (let d = dx; d > 0.3; d -= 0.05) { if (ok(A, shapeAt(th, d, 0))) dx = d; else break; }
    for (const alt of flips ? [false, true] : [false]) {
      const rot = (j) => th + (alt && j % 2 ? 180 : 0);
      // is the pattern (rows i*a + j*b) clear around the pots of rows 0 and 1?
      const clear = (ox, dy) => {
        for (const j0 of [0, 1]) {
          const C = shapeAt(rot(j0), j0 * ox, j0 * dy);
          for (let j = j0 - 2; j <= j0 + 2; j++) for (let i = -2; i <= 2; i++) {
            if (j === j0 && i === 0) continue;
            const x = i * dx + j * ox, y = j * dy;
            if (Math.hypot(x - C.x, y - C.y) - 2 * R >= gap) continue;
            if (!ok(C, shapeAt(rot(((j % 2) + 2) % 2), x, y))) return false;
          }
        }
        return true;
      };
      for (let s = 0; s < 8; s++) {
        const ox = (dx * s) / 8;
        // smallest row distance: coarse walk down, then halve the step
        let hi = 2 * R + gap;
        if (!clear(ox, hi)) continue;
        let step = 0.4;
        while (step > 0.02) { while (hi - step > 0.2 && clear(ox, hi - step)) hi -= step; step /= 2; }
        out.push({ th, alt, dx, ox, dy: hi, area: dx * hi });
      }
    }
  }
  out.sort((a, b) => a.area - b.area);
  // keep the densest few distinct patterns
  const keep = [];
  for (const p of out) if (keep.length < 5 && !keep.some((q) => Math.abs(q.area - p.area) < 0.01 * p.area && q.th === p.th && q.alt === p.alt)) keep.push(p);
  latticeCache.set(ck, keep);
  return keep;
}
// lay a pattern over the shelf; returns the pots' poses that clear the wall and posts
function layPattern(pot, pat, kiln, gap, posts, phiDeg, fu, fv) {
  const key = shapeKey(pot.footprint), W = kiln.shape === "round" ? kiln.dia : kiln.w, D = kiln.shape === "round" ? kiln.dia : kiln.d;
  const phi = (phiDeg * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const ax = pat.dx * c, ay = pat.dx * s, bx = pat.ox * c - pat.dy * s, by = pat.ox * s + pat.dy * c;
  const cx = W / 2 + fu * ax + fv * bx, cy = D / 2 + fu * ay + fv * by;
  const reach = Math.hypot(W, D) / 2 + pat.dx + pat.dy;
  const nj = Math.ceil(reach / pat.dy) + 1, ni = Math.ceil(reach / pat.dx) + Math.abs(Math.ceil((nj * pat.ox) / pat.dx)) + 1;
  const grid = { kiln, gap, posts, placed: [] }, poses = [];
  for (let j = -nj; j <= nj; j++) for (let i = -ni; i <= ni; i++) {
    const x = cx + i * ax + j * bx, y = cy + i * ay + j * by;
    if (x < 0 || y < 0 || x > W || y > D) continue;
    const rot = (((pat.th + phiDeg + (pat.alt && ((j % 2) + 2) % 2 ? 180 : 0)) % 360) + 360) % 360;
    const S = placedShape(pot, key, rot, x, y);
    if (exactClear(grid, S)) poses.push({ x, y, rot, S });
  }
  return poses;
}
// best tidy-rows arrangement for a batch of identical pots; returns up to `limit` poses
function latticeArrangement(pot, limit, kiln, gap, postCircles) {
  const posts = postCircles.map(postShape), pats = patternsFor(pot, gap);
  const W = kiln.shape === "round" ? kiln.dia : kiln.w, D = kiln.shape === "round" ? kiln.dia : kiln.d;
  // rectangular kilns: rows along the walls are what fits; round kilns: every 5 degrees
  // (the round wall and the four posts look the same after a quarter turn, so 0-85 covers it)
  const phis = kiln.shape === "round" ? Array.from({ length: 18 }, (_, i) => i * 5) : [0, 90];
  const steps = kiln.shape === "round" ? 5 : 8;
  let best = null;
  for (const pat of pats) for (const phi of phis) for (let u = 0; u < steps; u++) for (let v = 0; v < steps; v++) {
    const poses = layPattern(pot, pat, kiln, gap, posts, phi, u / steps, v / steps);
    if (!best || poses.length > best.length) best = poses;
  }
  if (!best) return [];
  // more spots than pots: use the ones nearest the middle
  return best.sort((a, b) => Math.hypot(a.x - W / 2, a.y - D / 2) - Math.hypot(b.x - W / 2, b.y - D / 2)).slice(0, limit);
}
// Fill a shelf starting from a tidy-rows batch, then place everything else around it.
export function latticeFill(pool, kiln, gap, postCircles) {
  const groups = new Map();
  for (const p of pool) { const k = shapeKey(p.footprint); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  let batch = null;
  for (const g of groups.values()) if (g.length >= 5 && (!batch || g.length * fpArea(g[0].footprint) > batch.length * fpArea(batch[0].footprint))) batch = g;
  if (!batch) return null;
  const poses = latticeArrangement(batch[0], batch.length, kiln, gap, postCircles);
  if (!poses.length) return null;
  const base = makeGrid(kiln, gap, postCircles, null), key = shapeKey(batch[0].footprint);
  const pots = [], placements = [];
  poses.forEach((q, i) => {
    const k = potKernel(batch[0].footprint, q.rot, gap, key);
    const gx = Math.round(q.x / RES - 0.5), gy = Math.round(q.y / RES - 0.5);
    stampBody(base, k.body, gx, gy); base.placed.push(q.S);
    pots.push(batch[i]); placements.push({ x: q.x, y: q.y, rot: q.rot });
  });
  const used = new Set(pots.map((p) => p.id));
  const others = pool.filter((p) => !used.has(p.id));
  // everything else (other shapes, spare pots of the batch) goes around the rows
  const more = greedyFill(others, kiln, gap, postCircles, null, base);
  return { pots: [...pots, ...more.pots], placements: [...placements, ...more.placements], rest: more.rest };
}
