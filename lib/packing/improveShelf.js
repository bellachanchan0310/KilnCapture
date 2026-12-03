import { fpArea } from "@/lib/geometry/footprint";
import { apart, edgeBuckets, exactClear, placedShape, postShape, segDist } from "@/lib/packing/exactClearance";
import { placeOne } from "@/lib/packing/greedyFill";
import { makeGrid, overlapCount, potKernel, stampShape } from "@/lib/packing/rasterGrid";
import { RES } from "@/lib/constants";
import { depth, kilnGeom } from "@/lib/kilnGeometry";
import { shapeKey } from "@/lib/packing/shapeKey";

/* ---------------- Shelf improvement ----------------
   The greedy fill is fast but never revisits a decision, so it leaves free space scattered in
   slivers too small for a pot. Two steps win it back, both built on a "jostle": every pot slides
   and turns a little at a time, pushed apart by any overlap, until nothing overlaps.
   1. Compact and refill (compactAndRefill): pull every pot toward one side of the shelf while the
      jostle keeps them apart, so the slivers merge into one opening on the far side, then let the
      exact greedy placer fill that opening. Repeated from 8 directions.
   2. Squeeze in (squeezeIn): drop one more pot into each of the best near-miss holes (found on the
      grid) and jostle; keep the first layout where nothing overlaps.
   Every result is confirmed with the exact clearance check before it is kept. Both steps are
   deterministic (work is counted in steps, never in elapsed time), so the same pots always give
   the same plan, and both run as generators so the app can show progress and stay responsive. */

