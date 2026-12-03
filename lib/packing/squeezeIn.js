import { WALL_CLEAR } from "@/lib/constants";
import { fpArea } from "@/lib/geometry/footprint";
import { edgeBuckets, exactClear, placedShape, postShape, segDist } from "@/lib/packing/exactClearance";
import { shapeKey } from "@/lib/packing/shapeKey";

/* ---------------- Squeeze-in improvement (overlap minimisation) ----------------
   The greedy fill above is fast but never revisits a decision. This step takes a
   finished shelf and tries to fit one more pot: it drops the pot in at a random spot
   (overlapping), then lets every pot slide and turn a little at a time, pushed apart by
   their overlaps, until nothing overlaps (a "jostle", like shaking a box of marbles).
   When pairs stay stuck, their push gets stronger (guided local search), which frees
   jams. Every success is confirmed with the exact clearance check before it is kept.
   It runs as a generator so the app can show progress and stay responsive. */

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
  return { x: pose.x, y: pose.y, a: pose.a, r: L0.r, loc, maxEdge: L0.maxEdge, sdf: sdfFor(pot, key) };
}
const circleSamples = Array.from({ length: 24 }, (_, k) => [Math.cos((k * Math.PI) / 12), Math.sin((k * Math.PI) / 12)]);
const samplesOf = (S) => (S.c ? circleSamples.map(([c, s]) => ({ x: S.x + S.r * c, y: S.y + S.r * s })) : S.loc.map((q) => ({ x: q.x + S.x, y: q.y + S.y })));
// signed distance from a world point to shape S, and the outward direction there
function sdNormal(S, x, y) {
  if (S.c) { const dx = x - S.x, dy = y - S.y, d = Math.hypot(dx, dy) || 1e-9; return { sd: d - S.r, nx: dx / d, ny: dy / d }; }
  if (S.sdf) {
    const F = S.sdf, c = Math.cos(S.a), s = Math.sin(S.a), dx = x - S.x, dy = y - S.y;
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
function overlapForces(shapes, kiln, posts, lim, W, We, F, stuck) {
  const n = shapes.length; F.fill(0); let total = 0;
  const push = (i, ax, ay, fx, fy) => { const S = shapes[i]; F[3 * i] += fx; F[3 * i + 1] += fy; F[3 * i + 2] += (ax - S.x) * fy - (ay - S.y) * fx; };
  // pot P's outline points pressing into Q (and Q's into P); only pot i/j move (j < 0: Q is fixed)
  const press = (P, Q, ip, iq, w0) => {
    let e = 0;
    for (const p of samplesOf(P)) {
      if (Math.hypot(p.x - Q.x, p.y - Q.y) > Q.r + lim) continue;
      const sn = sdNormal(Q, p.x, p.y); if (!sn) continue;
      const v = lim - sn.sd; if (v <= 0) continue;
      e += v * v; const w = 2 * w0 * v;
      if (ip >= 0) push(ip, p.x, p.y, w * sn.nx, w * sn.ny);
      if (iq >= 0) push(iq, p.x, p.y, -w * sn.nx, -w * sn.ny);
    }
    return e;
  };
  for (let i = 0; i < n; i++) {
    const A = shapes[i];
    let env = 0;
    if (kiln.shape === "round") {
      const R = kiln.dia / 2, L = R - WALL_CLEAR - 0.01;
      if (Math.hypot(A.x - R, A.y - R) + A.r > L) for (const p of samplesOf(A)) {
        const dx = p.x - R, dy = p.y - R, d = Math.hypot(dx, dy), v = d - L;
        if (v > 0) { env += v * v; const w = 2 * We[i] * v; push(i, p.x, p.y, (-w * dx) / d, (-w * dy) / d); }
      }
    } else {
      const lo = WALL_CLEAR + 0.01, hx = kiln.w - lo, hy = kiln.d - lo;
      if (A.x - A.r < lo || A.y - A.r < lo || A.x + A.r > hx || A.y + A.r > hy) for (const p of samplesOf(A)) {
        const v1 = lo - p.x, v2 = p.x - hx, v3 = lo - p.y, v4 = p.y - hy, w = 2 * We[i];
        if (v1 > 0) { env += v1 * v1; push(i, p.x, p.y, w * v1, 0); } if (v2 > 0) { env += v2 * v2; push(i, p.x, p.y, -w * v2, 0); }
        if (v3 > 0) { env += v3 * v3; push(i, p.x, p.y, 0, w * v3); } if (v4 > 0) { env += v4 * v4; push(i, p.x, p.y, 0, -w * v4); }
      }
    }
    for (const Q of posts) if (Math.hypot(A.x - Q.x, A.y - Q.y) < A.r + Q.r + lim) env += press(A, Q, i, -1, We[i]) + press(Q, A, -1, i, We[i]);
    total += env; if (env > 0) stuck.push(-1 - i);
    for (let j = i + 1; j < n; j++) {
      const B = shapes[j], cdx = A.x - B.x, cdy = A.y - B.y, cd = Math.hypot(cdx, cdy);
      if (cd - A.r - B.r >= lim) continue;
      const w0 = W[i * n + j];
      let e;
      if (A.c && B.c) {
        const v = lim + A.r + B.r - cd; e = v > 0 ? 8 * v * v : 0;
        if (v > 0) { const w = 16 * w0 * v, ux = cdx / (cd || 1e-9), uy = cdy / (cd || 1e-9); push(i, A.x, A.y, w * ux, w * uy); push(j, B.x, B.y, -w * ux, -w * uy); }
      } else e = press(A, B, i, j, w0) + press(B, A, j, i, w0);
      total += e; if (e > 0) stuck.push(i * n + j);
    }
  }
  return total;
}
// let the pots slide apart (inertial relaxation). Yields every few steps. Returns poses or null.
function* relaxPoses(pots, keys, poses, kiln, posts, gap) {
  const n = pots.length, lim = gap + 0.02; // aim 0.2 mm wider than needed, for the exact check
  let shapes = poses.map((p, i) => poseShape(pots[i], keys[i], p));
  const W = new Float64Array(n * n).fill(1), We = new Float64Array(n).fill(1);
  const F = new Float64Array(3 * n), V = new Float64Array(3 * n);
  let dt = 0.02, best = Infinity, stall = 0;
  for (let it = 0; it < 1500; it++) {
    const stuck = [];
    const E = overlapForces(shapes, kiln, posts, lim, W, We, F, stuck);
    if (E < 1e-5) return poses; // deepest overlap ~0.03 mm, well inside the 0.2 mm aim
    if ((it === 250 && E > 0.05) || (it === 600 && E > 0.005)) return null; // not converging: give up on this start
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
    if (stall >= 25) { // guided local search: whatever is still overlapping pushes harder
      stall = 0; best = Infinity;
      for (const k of stuck) if (k < 0) We[-1 - k] += 1; else { W[k] += 1; const i = Math.floor(k / n), j = k % n; W[j * n + i] += 1; }
    }
    if (it % 8 === 7) yield;
  }
  return null;
}
function seededRandom(seed) { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }

// Try to add candidates (in order) to a filled shelf. Yields while working.
// opts: { budgetMs, seed, progress } — progress.stop ends early; progress.gained counts extra pots.
export function* squeezeIn(fill, candidates, kiln, gap, postCircles, opts) {
  const t0 = Date.now(), rnd = seededRandom(opts.seed || 1);
  const posts = postCircles.map(postShape);
  let pots = fill.pots.slice(), poses = fill.placements.map((q) => ({ x: q.x, y: q.y, a: (q.rot * Math.PI) / 180 }));
  const added = new Set();
  const W = kiln.shape === "round" ? kiln.dia : kiln.w, D = kiln.shape === "round" ? kiln.dia : kiln.d;
  const usable = kiln.shape === "round" ? Math.PI * (W / 2 - WALL_CLEAR) ** 2 : (W - 2 * WALL_CLEAR) * (D - 2 * WALL_CLEAR);
  let used = pots.reduce((t, p) => t + fpArea(p.footprint), 0);
  // attempts are counted per shape: a shape that will not go in after 80 tries is skipped,
  // and its identical copies with it (they would fail the same way)
  const failsByShape = new Map();
  for (const cand of candidates) {
    if (opts.progress && opts.progress.stop) break;
    if (used + fpArea(cand.footprint) > usable * 0.92) continue; // no realistic room for this one
    const sk = shapeKey(cand.footprint);
    let fails = failsByShape.get(sk) || 0;
    while (fails < 80 && Date.now() - t0 < opts.budgetMs && !(opts.progress && opts.progress.stop)) {
      const trial = [...pots, cand], keys = trial.map((p) => shapeKey(p.footprint));
      let x, y;
      if (kiln.shape === "round") { const r = Math.sqrt(rnd()) * (W / 2 - WALL_CLEAR - 2), a = rnd() * 2 * Math.PI; x = W / 2 + r * Math.cos(a); y = W / 2 + r * Math.sin(a); }
      else { x = WALL_CLEAR + 2 + rnd() * (W - 2 * WALL_CLEAR - 4); y = WALL_CLEAR + 2 + rnd() * (D - 2 * WALL_CLEAR - 4); }
      const start = [...poses.map((q) => ({ ...q })), { x, y, a: rnd() * 2 * Math.PI }];
      const out = yield* relaxPoses(trial, keys, start, kiln, posts, gap);
      let ok = !!out;
      if (ok) { // confirm with exact geometry
        const grid = { kiln, gap, posts, placed: [] };
        for (let i = 0; i < trial.length && ok; i++) {
          const S = poseShape(trial[i], keys[i], out[i]);
          if (!S.c) S.hash = edgeBuckets(S.loc);
          if (!exactClear(grid, S)) ok = false; else grid.placed.push(S);
        }
      }
      if (ok) { pots = trial; poses = out; used += fpArea(cand.footprint); added.add(cand.id); if (opts.progress) opts.progress.gained = (opts.progress.gained || 0) + 1; break; }
      fails++;
    }
    failsByShape.set(sk, fails);
    if (Date.now() - t0 >= opts.budgetMs) break;
  }
  if (!added.size) return fill;
  return {
    pots, placements: poses.map((q) => ({ x: q.x, y: q.y, rot: ((((q.a * 180) / Math.PI) % 360) + 360) % 360 })),
    rest: fill.rest.filter((p) => !added.has(p.id)),
  };
}