const SDF_H = 0.1, SDF_PAD = 1.5; // signed-distance field: 1 mm grid, 1.5 cm beyond the outline
const sdfCache = new Map();
function exactSignedDist(P, u, v) {
  let m = Infinity, ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const d = segDist(u, v, P[j].x, P[j].y, P[i].x, P[i].y); if (d < m) m = d;
    if ((P[i].y > v) !== (P[j].y > v) && u < ((P[j].x - P[i].x) * (v - P[i].y)) / (P[j].y - P[i].y) + P[i].x) ins = !ins;
  }
  return ins ? -m : m;
}
function sdfFor(pot, key) {
  let F = sdfCache.get(key);
  if (F) return F;
  const P = placedShape(pot, key, 0, 0, 0).loc;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of P) { minX = Math.min(minX, q.x); minY = Math.min(minY, q.y); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y); }
  const x0 = minX - SDF_PAD, y0 = minY - SDF_PAD;
  const nx = Math.ceil((maxX - minX + 2 * SDF_PAD) / SDF_H) + 1, ny = Math.ceil((maxY - minY + 2 * SDF_PAD) / SDF_H) + 1;
  const data = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) data[j * nx + i] = exactSignedDist(P, x0 + i * SDF_H, y0 + j * SDF_H);
  F = { x0, y0, nx, ny, data };
  if (sdfCache.size > 200) sdfCache.clear();
  sdfCache.set(key, F);
  return F;
}
// a pot at any angle (radians); outline rotated from its 0-degree copy
function poseShape(pot, key, pose) {
  const fp = pot.footprint;
  if (fp.type === "circle") return { c: true, x: pose.x, y: pose.y, r: fp.dia / 2 };
  const L0 = placedShape(pot, key, 0, 0, 0), c = Math.cos(pose.a), s = Math.sin(pose.a);
  const loc = L0.loc.map((q) => ({ x: q.x * c - q.y * s, y: q.x * s + q.y * c }));
  return { x: pose.x, y: pose.y, a: pose.a, ca: c, sa: s, r: L0.r, loc, maxEdge: L0.maxEdge, sdf: sdfFor(pot, key) };
}
const circleSamples = Array.from({ length: 24 }, (_, k) => [Math.cos((k * Math.PI) / 12), Math.sin((k * Math.PI) / 12)]);
// world points around a shape's outline, built once per shape (shapes are rebuilt every jostle step)
const samplesOf = (S) => S.samples || (S.samples = S.c ? circleSamples.map(([c, s]) => ({ x: S.x + S.r * c, y: S.y + S.r * s })) : S.loc.map((q) => ({ x: q.x + S.x, y: q.y + S.y })));
// signed distance from a world point to shape S, and the outward direction there
function sdNormal(S, x, y) {
  if (S.c) { const dx = x - S.x, dy = y - S.y, d = Math.hypot(dx, dy) || 1e-9; return { sd: d - S.r, nx: dx / d, ny: dy / d }; }
  if (S.sdf) {
    const F = S.sdf, c = S.ca, s = S.sa, dx = x - S.x, dy = y - S.y;
    const fx = (dx * c + dy * s - F.x0) / SDF_H, fy = (-dx * s + dy * c - F.y0) / SDF_H;
    if (fx < 0 || fy < 0 || fx >= F.nx - 1 || fy >= F.ny - 1) return null; // well clear of it
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j, D = F.data, k = j * F.nx + i;
    const a = D[k], b = D[k + 1], e = D[k + F.nx], d = D[k + F.nx + 1];
    const sd = a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + e * (1 - tx) * ty + d * tx * ty;
    let gu = (b - a) * (1 - ty) + (d - e) * ty, gv = (e - a) * (1 - tx) + (d - b) * tx;
    const gl = Math.hypot(gu, gv) || 1e-9; gu /= gl; gv /= gl;
    return { sd, nx: gu * c - gv * s, ny: gu * s + gv * c };
  }
  // exact (posts: few edges)
  const P = S.loc, u = x - S.x, v = y - S.y; let m = Infinity, bx = 0, by = 0, ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const ax = P[j].x, ay = P[j].y, ex = P[i].x - ax, ey = P[i].y - ay, L = ex * ex + ey * ey;
    const t = L ? Math.max(0, Math.min(1, ((u - ax) * ex + (v - ay) * ey) / L)) : 0;
    const px = ax + t * ex, py = ay + t * ey, d = Math.hypot(u - px, v - py);
    if (d < m) { m = d; bx = px; by = py; }
    if ((P[i].y > v) !== (P[j].y > v) && u < ((P[j].x - P[i].x) * (v - P[i].y)) / (P[j].y - P[i].y) + P[i].x) ins = !ins;
  }
  let nx = u - bx, ny = v - by; const l = Math.hypot(nx, ny) || 1e-9; nx /= l; ny /= l;
  return ins ? { sd: -m, nx: -nx, ny: -ny } : { sd: m, nx, ny };
}
// overlap energy (sum of squared overlap depths, weighted) and the push on each pot.
// F gets [fx, fy, torque] per pot; pair[] collects which pairs still overlap.
// `halo` (optional, see spreadOut): { pair: (x, y) => extra clearance (cm) a pot standing at x, y
// wants from other pots and posts on top of the gap, wall: extra distance (cm) every pot keeps
// from the 1" line }.
function overlapForces(shapes, kiln, posts, lim, W, We, F, stuck, halo) {
  const n = shapes.length; F.fill(0); let total = 0;
  const U = kilnGeom(kiln).usable;
  const H = shapes.map((S) => (halo ? halo.pair(S.x, S.y) : 0)), X = halo ? halo.wall : 0;
  const push = (i, ax, ay, fx, fy) => { const S = shapes[i]; F[3 * i] += fx; F[3 * i + 1] += fy; F[3 * i + 2] += (ax - S.x) * fy - (ay - S.y) * fx; };
  // pot P's outline points pressing into Q (and Q's into P); only pot i/j move (j < 0: Q is fixed)
  const press = (P, Q, ip, iq, w0, L = lim) => {
    let e = 0;
    for (const p of samplesOf(P)) {
      if (Math.hypot(p.x - Q.x, p.y - Q.y) > Q.r + L) continue;
      const sn = sdNormal(Q, p.x, p.y); if (!sn) continue;
      const v = L - sn.sd; if (v <= 0) continue;
      e += v * v; const w = 2 * w0 * v;
      if (ip >= 0) push(ip, p.x, p.y, w * sn.nx, w * sn.ny);
      if (iq >= 0) push(iq, p.x, p.y, -w * sn.nx, -w * sn.ny);
    }
    return e;
  };
  for (let i = 0; i < n; i++) {
    const A = shapes[i];
    let env = 0;
    // the usable area's edge (1" from the wall, and the shelf's own edge) pushes straight back in
    if (U.type === "circle") {
      const L = U.r - 0.01 - X;
      if (Math.hypot(A.x - U.cx, A.y - U.cy) + A.r > L) for (const p of samplesOf(A)) {
        const dx = p.x - U.cx, dy = p.y - U.cy, d = Math.hypot(dx, dy), v = d - L;
        if (v > 0) { env += v * v; const w = 2 * We[i] * v; push(i, p.x, p.y, (-w * dx) / d, (-w * dy) / d); }
      }
    } else {
      let near = false;
      for (const e of U.edges) if (e.nx * A.x + e.ny * A.y - e.c - 0.01 - X < A.r) { near = true; break; }
      // round pots exactly (their closest point to a straight edge is known); others by samples
      if (near && A.c) for (const e of U.edges) {
        const v = e.c + 0.01 + X - (e.nx * A.x + e.ny * A.y - A.r);
        if (v > 0) { env += v * v; const w = 2 * We[i] * v; push(i, A.x - e.nx * A.r, A.y - e.ny * A.r, w * e.nx, w * e.ny); }
      }
      else if (near) for (const p of samplesOf(A)) for (const e of U.edges) {
        const v = e.c + 0.01 + X - (e.nx * p.x + e.ny * p.y);
        if (v > 0) { env += v * v; const w = 2 * We[i] * v; push(i, p.x, p.y, w * e.nx, w * e.ny); }
      }
    }
    const Lp = lim + H[i];
    for (const Q of posts) if (Math.hypot(A.x - Q.x, A.y - Q.y) < A.r + Q.r + Lp) env += press(A, Q, i, -1, We[i], Lp) + press(Q, A, -1, i, We[i], Lp);
    total += env; if (env > 0) stuck.push(-1 - i);
    for (let j = i + 1; j < n; j++) {
      const B = shapes[j], cdx = A.x - B.x, cdy = A.y - B.y, cd = Math.hypot(cdx, cdy), L = lim + H[i] + H[j];
      if (cd - A.r - B.r >= L) continue;
      const w0 = W[i * n + j];
      let e;
      if (A.c && B.c) {
        const v = L + A.r + B.r - cd; e = v > 0 ? 8 * v * v : 0;
        if (v > 0) { const w = 16 * w0 * v, ux = cdx / (cd || 1e-9), uy = cdy / (cd || 1e-9); push(i, A.x, A.y, w * ux, w * uy); push(j, B.x, B.y, -w * ux, -w * uy); }
      } else e = press(A, B, i, j, w0, L) + press(B, A, j, i, w0, L);
      total += e; if (e > 0) stuck.push(i * n + j);
    }
  }
  return total;
}
// let the pots slide apart (inertial relaxation). Yields every few steps. Returns poses or null.
// opts: maxIt, bail (give up early on slow starts), out (gets the final poses when it fails),
// g ({ x, y }, or pose => { x, y }: a steady pull on every pot, used to compact the layout),
// halo (see overlapForces).
function* relaxPoses(pots, keys, poses, kiln, posts, gap, opts = {}) {
  const maxIt = opts.maxIt ?? 1500, bail = opts.bail ?? true;
  const n = pots.length, lim = gap + 0.02; // aim 0.2 mm wider than needed, for the exact check
  let shapes = poses.map((p, i) => poseShape(pots[i], keys[i], p));
  const W = new Float64Array(n * n).fill(1), We = new Float64Array(n).fill(1);
  const F = new Float64Array(3 * n), V = new Float64Array(3 * n);
  let dt = 0.02, best = Infinity, stall = 0;
  for (let it = 0; it < maxIt; it++) {
    const stuck = [];
    const E = overlapForces(shapes, kiln, posts, lim, W, We, F, stuck, opts.halo);
    if (opts.g) for (let i = 0; i < n; i++) { // a steady pull: "tilt the shelf"
      const g = typeof opts.g === "function" ? opts.g(poses[i]) : opts.g;
      F[3 * i] += g.x; F[3 * i + 1] += g.y;
    }
    if (E < 1e-5 && !opts.g) return poses; // deepest overlap ~0.03 mm, well inside the 0.2 mm aim
    if (bail && ((it === 50 && E > 5) || (it === 100 && E > 1) || (it === 250 && E > 0.05) || (it === 600 && E > 0.005))) return null; // not converging: give up on this start
    let P = 0; for (let k = 0; k < 3 * n; k++) P += F[k] * V[k];
    if (P < 0) { V.fill(0); dt = Math.max(0.002, dt * 0.5); } else dt = Math.min(0.1, dt * 1.05);
    for (let i = 0; i < n; i++) {
      const round = shapes[i].c, I = Math.max(1, shapes[i].r * shapes[i].r * 0.5);
      V[3 * i] = 0.9 * V[3 * i] + dt * F[3 * i];
      V[3 * i + 1] = 0.9 * V[3 * i + 1] + dt * F[3 * i + 1];
      V[3 * i + 2] = round ? 0 : Math.max(-0.1, Math.min(0.1, 0.9 * V[3 * i + 2] + (dt * F[3 * i + 2]) / I));
      const mv = Math.hypot(V[3 * i], V[3 * i + 1]); if (mv > 0.5) { V[3 * i] *= 0.5 / mv; V[3 * i + 1] *= 0.5 / mv; }
      poses[i] = { x: poses[i].x + V[3 * i], y: poses[i].y + V[3 * i + 1], a: poses[i].a + V[3 * i + 2] };
    }
    shapes = poses.map((p, i) => poseShape(pots[i], keys[i], p));
    if (E > best * 0.98) stall++; else { stall = 0; best = E; }
    if (stall >= 25 && !opts.g) { // guided local search: whatever is still overlapping pushes harder
      stall = 0; best = Infinity;
      for (const k of stuck) if (k < 0) We[-1 - k] += 1; else { W[k] += 1; const i = Math.floor(k / n), j = k % n; W[j * n + i] += 1; }
    }
    if (it % 8 === 7) yield;
  }
  if (opts.out) opts.out.poses = poses;
  return null;
}
// The spots on the shelf where `pot` would cover the fewest taken cells (walls, posts and the
// `others` pots), for every rotation, best first and spread out. These are the near-misses:
// holes that are almost big enough.
function bestSpots(others, poses, pot, kiln, gap, postCircles, max) {
  const grid = makeGrid(kiln, gap, postCircles, null);
  others.forEach((p, i) => stampShape(grid, poseShape(p, shapeKey(p.footprint), poses[i])));
  const key = shapeKey(pot.footprint), fp = pot.footprint;
  const rots = fp.type === "circle" ? [0] : fp.type === "rect" ? [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165] : Array.from({ length: 24 }, (_, i) => i * 15);
  const found = [];
  for (const rot of rots) {
    const k = potKernel(fp, rot, gap, key).test;
    for (let cy = 0; cy < grid.gd; cy += 2)
      for (let cx = 0; cx < grid.gw; cx += 2) {
        const n = overlapCount(grid, k, cx, cy);
        if (n >= 0) found.push([n, cx, cy, rot]);
      }
  }
  found.sort((a, b) => a[0] - b[0] || a[3] - b[3] || a[2] - b[2] || a[1] - b[1]);
  const spots = [], minSep = 2.5 / RES;
  for (const [, cx, cy, rot] of found) {
    if (spots.some((q) => Math.hypot(q.cx - cx, q.cy - cy) < minSep)) continue;
    spots.push({ cx, cy, x: (cx + 0.5) * RES, y: (cy + 0.5) * RES, a: (rot * Math.PI) / 180 });
    if (spots.length >= max) break;
  }
  return spots;
}

// Try to add candidates to a filled shelf, one at a time: start the extra pot in each of the
// best near-miss spots and let the jostle push everyone apart; keep the first layout that the
// exact check accepts. Fully deterministic: the work is counted in jostle attempts (`effort`),
// never in elapsed time, so the same pots give the same plan on every device.
// opts: { effort (jostle attempts), starts (per shape), progress }: progress.stop ends early;
// progress.gained counts extra pots.
export function* squeezeIn(fill, candidates, kiln, gap, postCircles, opts) {
  const effort = opts.effort ?? 12, perShape = opts.starts ?? 8;
  const posts = postCircles.map(postShape);
  let pots = fill.pots.slice(), poses = fill.placements.map((q) => ({ x: q.x, y: q.y, a: (q.rot * Math.PI) / 180 }));
  const added = new Set();
  const usable = kilnGeom(kiln).usableArea;
  let used = pots.reduce((t, p) => t + fpArea(p.footprint), 0), spent = 0;
  // smallest shapes first: each one that goes in is one more pot on the shelf
  const queue = candidates.slice().sort((a, b) => fpArea(a.footprint) - fpArea(b.footprint));
  const failed = new Set(); // shapes that would not go in; their copies would fail the same way
  for (const cand of queue) {
    if (spent >= effort || (opts.progress && opts.progress.stop)) break;
    const sk = shapeKey(cand.footprint);
    if (failed.has(sk) || used + fpArea(cand.footprint) > usable * 0.92) continue;
    let ok = false;
    for (const st of bestSpots(pots, poses, cand, kiln, gap, postCircles, perShape)) {
      if (spent >= effort || (opts.progress && opts.progress.stop)) break;
      const trial = [...pots, cand], keys = trial.map((p) => shapeKey(p.footprint));
      spent++;
      const out = yield* relaxPoses(trial, keys, [...poses.map((q) => ({ ...q })), { x: st.x, y: st.y, a: st.a }], kiln, posts, gap);
      if (!out) continue;
      // confirm with exact geometry
      const grid = { kiln, gap, posts, placed: [] };
      ok = true;
      for (let i = 0; i < trial.length && ok; i++) {
        const S = poseShape(trial[i], keys[i], out[i]);
        if (!S.c) S.hash = edgeBuckets(S.loc);
        if (!exactClear(grid, S)) ok = false; else grid.placed.push(S);
      }
      if (ok) { pots = trial; poses = out; break; }
    }
    if (ok) {
      used += fpArea(cand.footprint); added.add(cand.id);
      if (opts.progress) opts.progress.gained = (opts.progress.gained || 0) + 1;
    } else failed.add(sk);
  }
  if (!added.size) return fill;
  return {
    pots, placements: poses.map((q) => ({ x: q.x, y: q.y, rot: ((((q.a * 180) / Math.PI) % 360) + 360) % 360 })),
    rest: fill.rest.filter((p) => !added.has(p.id)),
  };
}

// Slide every pot toward one side of the shelf (a steady pull while the jostle keeps them apart),
// then clean up any overlap. The scattered slivers of free space merge into one opening on the
// far side, where the exact greedy placer can then fit more pots. Tried from several directions;
// each direction that makes room is kept. Deterministic.
// Returns { pots, placements, rest } (unchanged if nothing more fits).
export function* compactAndRefill(fill, candidates, kiln, gap, postCircles, opts = {}) {
  const posts = postCircles.map(postShape);
  const dirs = opts.dirs ?? 8, pull = opts.pull ?? 1.5;
  let pots = fill.pots.slice(), poses = fill.placements.map((q) => ({ x: q.x, y: q.y, a: (q.rot * Math.PI) / 180 }));
  let rest = candidates.slice();
  const passes = opts.passes ?? 1;
  for (let d = 0; d < dirs * passes && rest.length; d++) {
    if (opts.progress && opts.progress.stop) break;
    const ang = (2 * Math.PI * (d % dirs)) / dirs + Math.PI / 2 + (Math.floor(d / dirs) * Math.PI) / dirs, g = { x: pull * Math.cos(ang), y: pull * Math.sin(ang) };
    const keys = pots.map((p) => shapeKey(p.footprint));
    const out = {};
    yield* relaxPoses(pots, keys, poses.map((q) => ({ ...q })), kiln, posts, gap, { maxIt: 250, bail: false, out, g });
    const settled = yield* relaxPoses(pots, keys, out.poses.map((q) => ({ ...q })), kiln, posts, gap, { maxIt: 600, bail: false });
    if (!settled) continue;
    // exact check of the packed layout, building the grid for the refill as we go
    const grid = makeGrid(kiln, gap, postCircles, null);
    let ok = true;
    for (let i = 0; i < pots.length && ok; i++) {
      const S = poseShape(pots[i], keys[i], settled[i]);
      if (!S.c) S.hash = edgeBuckets(S.loc);
      if (!exactClear(grid, S)) { ok = false; break; }
      grid.placed.push(S);
      stampShape(grid, S);
    }
    if (!ok) continue;
    // fill from the side the pots moved away from
    const origin = { x: grid.gw / 2 - Math.cos(ang) * grid.gw, y: grid.gd / 2 - Math.sin(ang) * grid.gd };
    const added = [], addedPoses = [];
    for (const p of rest.slice().sort((a, b) => fpArea(b.footprint) - fpArea(a.footprint))) {
      const plc = placeOne(grid, p, gap, origin);
      if (plc) { added.push(p); addedPoses.push({ x: plc.x, y: plc.y, a: (plc.rot * Math.PI) / 180 }); }
    }
    // keep the packed layout even when nothing new fits: the next direction starts tighter
    poses = settled;
    if (added.length) {
      pots = [...pots, ...added]; poses = [...poses, ...addedPoses];
      const ids = new Set(added.map((p) => p.id)); rest = rest.filter((p) => !ids.has(p.id));
      if (opts.progress) opts.progress.gained = (opts.progress.gained || 0) + added.length;
    }
  }
  const ids = new Set(pots.map((p) => p.id));
  return {
    pots, placements: poses.map((q) => ({ x: q.x, y: q.y, rot: ((((q.a * 180) / Math.PI) % 360) + 360) % 360 })),
    rest: fill.rest.filter((p) => !ids.has(p.id)),
  };
}

/* ---------------- Spacing for an even firing ----------------
   When a shelf has room to spare (no more pots fit), spend it on the firing rather than leave it
   wherever the packing happened to put it. Pots near the edge sit closest to the elements and
   heat fastest, so the spare room goes to the edge: the middle stays tight at the usual gap,
   and pots further out get wider gaps to their neighbours and to the wall.

   Each pot asks for an extra clearance that grows with its distance r from the middle:
   halo(r) = s * r^2 / R^2 (R: radius of a circle as big as the usable area), on top of the gap
   between pots (so two pots at the rim are gap + 2s apart), and every pot keeps s more than the
   1" from the wall, all the way round, so the group sits in the middle with an even margin.
   The pots are first gathered toward the middle, then the largest s that still fits is found
   by halving the range (`steps` times), each try settled with the jostle and confirmed with an
   exact check. Deterministic: the work is a fixed number of steps.
   Returns { placements, extra: s } or null when there is no room to spare. */
export function* spreadOut(fill, kiln, gap, postCircles, opts = {}) {
  const n = fill.pots.length;
  if (n < 2) return null;
  const posts = postCircles.map(postShape);
  const geo = kilnGeom(kiln), cx = geo.cx, cy = geo.cy, R2 = geo.usableArea / Math.PI;
  const pots = fill.pots, keys = pots.map((p) => shapeKey(p.footprint));
  const toPoses = (pl) => pl.map((q) => ({ x: q.x, y: q.y, a: (q.rot * Math.PI) / 180 }));
  const copy = (ps) => ps.map((q) => ({ ...q }));
  const haloOf = (s) => ({ pair: (x, y) => (s * ((x - cx) ** 2 + (y - cy) ** 2)) / R2, wall: s });

  // exact check with every pot's own extra clearance
  const fitsWith = (poses, halo) => {
    const shapes = poses.map((q, i) => { const S = poseShape(pots[i], keys[i], q); if (!S.c) S.hash = edgeBuckets(S.loc); return S; });
    const h = shapes.map((S) => (halo ? halo.pair(S.x, S.y) : 0)), w = halo ? halo.wall : 0, tol = 1e-6;
    for (let i = 0; i < n; i++) {
      const S = shapes[i];
      if (depth(geo.usable, S.x, S.y) - S.r < w - tol) {
        if (S.c) return false;
        for (const q of S.loc) if (depth(geo.usable, q.x + S.x, q.y + S.y) < w - tol) return false;
      }
      for (const P of posts) if (!apart(S, P, gap + h[i])) return false;
      for (let j = 0; j < i; j++) if (!apart(S, shapes[j], gap + h[i] + h[j])) return false;
    }
    return true;
  };

  // 1. gather the pots toward the middle, so the spare room is all at the edge
  const pull = opts.pull ?? 1.5;
  const toMiddle = (q) => { const dx = cx - q.x, dy = cy - q.y, d = Math.hypot(dx, dy); return d < 0.5 ? { x: 0, y: 0 } : { x: (pull * dx) / d, y: (pull * dy) / d }; };
  const centring = (q) => { const dx = cx - q.x, dy = cy - q.y, d = Math.hypot(dx, dy); return d < 0.5 ? { x: 0, y: 0 } : { x: (0.25 * dx) / d, y: (0.25 * dy) / d }; };
  const out = {};
  yield* relaxPoses(pots, keys, toPoses(fill.placements), kiln, posts, gap, { maxIt: 300, bail: false, out, g: toMiddle });
  const gathered = yield* relaxPoses(pots, keys, copy(out.poses), kiln, posts, gap, { maxIt: 600, bail: false });
  let best = gathered && fitsWith(gathered, null) ? gathered : toPoses(fill.placements);

  // 2. the widest spread that still fits
  let lo = 0, hi = opts.maxExtra ?? 3;
  for (let k = 0; k < (opts.steps ?? 6); k++) {
    if (opts.progress && opts.progress.stop) break;
    const s = (lo + hi) / 2, halo = haloOf(s);
    // a light pull to the middle while the halos push apart keeps the group centred, so the spare
    // room ends up evenly round the edge; then settle without the pull
    const held = {};
    yield* relaxPoses(pots, keys, copy(best), kiln, posts, gap, { maxIt: 250, bail: false, out: held, halo, g: centring });
    const tried = yield* relaxPoses(pots, keys, copy(held.poses), kiln, posts, gap, { maxIt: 600, bail: false, halo });
    if (tried && fitsWith(tried, halo)) { lo = s; best = tried; } else hi = s;
  }
  if (lo < (opts.minExtra ?? 0.15)) return null; // next to no room to spare: keep the packed layout
  return { placements: best.map((q) => ({ x: q.x, y: q.y, rot: ((((q.a * 180) / Math.PI) % 360) + 360) % 360 })), extra: lo };
}
