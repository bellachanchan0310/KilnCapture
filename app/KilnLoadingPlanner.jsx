"use client"
import React, { useState, useRef, useMemo, useEffect } from "react";

/* ============================================================
   KILN LOADING PLANNER v2
   - Pots as arbitrary extruded footprints: circle / rectangle / traced shape
   - Two capture modes: live camera auto-detect, or trace on a top-down photo
   - Raster (pixel) nesting engine with rotation, posts, gap dilation
   - Per-pot info panel: dimensions, photos, owner details, firing history
   ============================================================ */

const IN = 2.54; // 1 inch in cm
const POST_SIDE = IN; // 1" x 1" post footprint
const POST_R = (POST_SIDE * Math.SQRT2) / 2; // bounding circle of square post
const SHELF_T = IN; // 1" shelf
const RES = 0.25; // raster nesting resolution, cm per grid cell
const WALL_CLEAR = IN; // pots must stay 1" from the kiln wall (element damage)
const BOTTOM_MIN = 4 * IN; // bottom layer reserves at least 4" of vertical space for tall pots

/* ---------------- Footprint geometry ---------------- */
// footprint: {type:'circle', dia} | {type:'rect', w, d} | {type:'poly', pts:[{x,y}]} (pts centred on centroid, cm)

function fpArea(fp) {
  if (fp.type === "circle") return Math.PI * (fp.dia / 2) ** 2;
  if (fp.type === "rect") return fp.w * fp.d;
  let a = 0;
  const p = fp.pts;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i].x * q.y - q.x * p[i].y;
  }
  return Math.abs(a) / 2;
}

function fpMaxDim(fp) {
  if (fp.type === "circle") return fp.dia;
  if (fp.type === "rect") return Math.hypot(fp.w, fp.d);
  let m = 0;
  const p = fp.pts;
  for (let i = 0; i < p.length; i++)
    for (let j = i + 1; j < p.length; j++) m = Math.max(m, Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y));
  return m;
}

function describeFp(fp) {
  if (fp.type === "circle") return `⌀ ${fp.dia.toFixed(1)} cm`;
  if (fp.type === "rect") return `${fp.w.toFixed(1)} × ${fp.d.toFixed(1)} cm`;
  return `free-form · ${fpArea(fp).toFixed(0)} cm² · max ${fpMaxDim(fp).toFixed(1)} cm`;
}

function pointInFp(fp, x, y) {
  if (fp.type === "circle") return x * x + y * y <= (fp.dia / 2) ** 2;
  if (fp.type === "rect") return Math.abs(x) <= fp.w / 2 && Math.abs(y) <= fp.d / 2;
  const p = fp.pts;
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (p[i].y > y !== p[j].y > y && x < ((p[j].x - p[i].x) * (y - p[i].y)) / (p[j].y - p[i].y) + p[i].x)
      inside = !inside;
  }
  return inside;
}

function polyCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const cr = p.x * q.y - q.x * p.y;
    a += cr; cx += (p.x + q.x) * cr; cy += (p.y + q.y) * cr;
  }
  a /= 2;
  if (Math.abs(a) < 1e-6) {
    // degenerate: average
    return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

function centerPoly(pts) {
  const c = polyCentroid(pts);
  return pts.map((p) => ({ x: p.x - c.x, y: p.y - c.y }));
}

function scalePoly(pts, f) {
  return pts.map((p) => ({ x: p.x * f, y: p.y * f }));
}

// Ramer-Douglas-Peucker simplification
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const d2line = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    if (L2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let dmax = 0, idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = d2line(pts[i], pts[s], pts[e]);
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > eps) { keep[idx] = true; stack.push([s, idx], [idx, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/* ---------------- Ink-to-shape recognition ----------------
   Works in screen pixels on a hand-drawn closed stroke. Fits a circle,
   an ellipse and a minimum-area rectangle, scores each fit, and
   recommends the best one (or a smoothed free-form when nothing fits). */

// If the stroke overshoots its start, cut the extra tail.
function trimOvershoot(pts) {
  if (pts.length < 12) return pts;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const size = Math.max(maxX - minX, maxY - minY);
  const from = Math.floor(pts.length * 0.7);
  let best = -1, bestD = Infinity;
  for (let i = from; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best > 0 && bestD < size * 0.08 ? pts.slice(0, best + 1) : pts;
}

// Evenly spaced points around the closed outline (removes drawing-speed bias).
function resampleClosed(pts, n) {
  const ring = [...pts, pts[0]];
  const seg = [];
  let total = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const d = Math.hypot(ring[i + 1].x - ring[i].x, ring[i + 1].y - ring[i].y);
    seg.push(d); total += d;
  }
  if (total === 0) return pts.slice();
  const step = total / n, out = [];
  let i = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const target = k * step;
    while (i < seg.length - 1 && acc + seg[i] < target) { acc += seg[i]; i++; }
    const t = seg[i] ? Math.min(1, Math.max(0, (target - acc) / seg[i])) : 0;
    out.push({ x: ring[i].x + (ring[i + 1].x - ring[i].x) * t, y: ring[i].y + (ring[i + 1].y - ring[i].y) * t });
  }
  return out;
}

function convexHull(pts) {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

function minAreaRect(pts) {
  const hull = convexHull(pts);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const c = Math.cos(ang), s = Math.sin(ang);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of hull) {
      const u = p.x * c + p.y * s, v = -p.x * s + p.y * c;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) {
      const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
      best = { area, w: maxU - minU, h: maxV - minV, angle: ang, cx: cu * c - cv * s, cy: cu * s + cv * c };
    }
  }
  return best;
}

function polyAreaAbs(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const q = pts[(i + 1) % pts.length]; a += pts[i].x * q.y - q.x * pts[i].y; }
  return Math.abs(a) / 2;
}

const ellipsePoints = (cx, cy, a, b, ang, n = 72) => {
  const c = Math.cos(ang), s = Math.sin(ang), out = [];
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n, u = a * Math.cos(t), v = b * Math.sin(t);
    out.push({ x: cx + u * c - v * s, y: cy + u * s + v * c });
  }
  return out;
};

const rectPoints = (r) => {
  const c = Math.cos(r.angle), s = Math.sin(r.angle);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
    const u = (i * r.w) / 2, v = (j * r.h) / 2;
    return { x: r.cx + u * c - v * s, y: r.cy + u * s + v * c };
  });
};

const toCmPoly = (pxPts, scale) => {
  const pts = centerPoly(pxPts.map((p) => ({ x: p.x * scale, y: p.y * scale })));
  return { type: "poly", pts, basePts: pts, scale: 100 };
};

/**
 * Returns { recommended, options: [{kind, label(scale), outline(px), toFp(scale)}] }
 * kind: circle | oval | rect | smooth | raw
 */
function recognizeShape(stroke) {
  const trimmed = trimOvershoot(stroke);
  const P = resampleClosed(trimmed, 96);
  const n = P.length;
  const mx = P.reduce((s, p) => s + p.x, 0) / n, my = P.reduce((s, p) => s + p.y, 0) / n;

  // circle fit
  const dists = P.map((p) => Math.hypot(p.x - mx, p.y - my));
  const r = dists.reduce((s, d) => s + d, 0) / n;
  const circleErr = dists.reduce((s, d) => s + Math.abs(d - r), 0) / n / r;

  // ellipse fit: principal axes, then least squares for the two radii
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of P) { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ct = Math.cos(theta), st = Math.sin(theta);
  let s40 = 0, s22 = 0, s04 = 0, s20 = 0, s02 = 0;
  const uv = P.map((p) => {
    const dx = p.x - mx, dy = p.y - my;
    const u = dx * ct + dy * st, v = -dx * st + dy * ct;
    s40 += u ** 4; s22 += u * u * v * v; s04 += v ** 4; s20 += u * u; s02 += v * v;
    return [u, v];
  });
  const det = s40 * s04 - s22 * s22;
  let A = det ? (s20 * s04 - s02 * s22) / det : 0;
  let B = det ? (s40 * s02 - s22 * s20) / det : 0;
  let ea = r, eb = r, ellErr = circleErr;
  if (A > 0 && B > 0) {
    ea = 1 / Math.sqrt(A); eb = 1 / Math.sqrt(B);
    ellErr = uv.reduce((s, [u, v]) => s + Math.abs(Math.sqrt(u * u * A + v * v * B) - 1), 0) / n;
  }
  const axisRatio = Math.min(ea, eb) / Math.max(ea, eb);

  // rectangle fit
  const rect = minAreaRect(P);
  const rc = Math.cos(rect.angle), rs = Math.sin(rect.angle);
  let rectDist = 0;
  for (const p of P) {
    const dx = p.x - rect.cx, dy = p.y - rect.cy;
    const ex = Math.abs(dx * rc + dy * rs) - rect.w / 2, ey = Math.abs(-dx * rs + dy * rc) - rect.h / 2;
    rectDist += ex > 0 || ey > 0 ? Math.hypot(Math.max(ex, 0), Math.max(ey, 0)) : -Math.max(ex, ey);
  }
  const rectErr = rectDist / n / Math.sqrt(rect.area);
  const rectFill = polyAreaAbs(P) / rect.area;
  const isSquare = Math.abs(rect.w - rect.h) / Math.max(rect.w, rect.h) < 0.1;
  const sq = (rect.w + rect.h) / 2;
  const rectFinal = isSquare ? { ...rect, w: sq, h: sq } : rect;

  // smoothed free-form: circular moving average, then simplify
  const W = 3, smooth = [];
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0;
    for (let k = -W; k <= W; k++) { const q = P[(i + k + n) % n]; x += q.x; y += q.y; }
    smooth.push({ x: x / (2 * W + 1), y: y / (2 * W + 1) });
  }
  const smoothPts = rdp([...smooth, smooth[0]], 0.8).slice(0, -1);
  const rawPts = rdp([...trimmed, trimmed[0]], 1.5).slice(0, -1);

  // pick the recommendation. Circles, ovals and rectangles are convex, so a
  // stroke with an inward waist (figure-8, kidney) must stay free-form:
  // snapping it would fill the waist and overstate the footprint.
  const solidity = polyAreaAbs(P) / polyAreaAbs(convexHull(P));
  const convex = solidity >= 0.95;
  let recommended = "smooth";
  const circleOk = convex && circleErr < 0.06 && axisRatio >= 0.9;
  const ovalOk = convex && ellErr < 0.045;
  const rectOk = convex && rectErr < 0.045 && rectFill >= 0.9;
  if (rectOk && (!ovalOk || rectErr < ellErr * 0.75)) recommended = "rect";
  else if (circleOk) recommended = "circle";
  else if (ovalOk) recommended = "oval";

  const big = Math.max(ea, eb), small = Math.min(ea, eb);
  const options = [
    {
      kind: "circle",
      label: (sc) => (sc ? `Circle ⌀ ${(2 * r * sc).toFixed(1)} cm` : "Circle"),
      outline: ellipsePoints(mx, my, r, r, 0),
      toFp: (sc) => ({ type: "circle", dia: +(2 * r * sc).toFixed(2) }),
    },
    {
      kind: "oval",
      label: (sc) => (sc ? `Oval ${(2 * big * sc).toFixed(1)} × ${(2 * small * sc).toFixed(1)} cm` : "Oval"),
      outline: ellipsePoints(mx, my, ea, eb, theta),
      toFp: (sc) => toCmPoly(ellipsePoints(0, 0, big, small, 0), sc),
    },
    {
      kind: "rect",
      label: (sc) => (!sc ? (isSquare ? "Square" : "Rectangle") : isSquare
        ? `Square ${(sq * sc).toFixed(1)} cm`
        : `Rectangle ${(rect.w * sc).toFixed(1)} × ${(rect.h * sc).toFixed(1)} cm`),
      outline: rectPoints(rectFinal),
      toFp: (sc) => ({ type: "rect", w: +(rectFinal.w * sc).toFixed(2), d: +(rectFinal.h * sc).toFixed(2) }),
    },
    { kind: "smooth", label: () => "Smoothed free-form", outline: smoothPts, toFp: (sc) => toCmPoly(smoothPts, sc) },
    { kind: "raw", label: () => "As drawn", outline: rawPts, toFp: (sc) => toCmPoly(rawPts, sc) },
  ];
  return { recommended, options, fit: { circleErr, ellErr, rectErr, rectFill, axisRatio } };
}

/* ---------------- Raster nesting engine ----------------
   The shelf is a grid of RES-cm cells stored as bit rows (32 cells per number),
   so testing whether a pot fits is a few AND operations per row.
   - Walls (eroded for wall clearance), posts and placed pots are marked as taken.
   - The pot being placed is grown by the full gap, so two pots never come
     closer than the gap (placed pots are stored at their true size).
   - Each pot tries 16 angles. Among the spots nearest the fill direction, it
     takes the one that touches the most neighbours and walls, which nests
     pots tightly instead of leaving slivers.
   - A shelf is filled from four directions and the fullest result is kept. */

const cellCache = new Map();
const popcount = (v) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

function rotationsFor(fp) {
  if (fp.type === "circle") return [0];
  if (fp.type === "rect") return [0, 90, 15, 30, 45, 60, 75, 105, 120, 135, 150, 165];
  const out = [];
  for (let a = 0; a < 360; a += 22.5) out.push(a);
  return out;
}

// Bit-row form of a set of cells (offsets from the pot's centre cell), with all 32 shifts precomputed.
function toBitKernel(cells) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of cells) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const rows = maxY - minY + 1, width = maxX - minX + 1, words = Math.ceil(width / 32);
  const base = new Uint32Array(rows * words);
  for (const [x, y] of cells) { const c = x - minX; base[(y - minY) * words + (c >> 5)] |= 1 << (c & 31); }
  const sw = words + 1, shifted = [];
  for (let s = 0; s < 32; s++) {
    const out = new Uint32Array(rows * sw);
    for (let r = 0; r < rows; r++)
      for (let k = 0; k <= words; k++) {
        const cur = k < words ? base[r * words + k] : 0, prev = k > 0 ? base[r * words + k - 1] : 0;
        out[r * sw + k] = s === 0 ? cur : ((cur << s) | (prev >>> (32 - s))) >>> 0;
      }
    shifted.push(out);
  }
  // a cell near the middle, checked first: rejects most taken spots in one step
  let probe = cells[0], bd = Infinity;
  const mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
  for (const c of cells) { const d = (c[0] - mx) ** 2 + (c[1] - my) ** 2; if (d < bd) { bd = d; probe = c; } }
  return { minX, maxX, minY, maxY, rows, sw, shifted, probe, cells };
}

// The pot at one angle: its true cells, its gap-grown cells, and a 1-cell ring around those (for contact).
// Distance (cm) from a point to a footprint's outline, in the pot's own frame; 0 inside.
function distToFp(fp, x, y) {
  if (fp.type === "circle") return Math.max(0, Math.hypot(x, y) - fp.dia / 2);
  if (fp.type === "rect") { const dx = Math.max(0, Math.abs(x) - fp.w / 2), dy = Math.max(0, Math.abs(y) - fp.d / 2); return Math.hypot(dx, dy); }
  if (pointInFp(fp, x, y)) return 0;
  const P = fp.pts; let best = Infinity;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const ax = P[j].x, ay = P[j].y, bx = P[i].x - ax, by = P[i].y - ay, L = bx * bx + by * by;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / L)) : 0;
    const d = Math.hypot(x - ax - t * bx, y - ay - t * by); if (d < best) best = d;
  }
  return best;
}

// Half a cell's diagonal: every point of the shelf lies within this of some cell centre.
const HALF_DIAG = (RES * Math.SQRT2) / 2;

// Kernels for one pot at one rotation, built from true distances:
//   body: cells whose centre lies inside the pot - stamped when placed
//   test: cells within (gap - HALF_DIAG) of the pot - must all be free
//   ring: a band just outside "test", used to score how snugly a spot hugs its neighbours
// These are deliberately generous: the grid only refuses spots that are certainly too close
// (a body cell of one pot within gap - HALF_DIAG of another means a real gap under 0.6 cm),
// so no good spot is lost to rounding. Every spot the grid allows is then confirmed with
// exact geometry (exactClear) before a pot is placed.
function potKernel(fp, rotDeg, gap, cacheKey) {
  const key = `${cacheKey}|${rotDeg}|${gap}`;
  if (cellCache.has(key)) return cellCache.get(key);
  if (cellCache.size > 4000) cellCache.clear(); // keep memory bounded across long sessions
  const reach = Math.max(0, gap - HALF_DIAG), ringReach = reach + 1.5 * RES;
  const R = fpMaxDim(fp) / 2 + ringReach + RES;
  const n = Math.ceil(R / RES) + 1, size = 2 * n + 1;
  const rad = (-rotDeg * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
  const bodyCells = [], testCells = [], ringCells = [];
  let rIn = Infinity, centreIn = false;
  for (let gy = -n; gy <= n; gy++)
    for (let gx = -n; gx <= n; gx++) {
      const wx = gx * RES, wy = gy * RES;
      const d = distToFp(fp, wx * c - wy * s, wx * s + wy * c);
      if (d <= 0) bodyCells.push([gx, gy]);
      if (d <= reach) { testCells.push([gx, gy]); if (!gx && !gy) centreIn = true; }
      else {
        const r0 = Math.hypot(gx, gy); if (r0 < rIn) rIn = r0;
        if (d <= ringReach) ringCells.push([gx, gy]);
      }
    }
  if (!bodyCells.length) bodyCells.push([0, 0]);
  if (!testCells.length) testCells.push([0, 0]);
  const k = { body: bodyCells, test: toBitKernel(testCells), ring: toBitKernel(ringCells), rIn: centreIn ? rIn : 0 };
  cellCache.set(key, k);
  return k;
}

/* Exact clearance check, in cm. Shapes: { c: true, x, y, r } for round pots, and
   { x, y, r, loc, maxEdge } otherwise, where loc is the outline relative to (x, y)
   (resampled so no edge is longer than maxEdge) and r its bounding radius. */
const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
const cross = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
const segsCross = (ax, ay, bx, by, cx, cy, dx, dy) =>
  (cross(ax, ay, bx, by, cx, cy) > 0) !== (cross(ax, ay, bx, by, dx, dy) > 0) &&
  (cross(cx, cy, dx, dy, ax, ay) > 0) !== (cross(cx, cy, dx, dy, bx, by) > 0);
// is world point (x, y) inside shape S?
function insideShape(S, x, y) {
  if (S.c) return Math.hypot(x - S.x, y - S.y) <= S.r;
  const P = S.loc, u = x - S.x, v = y - S.y; let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if ((P[i].y > v) !== (P[j].y > v) && u < ((P[j].x - P[i].x) * (v - P[i].y)) / (P[j].y - P[i].y) + P[i].x) ins = !ins;
  return ins;
}
// distance from world point (x, y) to shape S (0 inside)
function pointShapeDist(S, x, y) {
  if (S.c) return Math.max(0, Math.hypot(x - S.x, y - S.y) - S.r);
  if (insideShape(S, x, y)) return 0;
  const P = S.loc, u = x - S.x, v = y - S.y; let m = Infinity;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const d = segDist(u, v, P[j].x, P[j].y, P[i].x, P[i].y); if (d < m) m = d; }
  return m;
}
// edges of an outline bucketed on a 1 cm grid, so a vertex only meets the few edges near it
const BUCKET = 1;
function edgeBuckets(loc) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of loc) { minX = Math.min(minX, q.x); minY = Math.min(minY, q.y); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y); }
  const nx = Math.floor((maxX - minX) / BUCKET) + 1, ny = Math.floor((maxY - minY) / BUCKET) + 1;
  const cells = Array.from({ length: nx * ny }, () => []);
  for (let i = 0; i < loc.length; i++) {
    const a = loc[i], b = loc[(i + 1) % loc.length];
    const x0 = Math.floor((Math.min(a.x, b.x) - minX) / BUCKET), x1 = Math.floor((Math.max(a.x, b.x) - minX) / BUCKET);
    const y0 = Math.floor((Math.min(a.y, b.y) - minY) / BUCKET), y1 = Math.floor((Math.max(a.y, b.y) - minY) / BUCKET);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells[y * nx + x].push(i);
  }
  return { minX, minY, nx, ny, cells };
}
// does any vertex of A come within lim of B's outline?
function vertsNear(A, B, lim) {
  const ox = A.x - B.x, oy = A.y - B.y, P = A.loc, Q = B.loc, H = B.hash, n = Q.length;
  const reach = B.r + lim, r2 = reach * reach;
  for (const q of P) {
    const u = q.x + ox, v = q.y + oy;
    if (u * u + v * v > r2) continue;
    const x0 = Math.max(0, Math.floor((u - lim - H.minX) / BUCKET)), x1 = Math.min(H.nx - 1, Math.floor((u + lim - H.minX) / BUCKET));
    const y0 = Math.max(0, Math.floor((v - lim - H.minY) / BUCKET)), y1 = Math.min(H.ny - 1, Math.floor((v + lim - H.minY) / BUCKET));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        for (const i of H.cells[y * H.nx + x]) {
          const a = Q[i], b = Q[(i + 1) % n];
          if (segDist(u, v, a.x, a.y, b.x, b.y) < lim) return true;
        }
  }
  return false;
}
// true if the two shapes are at least `lim` apart
function apart(A, B, lim) {
  const cd = Math.hypot(A.x - B.x, A.y - B.y);
  if (cd - A.r - B.r >= lim) return true;
  if (A.c && B.c) return cd - A.r - B.r >= lim - 1e-9;
  if (A.c) return pointShapeDist(B, A.x, A.y) - A.r >= lim - 1e-9;
  if (B.c) return pointShapeDist(A, B.x, B.y) - B.r >= lim - 1e-9;
  // between two outlines that don't cross, the closest pair always includes a vertex
  if (vertsNear(A, B, lim - 1e-9) || vertsNear(B, A, lim - 1e-9)) return false;
  // one wholly inside the other
  if (insideShape(B, A.x + A.loc[0].x, A.y + A.loc[0].y) || insideShape(A, B.x + B.loc[0].x, B.y + B.loc[0].y)) return false;
  // crossing edges always leave a vertex within half an edge of the other outline, so the
  // vertex test already caught them unless edges are longer than 2 * lim (tiny gaps only)
  if (Math.max(A.maxEdge, B.maxEdge) < 2 * lim) return true;
  const P = A.loc, Q = B.loc, ox = A.x - B.x, oy = A.y - B.y;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    for (let k = 0, l = Q.length - 1; k < Q.length; l = k++)
      if (segsCross(P[j].x + ox, P[j].y + oy, P[i].x + ox, P[i].y + oy, Q[l].x, Q[l].y, Q[k].x, Q[k].y)) return false;
  return true;
}
const MAX_EDGE = 1; // cm
const localPtsCache = new Map();
function placedShape(pot, key, rot, x, y) {
  const fp = pot.footprint;
  if (fp.type === "circle") return { c: true, x, y, r: fp.dia / 2 };
  const ck = `${key}|${rot}`;
  let L = localPtsCache.get(ck);
  if (!L) {
    const base = fp.type === "rect" ? [{ x: -fp.w / 2, y: -fp.d / 2 }, { x: fp.w / 2, y: -fp.d / 2 }, { x: fp.w / 2, y: fp.d / 2 }, { x: -fp.w / 2, y: fp.d / 2 }] : fp.pts;
    const r = (rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const loc = [];
    let maxEdge = 0;
    for (let i = 0; i < base.length; i++) {
      const a = base[i], b = base[(i + 1) % base.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(len / MAX_EDGE));
      maxEdge = Math.max(maxEdge, len / n);
      for (let k = 0; k < n; k++) {
        const px = a.x + ((b.x - a.x) * k) / n, py = a.y + ((b.y - a.y) * k) / n;
        loc.push({ x: px * c - py * s, y: px * s + py * c });
      }
    }
    let rr = 0; for (const q of loc) rr = Math.max(rr, Math.hypot(q.x, q.y));
    L = { loc, r: rr, maxEdge, hash: edgeBuckets(loc) };
    localPtsCache.set(ck, L);
  }
  return { x, y, r: L.r, loc: L.loc, maxEdge: L.maxEdge, hash: L.hash };
}
// exact rules: >= 1" from the wall, >= gap from every post and every pot already on this shelf
function exactClear(grid, S) {
  const { kiln, gap } = grid, tol = 1e-6;
  if (kiln.shape === "round") {
    const R = kiln.dia / 2, lim = R - WALL_CLEAR + tol;
    if (Math.hypot(S.x - R, S.y - R) + S.r > lim) {
      if (S.c) return false;
      const ox = S.x - R, oy = S.y - R;
      for (const q of S.loc) if (Math.hypot(q.x + ox, q.y + oy) > lim) return false;
    }
  } else {
    const inside = (x, y, r) => x - r >= WALL_CLEAR - tol && y - r >= WALL_CLEAR - tol && x + r <= kiln.w - WALL_CLEAR + tol && y + r <= kiln.d - WALL_CLEAR + tol;
    if (!inside(S.x, S.y, S.r)) {
      if (S.c) return false;
      for (const q of S.loc) if (!inside(q.x + S.x, q.y + S.y, 0)) return false;
    }
  }
  for (const p of grid.posts) if (!apart(S, p, gap)) return false;
  for (const T of grid.placed) if (!apart(S, T, gap)) return false;
  return true;
}

// a post as an exact outline: 1" square turned to p.angle (degrees), edges resampled like pots
function postShape(p) {
  const a = ((p.angle || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), h = POST_SIDE / 2, n = 3;
  const corners = [[-h, -h], [h, -h], [h, h], [-h, h]], loc = [];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i], [bx, by] = corners[(i + 1) % 4];
    for (let k = 0; k < n; k++) { const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n; loc.push({ x: x * c - y * s, y: x * s + y * c }); }
  }
  return { x: p.x, y: p.y, a, r: h * Math.SQRT2, loc, maxEdge: POST_SIDE / n, hash: edgeBuckets(loc) };
}

function makeGrid(kiln, gap, postCircles, region) {
  const W = kiln.shape === "round" ? kiln.dia : kiln.w;
  const D = kiln.shape === "round" ? kiln.dia : kiln.d;
  const gw = Math.round(W / RES), gd = Math.round(D / RES);
  const wpr = Math.ceil(gw / 32) + 2; // spare words so shifted kernels never read past a row
  const occ = new Uint32Array(gd * wpr);
  const set = (x, y) => { occ[y * wpr + (x >> 5)] |= 1 << (x & 31); };
  // the wall line: a spot is refused only if the pot is certainly closer than WALL_CLEAR to the wall
  const e = Math.max(0, WALL_CLEAR - gap + HALF_DIAG);
  for (let gy = 0; gy < gd; gy++) {
    const outRegion = region && (gy < region.min || gy > region.max);
    for (let gx = 0; gx < gw; gx++) {
      const x = (gx + 0.5) * RES, y = (gy + 0.5) * RES;
      const inside = kiln.shape === "round" ? Math.hypot(x - W / 2, y - W / 2) <= W / 2 - e : x >= e && x <= W - e && y >= e && y <= D - e;
      if (!inside || outRegion) set(gx, gy);
    }
    for (let gx = gw; gx < (wpr - 2) * 32 + 64 && (gx >> 5) < wpr; gx++) set(gx, gy); // beyond the right edge
  }
  // posts: true 1" squares at their own angle (cells whose centre is on the post are taken)
  const posts = postCircles.map(postShape);
  for (const p of posts) {
    const r = p.r, c = Math.cos(p.a), sn = Math.sin(p.a), h = POST_SIDE / 2;
    const x0 = Math.max(0, Math.floor((p.x - r) / RES) - 1), x1 = Math.min(gw - 1, Math.ceil((p.x + r) / RES) + 1);
    const y0 = Math.max(0, Math.floor((p.y - r) / RES) - 1), y1 = Math.min(gd - 1, Math.ceil((p.y + r) / RES) + 1);
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
      const dx = (gx + 0.5) * RES - p.x, dy = (gy + 0.5) * RES - p.y;
      if (Math.abs(dx * c + dy * sn) <= h && Math.abs(-dx * sn + dy * c) <= h) set(gx, gy);
    }
  }
  return { gw, gd, wpr, occ, W, D, set, kiln, gap, posts, placed: [] };
}

const cloneGrid = (g) => ({ ...g, occ: g.occ.slice(), placed: g.placed.slice(), set: null });

function fits(grid, k, cx, cy) {
  const left = cx + k.minX, top = cy + k.minY;
  if (left < 0 || top < 0 || cx + k.maxX >= grid.gw || cy + k.maxY >= grid.gd) return false;
  const px = cx + k.probe[0], py = cy + k.probe[1];
  if (grid.occ[py * grid.wpr + (px >> 5)] & (1 << (px & 31))) return false;
  const wi = left >> 5, sh = k.shifted[left & 31], sw = k.sw, wpr = grid.wpr, occ = grid.occ;
  for (let r = 0; r < k.rows; r++) {
    const base = (top + r) * wpr + wi, kb = r * sw;
    for (let j = 0; j < sw; j++) if (occ[base + j] & sh[kb + j]) return false;
  }
  return true;
}

function contact(grid, ring, cx, cy) {
  const left = cx + ring.minX, top = cy + ring.minY;
  const wi = left >> 5, sh = ring.shifted[((left % 32) + 32) % 32], sw = ring.sw;
  let n = 0;
  for (let r = 0; r < ring.rows; r++) {
    const y = top + r;
    if (y < 0 || y >= grid.gd) { n += 6; continue; } // beyond the shelf counts as touching
    const base = y * grid.wpr + wi, kb = r * sw;
    for (let j = 0; j < sw; j++) { const w = wi + j; if (w >= 0 && w < grid.wpr) n += popcount(grid.occ[base + j] & sh[kb + j]); }
  }
  return n;
}

function stampBody(grid, body, cx, cy) {
  for (const [dx, dy] of body) {
    const x = cx + dx, y = cy + dy;
    if (x >= 0 && y >= 0 && x < grid.gw && y < grid.gd) grid.occ[y * grid.wpr + (x >> 5)] |= 1 << (x & 31);
  }
}

// grid cells ordered by distance from a fill origin (cached per grid size and origin)
const orderCache = new Map();
function cellOrder(gw, gd, ox, oy) {
  const key = `${gw}x${gd}@${ox},${oy}`;
  if (orderCache.has(key)) return orderCache.get(key);
  const idx = new Int32Array(gw * gd), dist = new Float32Array(gw * gd);
  for (let y = 0; y < gd; y++) for (let x = 0; x < gw; x++) { const i = y * gw + x; idx[i] = i; dist[i] = (x - ox) ** 2 + (y - oy) ** 2; }
  idx.sort((a, b) => dist[a] - dist[b]);
  orderCache.set(key, idx);
  return idx;
}

function clearance(grid) {
  const { gw, gd, wpr, occ } = grid, INF = 1e9, dt = new Float32Array(gw * gd), D2 = Math.SQRT2;
  for (let y = 0; y < gd; y++) for (let x = 0; x < gw; x++) dt[y * gw + x] = occ[y * wpr + (x >> 5)] & (1 << (x & 31)) ? 0 : INF;
  for (let y = 0; y < gd; y++) for (let x = 0; x < gw; x++) {
    const i = y * gw + x; let v = dt[i]; if (!v) continue;
    v = Math.min(v, x > 0 ? dt[i - 1] + 1 : 1, y > 0 ? dt[i - gw] + 1 : 1, x > 0 && y > 0 ? dt[i - gw - 1] + D2 : D2, x < gw - 1 && y > 0 ? dt[i - gw + 1] + D2 : D2);
    dt[i] = v;
  }
  for (let y = gd - 1; y >= 0; y--) for (let x = gw - 1; x >= 0; x--) {
    const i = y * gw + x; let v = dt[i]; if (!v) continue;
    v = Math.min(v, x < gw - 1 ? dt[i + 1] + 1 : 1, y < gd - 1 ? dt[i + gw] + 1 : 1, x < gw - 1 && y < gd - 1 ? dt[i + gw + 1] + D2 : D2, x > 0 && y < gd - 1 ? dt[i + gw - 1] + D2 : D2);
    dt[i] = v;
  }
  return dt;
}

// Place one pot; returns {x, y, rot} in cm (its centre) or null. Marks the grid on success.
// identical outlines (duplicates, batch scans) share one set of kernels
const shapeKeys = new WeakMap();
let shapeSeq = 0;
const shapeStrings = new Map();
function shapeKey(fp) {
  let k = shapeKeys.get(fp);
  if (k) return k;
  const str = JSON.stringify(fp);
  k = shapeStrings.get(str);
  if (!k) { k = "s" + ++shapeSeq; shapeStrings.set(str, k); }
  shapeKeys.set(fp, k);
  return k;
}

const CANDIDATES_PER_ANGLE = 6;
function placeOne(grid, pot, gap, origin) {
  const order = cellOrder(grid.gw, grid.gd, origin.x, origin.y);
  const key = shapeKey(pot.footprint);
  const kernels = rotationsFor(pot.footprint).map((rot) => ({ rot, k: potKernel(pot.footprint, rot, gap, key) }));
  // only cells with enough free room around them can hold this pot's centre
  const need = Math.min(...kernels.map((x) => x.k.rIn)) * 0.95;
  const dt = clearance(grid);
  const cand = [];
  for (let i = 0; i < order.length; i++) if (dt[order[i]] >= need) cand.push(order[i]);
  let best = null;
  for (const { rot, k } of kernels) {
    let found = 0, firstDist = -1;
    for (let i = 0; i < cand.length && found < CANDIDATES_PER_ANGLE; i++) {
      const cell = cand[i], cx = cell % grid.gw, cy = (cell - cx) / grid.gw;
      if (dt[cell] < k.rIn * 0.95 || !fits(grid, k.test, cx, cy)) continue;
      const dist = Math.sqrt((cx - origin.x) ** 2 + (cy - origin.y) ** 2);
      if (firstDist >= 0 && dist > firstDist + 6 / RES) break; // stay near the packing front
      // the grid is generous; confirm the spot with exact geometry
      const x = (cx + 0.5) * RES, y = (cy + 0.5) * RES;
      const S = placedShape(pot, key, rot, x, y);
      if (!exactClear(grid, S)) continue;
      if (firstDist < 0) firstDist = dist;
      found++;
      // snug spots score high: touching cells, a little pull towards the fill origin
      const score = contact(grid, k.ring, cx, cy) - 0.35 * dist;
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
  return [{ x: xm, y: y1 }, { x: xm, y: y0 }, { x: 0, y: ym }, { x: 0, y: y0 }];
}

// Pack a whole set (largest first); null if any pot fails in every fill direction.
const singleFitCache = new Map();
function packSequence(pots, kiln, gap, postCircles, region) {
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
function greedyFill(remaining, kiln, gap, postCircles, region, startGrid) {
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
function* squeezeIn(fill, candidates, kiln, gap, postCircles, opts) {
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
function latticeFill(pool, kiln, gap, postCircles) {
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

/* ---------------- Shelf furniture ---------------- */

// Posts are 1" squares turned so a flat face is toward the nearest wall (never a corner):
// in a round kiln each post is turned to its own angle around the centre; in a rectangular
// kiln, and for half-shelf posts along the middle edge, they sit square to the walls.
// `angle` is in degrees; `r` (bounding circle + gap/2) is kept for callers that want a quick bound.
function postObstacles(kiln, gap) {
  const r = POST_R + gap / 2;
  const margin = 0.4;
  if (kiln.shape === "round") {
    const R = kiln.dia / 2;
    const rad = R - POST_SIDE / 2 - margin; // flat face toward the wall, so it can sit this close
    return [45, 135, 225, 315].map((deg) => ({
      x: R + rad * Math.cos((deg * Math.PI) / 180),
      y: R + rad * Math.sin((deg * Math.PI) / 180),
      r, angle: deg, post: true,
    }));
  }
  const inset = POST_SIDE / 2 + margin;
  return [
    { x: inset, y: inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: inset, r, angle: 0, post: true },
    { x: inset, y: kiln.d - inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: kiln.d - inset, r, angle: 0, post: true },
  ];
}

function halfPostObstacles(kiln, gap) {
  const r = POST_R + gap / 2;
  const m = 0.4;
  if (kiln.shape === "round") {
    const R = kiln.dia / 2;
    const rad = R - POST_SIDE / 2 - m;
    const edgeY = R + POST_SIDE / 2 + m + 0.3;
    return [
      { x: R - R * 0.5, y: edgeY, r, angle: 0, post: true },
      { x: R + R * 0.5, y: edgeY, r, angle: 0, post: true },
      { x: R + rad * Math.cos(Math.PI / 3), y: R + rad * Math.sin(Math.PI / 3), r, angle: 60, post: true },
      { x: R + rad * Math.cos((2 * Math.PI) / 3), y: R + rad * Math.sin((2 * Math.PI) / 3), r, angle: 120, post: true },
    ];
  }
  const inset = POST_SIDE / 2 + m;
  return [
    { x: inset, y: kiln.d / 2 + inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: kiln.d / 2 + inset, r, angle: 0, post: true },
    { x: inset, y: kiln.d - inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: kiln.d - inset, r, angle: 0, post: true },
  ];
}

/* ---------------- Layer planner ---------------- */

const layerAllPots = (l) =>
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
  const D = kiln.shape === "round" ? kiln.dia : kiln.d;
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

// Quick plan (greedy only): runs straight through.
function planLoad(pots, kiln, settings) {
  const steps = planSteps(pots, kiln, settings, null);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

// The planner as a generator. With `squeeze` ({ budgetMs, progress }) each shelf, after its
// greedy fill, gets the squeeze-in step to fit extra pots; it yields while working so the app
// can stay responsive and show progress.
function* planSteps(pots, kiln, settings, squeeze) {
  const { gap, headroom, halfShelves } = settings;
  const W = kiln.shape === "round" ? kiln.dia : kiln.w, D = kiln.shape === "round" ? kiln.dia : kiln.d;
  const usable = kiln.shape === "round" ? Math.PI * (W / 2 - WALL_CLEAR) ** 2 : (W - 2 * WALL_CLEAR) * (D - 2 * WALL_CLEAR);
  const squeezeOpts = (n) => ({ budgetMs: squeeze.budgetMs, progress: squeeze.progress, seed: 1009 * (n + 1) });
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
          const sq = yield* squeezeIn(g, g.rest, kiln, gap, [], squeezeOpts(layers.length));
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
      // The jostle works best from the free-form layout (tidy rows are already locked tight),
      // so squeeze that one first; then keep whichever ends fuller (tidy rows on a tie).
      if (squeeze.progress) squeeze.progress.shelf = layers.length + 1;
      const posts = postObstacles(kiln, gap);
      let best = normal;
      if (free) {
        const sq = yield* squeezeIn(free, free.rest, kiln, gap, posts, squeezeOpts(layers.length));
        const cand = { ...free, pots: sq.pots, placements: sq.placements, rest: sq.rest, count: sq.pots.length, squeezed: sq.pots.length - free.pots.length, method: "Free-form" };
        if (cand.count > normal.count) best = cand;
      }
      if (best === rows && rows.rest.length) {
        const sq = yield* squeezeIn(rows, rows.rest, kiln, gap, posts, { ...squeezeOpts(layers.length), budgetMs: squeeze.budgetMs / 2 });
        best = { ...rows, pots: sq.pots, placements: sq.placements, rest: sq.rest, count: sq.pots.length, squeezed: sq.pots.length - rows.pots.length };
      }
      best.tried = normal.tried;
      chosen = best;
    }
    // rest must be computed against the FULL remaining list (pool may be a subset)
    const placedIds = new Set(layerAllPots(chosen).map((p) => p.id));
    chosen.rest = remaining.filter((p) => !placedIds.has(p.id));
    chosen.isBottom = isBottom;
    layers.push(chosen);
    remaining = chosen.rest;
    isBottom = false;
  }

  const placedLayers = [], overflowLayers = [];
  let usedH = IN; // bottom riser posts
  for (const layer of layers) {
    // bottom layer keeps at least a 4" band even if its pots are shorter
    const band = Math.max(layer.tallest + headroom, layer.isBottom ? BOTTOM_MIN : 0);
    const cost = SHELF_T + band;
    layer.band = band;
    if (usedH + cost <= kiln.height + 0.01) { usedH += cost; placedLayers.push(layer); }
    else overflowLayers.push(layer);
  }
  return { layers: placedLayers, overflow: overflowLayers, unplaceable, usedHeight: usedH };
}

/* ---------------- Presets ---------------- */

const PRESET_KILNS = [
  { id: "km818", name: "Skutt KM-818", shape: "round", dia: 44.5, height: 45.7 },
  { id: "km1027", name: "Skutt KM-1027", shape: "round", dia: 59.7, height: 68.6 },
  { id: "e23s", name: "L&L e23S", shape: "round", dia: 59.0, height: 45.7 },
  { id: "top60", name: "Nabertherm Top 60", shape: "round", dia: 41.0, height: 46.0 },
  { id: "te75", name: "Rohde TE 75 MCC", shape: "round", dia: 45.0, height: 46.0 },
  { id: "n100", name: "Nabertherm N 100 (front loader)", shape: "rect", w: 40, d: 53, height: 46 },
];

const POT_COLORS = ["#C4552D", "#3E6B62", "#8A5A83", "#B8860B", "#5B7A9D", "#A0522D", "#6B8E23", "#996663"];

/* ---------------- UI helpers ---------------- */

const cmIn = (cm) => `${cm.toFixed(1)} cm · ${(cm / IN).toFixed(1)}″`;
const today = () => new Date().toISOString().slice(0, 10);

const btnPrimary = {
  background: "var(--clay)", color: "#fff", border: "none", padding: "11px 20px",
  borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
  boxShadow: "0 4px 0 #8f3a1c",
};
const btnGlaze = { ...btnPrimary, background: "var(--glaze)", boxShadow: "0 4px 0 #2c4d46" };
const btnGhost = {
  background: "transparent", color: "var(--ink)", border: "1.5px solid var(--line)",
  padding: "8px 14px", borderRadius: 10, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit",
};
const card = { background: "#fff", border: "1.5px solid var(--line)", borderRadius: 16, padding: 16 };
const labelStyle = { display: "flex", flexDirection: "column", gap: 4, fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted)" };
const inputStyle = { padding: "8px 10px", border: "1.5px solid var(--line)", borderRadius: 10, background: "#fff", fontFamily: "inherit", fontSize: 15, color: "var(--ink)" };

function Num({ label, value, onChange, step = 0.5, min = 0, suffix = "cm", width = 88 }) {
  return (
    <label style={labelStyle}>
      {label}
      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input type="number" step={step} min={min} value={value}
          onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
          style={{ ...inputStyle, width }} />
        <span style={{ fontSize: 12, textTransform: "none", letterSpacing: 0 }}>{suffix}</span>
      </span>
    </label>
  );
}

function Txt({ label, value, onChange, placeholder = "", width = 150, type = "text" }) {
  return (
    <label style={labelStyle}>
      {label}
      <input type={type} value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)} style={{ ...inputStyle, width }} />
    </label>
  );
}

/* ---------------- Footprint rendering ---------------- */

function fpPath(fp, s) {
  if (fp.type === "poly") return fp.pts.map((p, i) => `${i ? "L" : "M"}${(p.x * s).toFixed(1)},${(p.y * s).toFixed(1)}`).join(" ") + " Z";
  return null;
}

function FootprintShape({ fp, plc, s, color, faded, label }) {
  const common = { fill: color, opacity: faded ? 0.42 : 0.88, stroke: "#fff", strokeWidth: 1.5, strokeDasharray: faded ? "5 4" : "0" };
  let shape;
  if (fp.type === "circle") shape = <circle r={(fp.dia / 2) * s} {...common} />;
  else if (fp.type === "rect") shape = <rect x={(-fp.w / 2) * s} y={(-fp.d / 2) * s} width={fp.w * s} height={fp.d * s} rx={2} {...common} />;
  else shape = <path d={fpPath(fp, s)} {...common} />;
  const fs = Math.max(8, Math.min(14, Math.sqrt(fpArea(fp)) * s * 0.4));
  return (
    <g transform={`translate(${plc.x * s} ${plc.y * s})`}>
      <g transform={`rotate(${plc.rot})`}>{shape}</g>
      <text textAnchor="middle" dominantBaseline="central" fill={faded ? "var(--ink)" : "#fff"}
        fontSize={fs} fontWeight={700} style={{ fontFamily: "var(--body)" }}>{label}</text>
    </g>
  );
}

function FootprintThumb({ fp, color, size = 46 }) {
  const m = fpMaxDim(fp) || 1;
  const s = (size - 8) / m;
  return (
    <svg width={size} height={size} viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
      style={{ background: "#EFE4D3", borderRadius: 10, border: "1.5px solid var(--line)", flexShrink: 0 }}>
      {fp.type === "circle" && <circle r={(fp.dia / 2) * s} fill={color} opacity={0.85} />}
      {fp.type === "rect" && <rect x={(-fp.w / 2) * s} y={(-fp.d / 2) * s} width={fp.w * s} height={fp.d * s} rx={2} fill={color} opacity={0.85} />}
      {fp.type === "poly" && <path d={fpPath(fp, s)} fill={color} opacity={0.85} />}
    </svg>
  );
}

/* ---------------- Live object segmentation ----------------
   1. Background model: a smooth lighting gradient (plane) is fitted to the
      frame's border pixels for each channel, so a table that is brighter at
      one end is still "background" everywhere.
   2. Each pixel's difference from the modelled background weights colour
      (chroma) above brightness, and darkening (shadows) below brightening.
   3. The threshold is chosen per frame with Otsu's method, scaled by the
      sensitivity slider, with a floor so an empty table finds nothing.
   4. The mask is opened (removes specks and thin bridges), holes are filled,
      and the component that is large, central and clear of the frame edge wins.
   Returns { contour (normalised 0-1 points), mask, w, h } or { contour: null, ... } */
function segmentFrame(data, w, h, sensitivity = 50) {
  const N = w * h;
  const Y = new Float32Array(N), Cr = new Float32Array(N), Cb = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = data[4 * i], g = data[4 * i + 1], b = data[4 * i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    Y[i] = y; Cr[i] = r - y; Cb[i] = b - y;
  }

  // border ring samples (3 px wide)
  const ring = [];
  const bw = 3;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (x < bw || y < bw || x >= w - bw || y >= h - bw) ring.push(y * w + x);

  // lighting model per channel: v = a + b*u + c*v + d*r2  (gradient + lens vignetting),
  // fitted by least squares over normalised coordinates
  const basis = (i) => {
    const u = (i % w) / w, v = Math.floor(i / w) / h;
    return [1, u, v, ((u - 0.5) ** 2 + (v - 0.5) ** 2) * 2];
  };
  const fitPlane = (vals, idx) => {
    const M = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    for (const i of idx) {
      const b = basis(i), z = vals[i];
      for (let r = 0; r < 4; r++) { for (let c = 0; c < 4; c++) M[r][c] += b[r] * b[c]; M[r][4] += b[r] * z; }
    }
    for (let c = 0; c < 4; c++) {
      let piv = c;
      for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      [M[c], M[piv]] = [M[piv], M[c]];
      if (Math.abs(M[c][c]) < 1e-9) return [M[0][4] / Math.max(1, idx.length), 0, 0, 0];
      for (let r = 0; r < 4; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k < 5; k++) M[r][k] -= f * M[c][k];
      }
    }
    return [0, 1, 2, 3].map((r) => M[r][4] / M[r][r]);
  };
  const planeAt = (p, i) => { const b = basis(i); return p[0] + p[1] * b[1] + p[2] * b[2] + p[3] * b[3]; };

  const diff = (i, pY, pR, pB) => {
    const dY = Y[i] - planeAt(pY, i);
    const dC = Math.hypot(Cr[i] - planeAt(pR, i), Cb[i] - planeAt(pB, i));
    // shadows only darken: count darkening at half weight
    return 1.4 * dC + (dY > 0 ? 0.7 * dY : 0.35 * -dY);
  };

  // robust fit: fit on the whole ring, drop the worst quarter (objects touching the edge), refit
  let pY = fitPlane(Y, ring), pR = fitPlane(Cr, ring), pB = fitPlane(Cb, ring);
  const ranked = ring.map((i) => [i, diff(i, pY, pR, pB)]).sort((a, b) => a[1] - b[1]);
  const keep = ranked.slice(0, Math.floor(ranked.length * 0.75)).map((r) => r[0]);
  pY = fitPlane(Y, keep); pR = fitPlane(Cr, keep); pB = fitPlane(Cb, keep);

  const D = new Float32Array(N);
  const hist = new Float64Array(256);
  for (let i = 0; i < N; i++) {
    const d = diff(i, pY, pR, pB);
    D[i] = d;
    hist[Math.min(255, Math.max(0, Math.round(d)))]++;
  }

  // Otsu threshold on the difference histogram
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, otsu = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = N - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; otsu = t; }
  }
  // background noise level: spread of the border ring's differences
  const ringD = keep.map((i) => D[i]).sort((a, b) => a - b);
  const noise = ringD[Math.floor(ringD.length * 0.95)] || 0;
  // sensitivity 0..100: higher = picks up fainter objects
  const k = Math.pow(2, (50 - sensitivity) / 30);
  const thr = Math.max(otsu * k, noise * 2.5, 16);

  let mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) mask[i] = D[i] > thr ? 1 : 0;

  // morphological open (3x3): erode then dilate
  const morph = (src, erode) => {
    const out = new Uint8Array(N);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = erode ? 1 : 0;
        for (let dy = -1; dy <= 1 && (erode ? v : !v); dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            const s = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : src[yy * w + xx];
            if (erode && !s) { v = 0; break; }
            if (!erode && s) { v = 1; break; }
          }
        out[y * w + x] = v;
      }
    return out;
  };
  mask = morph(morph(mask, true), false);

  // fill holes: background reachable from the border stays background
  const outside = new Uint8Array(N);
  const stack = new Int32Array(N);
  let sp = 0;
  for (const i of ring) if (!mask[i] && !outside[i]) { outside[i] = 1; stack[sp++] = i; }
  while (sp) {
    const cur = stack[--sp], x = cur % w;
    const nb = [x > 0 ? cur - 1 : -1, x < w - 1 ? cur + 1 : -1, cur - w, cur + w];
    for (const n of nb) if (n >= 0 && n < N && !mask[n] && !outside[n]) { outside[n] = 1; stack[sp++] = n; }
  }
  for (let i = 0; i < N; i++) if (!outside[i]) mask[i] = 1;

  // connected components; score = size, penalised for touching the edge and for distance from centre
  const lab = new Int32Array(N);
  let id = 0, bestId = 0, bestScore = 0;
  for (let i = 0; i < N; i++) {
    if (!mask[i] || lab[i]) continue;
    id++; sp = 0; stack[sp++] = i; lab[i] = id;
    let size = 0, edge = 0, sx = 0, sy = 0, sumD = 0;
    while (sp) {
      const cur = stack[--sp], x = cur % w, y = (cur - x) / w;
      size++; sx += x; sy += y; sumD += D[cur];
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge++;
      if (x > 0 && mask[cur - 1] && !lab[cur - 1]) { lab[cur - 1] = id; stack[sp++] = cur - 1; }
      if (x < w - 1 && mask[cur + 1] && !lab[cur + 1]) { lab[cur + 1] = id; stack[sp++] = cur + 1; }
      if (y > 0 && mask[cur - w] && !lab[cur - w]) { lab[cur - w] = id; stack[sp++] = cur - w; }
      if (y < h - 1 && mask[cur + w] && !lab[cur + w]) { lab[cur + w] = id; stack[sp++] = cur + w; }
    }
    if (size < N * 0.01 || size > N * 0.8) continue;
    if (sumD / size < Math.max(28, noise * 3.5)) continue; // too faint to be a real object
    const off = Math.hypot(sx / size / w - 0.5, sy / size / h - 0.5) / 0.71; // 0 centre .. 1 corner
    const score = size * (edge > 0 ? 0.15 : 1) * (1 - 0.5 * off);
    if (score > bestScore) { bestScore = score; bestId = id; }
  }

  const finalMask = new Uint8Array(N);
  if (!bestId) return { contour: null, mask: finalMask, w, h };
  for (let i = 0; i < N; i++) finalMask[i] = lab[i] === bestId ? 1 : 0;

  // trace the outer boundary (Moore neighbour tracing)
  let sx = -1, sy = -1;
  outer: for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (finalMask[y * w + x]) { sx = x; sy = y; break outer; }
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const pts = [];
  // the raster scan reached the start pixel moving east, so begin facing east (clockwise sweep)
  let cx = sx, cy = sy, dir = 0, firstDir = -1;
  for (let step = 0; step < 4 * N; step++) {
    let nd = -1;
    for (let i = 0; i < 8; i++) {
      const d = (dir + 5 + i) % 8;
      const nx = cx + dirs[d][0], ny = cy + dirs[d][1];
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && finalMask[ny * w + nx]) { nd = d; break; }
    }
    if (nd < 0) break; // isolated pixel
    // Jacob's criterion: stop only when back at the start about to repeat the first move
    if (cx === sx && cy === sy && firstDir >= 0 && nd === firstDir) break;
    if (firstDir < 0) firstDir = nd;
    pts.push({ x: cx + 0.5, y: cy + 0.5 });
    cx += dirs[nd][0]; cy += dirs[nd][1]; dir = nd;
  }
  if (pts.length < 8) return { contour: null, mask: finalMask, w, h };
  return { contour: rdp(pts, 0.8).map((p) => ({ x: p.x / w, y: p.y / h })), mask: finalMask, w, h };
}

/* ---------------- AI outlining (on-device) ----------------
   Google MediaPipe's interactive segmenter with the MagicTouch model:
   given a photo and a tap or scribble on the object, it returns a mask of
   that object. Runs entirely on the phone (WebAssembly); no uploads, no
   per-use cost. Loaded on demand; if it can't load, the colour outline and
   hand tracing keep working. */

// where the model and WebAssembly files are served from (set by the host page)
const aiBase = () => (typeof window !== "undefined" && window.KILN_AI_BASE) || "/ai/";
const AI_MAX_SIDE = 768; // the model works at 768 px; larger photos only cost time

let segmenterPromise = null;
function getSegmenter() {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const { InteractiveSegmenter } = await import("@mediapipe/tasks-vision");
      const base = aiBase();
      // the model file, or a base64 text copy for hosts that only serve text types
      const name = (typeof window !== "undefined" && window.KILN_AI_MODEL) || "magic_touch.tflite";
      const res = await fetch(base + name);
      if (!res.ok) throw new Error("model " + res.status);
      let model;
      if (name.endsWith(".txt")) {
        const bin = atob((await res.text()).trim());
        model = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) model[i] = bin.charCodeAt(i);
      } else model = new Uint8Array(await res.arrayBuffer());
      return InteractiveSegmenter.createFromOptions(
        { wasmLoaderPath: base + "vision_wasm_internal.js", wasmBinaryPath: base + "vision_wasm_internal.wasm" },
        { baseOptions: { modelAssetBuffer: model, delegate: "CPU" }, outputConfidenceMasks: true, outputCategoryMask: false });
    })();
    segmenterPromise.catch(() => { segmenterPromise = null; }); // allow a retry later
  }
  return segmenterPromise;
}

// Largest region of the mask that contains (or is nearest to) the seed, holes filled, traced.
function maskToContour(mask, w, h, seed) {
  const N = w * h;
  // flood-fill components, remember each one's size and whether it covers the seed
  const lab = new Int32Array(N), stack = new Int32Array(N);
  let id = 0, best = 0, bestScore = -1;
  const sx = Math.min(w - 1, Math.max(0, Math.round(seed.x * w)));
  const sy = Math.min(h - 1, Math.max(0, Math.round(seed.y * h)));
  for (let i = 0; i < N; i++) {
    if (!mask[i] || lab[i]) continue;
    id++; let sp = 0; stack[sp++] = i; lab[i] = id;
    let size = 0, near = Infinity;
    while (sp) {
      const cur = stack[--sp], x = cur % w, y = (cur - x) / w;
      size++;
      const d = (x - sx) ** 2 + (y - sy) ** 2; if (d < near) near = d;
      if (x > 0 && mask[cur - 1] && !lab[cur - 1]) { lab[cur - 1] = id; stack[sp++] = cur - 1; }
      if (x < w - 1 && mask[cur + 1] && !lab[cur + 1]) { lab[cur + 1] = id; stack[sp++] = cur + 1; }
      if (y > 0 && mask[cur - w] && !lab[cur - w]) { lab[cur - w] = id; stack[sp++] = cur - w; }
      if (y < h - 1 && mask[cur + w] && !lab[cur + w]) { lab[cur + w] = id; stack[sp++] = cur + w; }
    }
    const score = size / (1 + Math.sqrt(near)); // big, and at or near the tap
    if (score > bestScore) { bestScore = score; best = id; }
  }
  if (!best) return null;
  const comp = new Uint8Array(N);
  let area = 0;
  for (let i = 0; i < N; i++) if (lab[i] === best) { comp[i] = 1; area++; }
  if (area < N * 0.005) return null;
  // fill holes (glaze highlights, a bowl's inner well read as separate)
  const outside = new Uint8Array(N); let sp = 0;
  const push = (i) => { if (!comp[i] && !outside[i]) { outside[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (sp) {
    const cur = stack[--sp], x = cur % w;
    if (x > 0) push(cur - 1); if (x < w - 1) push(cur + 1);
    if (cur >= w) push(cur - w); if (cur < N - w) push(cur + w);
  }
  for (let i = 0; i < N; i++) if (!outside[i]) comp[i] = 1;
  // Moore boundary trace (Jacob's stopping rule), as in the live detector
  let tx = -1, ty = -1;
  outer: for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (comp[y * w + x]) { tx = x; ty = y; break outer; }
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const pts = [];
  let cx = tx, cy = ty, dir = 0, firstDir = -1;
  for (let step = 0; step < 4 * N; step++) {
    let nd = -1;
    for (let i = 0; i < 8; i++) {
      const d = (dir + 5 + i) % 8, nx = cx + dirs[d][0], ny = cy + dirs[d][1];
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && comp[ny * w + nx]) { nd = d; break; }
    }
    if (nd < 0) break;
    if (cx === tx && cy === ty && firstDir >= 0 && nd === firstDir) break;
    if (firstDir < 0) firstDir = nd;
    pts.push({ x: cx + 0.5, y: cy + 0.5 });
    cx += dirs[nd][0]; cy += dirs[nd][1]; dir = nd;
  }
  if (pts.length < 8) return null;
  let filled = 0;
  for (let i = 0; i < N; i++) filled += comp[i];
  return { pts: rdp(pts, 0.8), area: filled, raw: pts, fill: comp };
}

// Edge strength per pixel (largest colour-channel Sobel gradient). A real pot
// has a crisp edge against the table; an outline that spills into the table
// runs through soft wood grain, so its edge is weak.
function edgeMap(data, w, h) {
  const E = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      let best = 0;
      for (let c = 0; c < 3; c++) {
        const at = (dx, dy) => data[4 * ((y + dy) * w + x + dx) + c];
        const gx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1);
        const gy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1);
        const m = gx * gx + gy * gy;
        if (m > best) best = m;
      }
      E[y * w + x] = Math.sqrt(best);
    }
  return E;
}

const percentile = (arr, q) => { const a = Array.from(arr).sort((u, v) => u - v); return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : 0; };

// How pot-like a candidate region is: size, border contact, convexity and edge strength.
function scoreRegion(region, w, h, edges, edgeRef) {
  const areaFrac = region.area / (w * h);
  let border = 0;
  const strengths = [];
  for (const p of region.raw) {
    if (p.x < 3 || p.y < 3 || p.x > w - 3 || p.y > h - 3) border++;
    let m = 0;
    const px = Math.floor(p.x), py = Math.floor(p.y);
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const x = px + dx, y = py + dy;
        if (x >= 0 && y >= 0 && x < w && y < h && edges[y * w + x] > m) m = edges[y * w + x];
      }
    strengths.push(m);
  }
  const solidity = polyAreaAbs(region.pts) / Math.max(1, polyAreaAbs(convexHull(region.pts)));
  const contrast = percentile(strengths, 0.3) / Math.max(1, edgeRef); // most of the outline must be a real edge
  const plausible = areaFrac >= 0.01 && areaFrac <= 0.6 && border / region.raw.length < 0.03 && solidity >= 0.8;
  return { areaFrac, solidity, contrast, plausible };
}

/**
 * Outline the object at `roi` in a photo.
 * roi: { point: {x, y} } or { scribble: [{x, y}, ...] }, normalised 0-1.
 * Returns { stroke: [{x, y}] in the photo's own pixels, ms } or throws.
 */
async function aiOutline(photoDataUrl, photoW, photoH, roi, { search = true, onProgress } = {}) {
  const seg = await getSegmenter();
  const img = new Image();
  img.src = photoDataUrl;
  await img.decode();
  const s = Math.min(1, AI_MAX_SIDE / Math.max(photoW, photoH));
  const w = Math.round(photoW * s), h = Math.round(photoH * s);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  canvas.getContext("2d").drawImage(img, 0, 0, w, h);
  const t0 = performance.now();
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const edges = edgeMap(ctx.getImageData(0, 0, w, h).data, w, h);
  const edgeRef = percentile(edges.filter((_, i) => i % 7 === 0), 0.5) || 1; // typical texture level of this photo

  const runAt = (pt) => {
    let conf = null, mw = w, mh = h;
    seg.segment(canvas, roi.scribble && pt === roi.point ? { scribble: roi.scribble } : { keypoint: pt }, (result) => {
      const m = result.confidenceMasks && result.confidenceMasks[0];
      if (m) { conf = m.getAsFloat32Array().slice(); mw = m.width; mh = m.height; }
    });
    if (!conf) return null;
    const bin = new Uint8Array(mw * mh);
    for (let i = 0; i < bin.length; i++) bin[i] = conf[i] > 0.5 ? 1 : 0;
    const region = maskToContour(bin, mw, mh, pt);
    if (!region) return null;
    return { region, mw, mh, ...scoreRegion(region, mw, mh, edges, edgeRef) };
  };

  // From above, the middle of a cup or bowl is its inside, so one point can pick
  // the contents or the inner floor; a point on the rim can spill into the table.
  // Try the point plus a ring of points around it, then keep the most pot-like result.
  const seed = roi.point || roi.scribble[Math.floor(roi.scribble.length / 2)];
  const cands = [];
  const first = runAt(seed);
  if (first) cands.push(first);
  if (search) {
    const minSide = Math.min(w, h);
    const r0 = first && first.plausible ? Math.sqrt(first.region.area / Math.PI) : 0.12 * minSide;
    for (const k of [0.6, 1.35]) {
      for (const deg of [45, 135, 225, 315]) {
        const a = (deg * Math.PI) / 180;
        const pt = { x: seed.x + (k * r0 * Math.cos(a)) / w, y: seed.y + (k * r0 * Math.sin(a)) / h };
        if (pt.x <= 0.02 || pt.y <= 0.02 || pt.x >= 0.98 || pt.y >= 0.98) continue;
        const c = runAt(pt);
        if (c) cands.push(c);
        onProgress?.(cands.length);
        await new Promise((r) => setTimeout(r, 0)); // keep the screen responsive between runs
      }
    }
  }
  const ms = Math.round(performance.now() - t0);
  const good = cands.filter((c) => c.plausible);
  if (!good.length) throw new Error("no object found");
  // Start from the crispest outline. Step out to a larger one only if it is much
  // bigger, contains it, and still has a real edge: the whole cup beats its
  // contents, while "pot plus its shadow" (barely bigger) and a spill into the
  // wood (weak edge) lose.
  let pick = good.reduce((a, b) => (b.contrast > a.contrast ? b : a));
  const bestContrast = pick.contrast;
  const contains = (outer, inner) => {
    if (outer.mw !== inner.mw || outer.mh !== inner.mh) return 0;
    let both = 0;
    for (let i = 0; i < inner.region.fill.length; i++) if (inner.region.fill[i] && outer.region.fill[i]) both++;
    return both / Math.max(1, inner.region.area);
  };
  for (const c of [...good].sort((a, b) => a.areaFrac - b.areaFrac)) {
    if (c.areaFrac >= 1.4 * pick.areaFrac && c.contrast >= 0.6 * bestContrast && contains(c, pick) >= 0.9) pick = c;
  }
  const fx = photoW / pick.mw, fy = photoH / pick.mh;
  return {
    stroke: pick.region.pts.map((p) => ({ x: p.x * fx, y: p.y * fy })), ms, areaFrac: pick.areaFrac,
    tried: cands.length, debug: cands.map((c) => ({ a: +c.areaFrac.toFixed(3), s: +c.solidity.toFixed(2), c: +c.contrast.toFixed(2), ok: c.plausible })),
  };
}

/* ---------------- Measure surface (image + line drag / freehand trace) ---------------- */

function MeasureSurface({ img, mode, lines = [], onLine, onTrace, onTap, busy, contourNorm, overlay, lineColors = ["#3E6B62", "#C4552D", "#8A5A83"] }) {
  const boxRef = useRef(null);
  const [drag, setDrag] = useState(null);
  const [trace, setTrace] = useState([]);
  const rel = (e) => {
    const r = boxRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, bw: r.width, bh: r.height };
  };
  const down = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = rel(e);
    if (mode === "line") setDrag({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
    else setTrace([{ x: p.x, y: p.y }]);
  };
  const move = (e) => {
    if (mode === "line" && drag) { const p = rel(e); setDrag((d) => ({ ...d, x2: p.x, y2: p.y })); }
    else if (mode === "trace" && trace.length) {
      const p = rel(e);
      const last = trace[trace.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 4) setTrace((t) => [...t, { x: p.x, y: p.y }]);
    }
  };
  const up = (e) => {
    const p = rel(e);
    if (mode === "line" && drag) {
      if (Math.hypot(drag.x2 - drag.x1, drag.y2 - drag.y1) > 8) onLine(drag, { w: p.bw, h: p.bh });
      setDrag(null);
    } else if (mode === "trace" && trace.length > 8) {
      onTrace(trace, { w: p.bw, h: p.bh });
      setTrace([]);
    } else {
      // a tap rather than a drawing: hand it to the AI outliner
      if (mode === "trace" && onTap && trace.length > 0 && trace.length <= 3) onTap(trace[0], { w: p.bw, h: p.bh });
      setTrace([]);
    }
  };
  const box = boxRef.current?.getBoundingClientRect();
  return (
    <div ref={boxRef} onPointerDown={down} onPointerMove={move} onPointerUp={up}
      style={{ position: "relative", touchAction: "none", cursor: "crosshair", borderRadius: 14, overflow: "hidden", border: "1.5px solid var(--line)" }}>
      <img src={img} alt="" style={{ width: "100%", display: "block", userSelect: "none", pointerEvents: "none", opacity: busy ? 0.75 : 1, transition: "opacity 0.2s" }} />
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
        {contourNorm && box && (
          <polygon points={contourNorm.map((p) => `${p.x * box.width},${p.y * box.height}`).join(" ")}
            fill="rgba(62,107,98,0.25)" stroke="#3E6B62" strokeWidth={2.5} />
        )}
        {[...lines, ...(drag ? [drag] : [])].map((l, i) => (
          <g key={i}>
            <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={lineColors[i % lineColors.length]} strokeWidth={4} strokeLinecap="round" />
            <circle cx={l.x1} cy={l.y1} r={5} fill={lineColors[i % lineColors.length]} />
            <circle cx={l.x2} cy={l.y2} r={5} fill={lineColors[i % lineColors.length]} />
          </g>
        ))}
        {trace.length > 1 && <polyline points={trace.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#C4552D" strokeWidth={3} />}
      </svg>
      {/* ink-to-shape result: faint original stroke under the refined shape (normalised 0-1 coords) */}
      {overlay && trace.length === 0 && (
        <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} viewBox="0 0 1 1" preserveAspectRatio="none">
          {overlay.raw && (
            <polygon points={overlay.raw.map((p) => `${p.x},${p.y}`).join(" ")} fill="none"
              stroke="#C4552D" strokeWidth={2} strokeDasharray="4 4" opacity={0.7} vectorEffect="non-scaling-stroke" />
          )}
          <polygon points={overlay.shape.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgba(62,107,98,0.28)"
            stroke="#3E6B62" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
    </div>
  );
}

/* ---------------- Scan modal ---------------- */

// Longest side of the tightest box around an outline: what a ruler held
// across the widest part measures (a circle's diameter, a rectangle's long side).
const longSide = (pts) => { const r = minAreaRect(pts); return Math.max(r.w, r.h); };
const fpLongSideCm = (fp) =>
  fp.type === "circle" ? fp.dia : fp.type === "rect" ? Math.max(fp.w, fp.d) : longSide(fp.pts);

function ScanModal({ onClose, onSave, onDiscard, potCount = 0, lastHeight = null, lastScale, onScale, batchMode, onBatchMode, initialPhoto, sizeLock, onSizeLock }) {
  // loading | mode | live | traceReady | trace | size | height | heightPhoto
  // Once a batch has a mode (set by the first saved pot), skip the mode screen entirely.
  const [stage, setStage] = useState(
    initialPhoto ? "loading" : batchMode === "live" ? "live" : batchMode === "trace" ? "traceReady" : "mode");
  const [photo, setPhoto] = useState(null);
  // all outline and scale maths happen in the photo's own pixels, independent of screen size
  const [photoInfo, setPhotoInfo] = useState(null); // { w, h, src: "live" | "photo" }
  const [contourNorm, setContourNorm] = useState(null); // live detector output, normalised 0-1
  const [ink, setInk] = useState(null); // { stroke (photo px), rec: recognizeShape result, source }
  // AI outlining: null = loading, true = ready, false = unavailable here (colour + drawing still work)
  const [aiReady, setAiReady] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStep, setAiStep] = useState(0); // spots checked so far, for the progress note
  const [aiNote, setAiNote] = useState(null);
  const [outlines, setOutlines] = useState({}); // alternative outlines by source: { colour, ai }
  const aiRun = useRef(0); // drops stale AI results when the user moves on
  const [choice, setChoice] = useState(null); // circle | oval | rect | smooth | raw
  const [inkToShape, setInkToShape] = useState(true); // like OneNote's "Ink to Shape" toggle
  // sizing: a photo has no absolute scale, so one piece of size information is needed
  const [sizeMethod, setSizeMethod] = useState(sizeLock || "type"); // type | card | last
  // card / same-as-last carry over to the next pots; this reopens the full choice for one pot
  const [showAllSizing, setShowAllSizing] = useState(false);
  const [saved, setSaved] = useState(false); // this pot has been saved (window stays open)
  const [typedCm, setTypedCm] = useState("");
  const [refLen, setRefLen] = useState(8.56); // credit card long edge
  const [cardScale, setCardScale] = useState(null); // cm per photo px, from the card line
  // No made-up default height: empty and required for the first pot, then the last pot's
  // height carried over in a batch, labelled so it isn't saved by accident.
  const [hVal, setHVal] = useState(lastHeight ?? "");
  const [hFromLast, setHFromLast] = useState(lastHeight != null);
  const [hLines, setHLines] = useState([]);
  const [hPhoto, setHPhoto] = useState(null);
  const [hRef, setHRef] = useState("pot"); // first line in the side photo: pot width or card
  const [sens, setSens] = useState(55); // higher = picks up fainter objects
  const [maskView, setMaskView] = useState(false); // show what the detector "sees"
  const [camError, setCamError] = useState(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const fileRef = useRef(null);
  const hFileRef = useRef(null);
  const videoRef = useRef(null);
  const workRef = useRef(null);
  const maskRef = useRef(null);
  const streamRef = useRef(null);
  const liveContour = useRef(null);
  // refs so moving the slider or toggling the mask view doesn't restart the camera
  const sensRef = useRef(sens);
  const maskViewRef = useRef(maskView);
  useEffect(() => { sensRef.current = sens; }, [sens]);
  useEffect(() => { maskViewRef.current = maskView; }, [maskView]);

  // live camera lifecycle
  useEffect(() => {
    if (stage !== "live") return;
    let interval;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
        interval = setInterval(() => {
          const v = videoRef.current, wc = workRef.current;
          if (!v || !wc || !v.videoWidth) return;
          const sc = 240 / Math.max(v.videoWidth, v.videoHeight);
          const w = Math.max(2, Math.round(v.videoWidth * sc)), h = Math.max(2, Math.round(v.videoHeight * sc));
          wc.width = w; wc.height = h;
          const ctx = wc.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(v, 0, 0, w, h);
          const res = segmentFrame(ctx.getImageData(0, 0, w, h).data, w, h, sensRef.current);
          liveContour.current = res.contour;
          setContourNorm(res.contour);
          // mask view: tint every pixel the detector counts as "object"
          const mc = maskRef.current;
          if (mc) {
            mc.width = w; mc.height = h;
            const mctx = mc.getContext("2d");
            if (maskViewRef.current) {
              const img = mctx.createImageData(w, h);
              for (let i = 0; i < w * h; i++) {
                if (res.mask[i]) { img.data[4 * i] = 62; img.data[4 * i + 1] = 220; img.data[4 * i + 2] = 180; img.data[4 * i + 3] = 150; }
              }
              mctx.putImageData(img, 0, 0);
            } else mctx.clearRect(0, 0, w, h);
          }
        }, 350);
      } catch (err) {
        setCamError("Live camera isn't available here (permission or environment). Use trace mode instead — it opens your camera through the photo picker.");
        setStage("mode");
      }
    })();
    return () => { clearInterval(interval); streamRef.current?.getTracks().forEach((t) => t.stop()); };
  }, [stage]);

  // Run ink-to-shape on an outline (photo px) and preselect the best guess
  const refine = (stroke, source = "drawn") => {
    const rec = recognizeShape(stroke);
    setInk({ stroke, rec, source });
    setOutlines((o) => ({ ...o, [source]: stroke }));
    setChoice(inkToShape ? rec.recommended : "raw");
  };

  // start loading the AI as soon as the scan window opens (cached after the first time)
  useEffect(() => {
    let alive = true;
    getSegmenter().then(() => alive && setAiReady(true)).catch(() => alive && setAiReady(false));
    return () => { alive = false; };
  }, []);

  /* Outline the pot with AI at a point (normalised 0-1) on a photo.
     auto: a guess (centre of the photo or of the colour outline); a result that
     looks like the table rather than a pot is quietly dropped. */
  const runAi = async (dataUrl, info, point, { auto = false } = {}) => {
    const run = ++aiRun.current;
    setAiBusy(true); setAiNote(null); setAiStep(0);
    await new Promise((r) => setTimeout(r, 30)); // let "Finding the pot…" paint first
    try {
      const r = await aiOutline(dataUrl, info.w, info.h, { point }, { onProgress: (n) => run === aiRun.current && setAiStep(n) });
      if (run !== aiRun.current) return;
      if (auto && (r.areaFrac > 0.6 || r.areaFrac < 0.01)) return; // looks like the table, not a pot
      refine(r.stroke, "ai");
    } catch (e) {
      if (run !== aiRun.current) return;
      if (!auto) setAiNote(aiReady === false ? "AI outlining isn't available here. Draw around the pot instead." : "Couldn't find a pot there. Tap the middle of the pot, or draw around it.");
    } finally {
      if (run === aiRun.current) setAiBusy(false);
    }
  };

  const captureLive = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const W = v.videoWidth, H = v.videoHeight;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    c.getContext("2d").drawImage(v, 0, 0);
    const dataUrl = c.toDataURL("image/jpeg", 0.85);
    const info = { w: W, h: H, src: "live" };
    setPhoto(dataUrl);
    setPhotoInfo(info);
    setOutlines({});
    const live = liveContour.current;
    if (live) {
      // show the colour outline straight away, then let the AI refine it
      refine(live.map((p) => ({ x: p.x * W, y: p.y * H })), "colour");
      const cx = live.reduce((t, p) => t + p.x, 0) / live.length, cy = live.reduce((t, p) => t + p.y, 0) / live.length;
      runAi(dataUrl, info, { x: cx, y: cy }, { auto: true });
    } else {
      setInk(null); setChoice(null); // nothing detected: the user taps the pot on the photo
    }
    setContourNorm(null);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    setStage("trace");
  };

  // load a top-down photo and go straight to tracing
  const loadPhoto = (dataUrl) => {
    const img = new Image();
    img.onload = () => {
      const info = { w: img.naturalWidth, h: img.naturalHeight, src: "photo" };
      setPhoto(dataUrl);
      setPhotoInfo(info);
      setInk(null); setChoice(null); setCardScale(null); setOutlines({}); setAiNote(null);
      setStage("trace"); // the photo opens clean: an outline appears only after the user taps the pot
    };
    img.src = dataUrl;
  };

  // a photo taken from the "next pot" button on the pots page arrives ready to trace
  useEffect(() => { if (initialPhoto) loadPhoto(initialPhoto); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Picker cancelled while waiting for the next pot: close the window and return to
  // the pots list, whose button opens the camera directly. (React doesn't attach the
  // "cancel" event to file inputs, so it is added by hand. Browsers without it keep
  // the "Next pot" screen as a fallback.)
  const stageRef = useRef(stage);
  useEffect(() => { stageRef.current = stage; }, [stage]);
  useEffect(() => {
    const input = fileRef.current;
    if (!input) return;
    const onCancel = () => { if (stageRef.current === "traceReady") onClose(); };
    input.addEventListener("cancel", onCancel);
    return () => input.removeEventListener("cancel", onCancel);
  }, [onClose]);

  const handleFile = (e, forHeight) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (forHeight) { setHPhoto(reader.result); setHLines([]); return; }
      loadPhoto(reader.result);
    };
    reader.readAsDataURL(f);
    e.target.value = "";
  };

  // screen px on the displayed photo -> the photo's own px
  const toPhotoPx = (box) => photoInfo.w / box.w;

  const onTapPhoto = (pt, box) => {
    if (!photo || !photoInfo) return;
    if (aiReady === false) { setAiNote("AI outlining isn't available here. Draw around the pot instead."); return; }
    runAi(photo, photoInfo, { x: pt.x / box.w, y: pt.y / box.h });
  };

  const onTraceDone = (pts, box) => {
    aiRun.current++; setAiBusy(false); setAiNote(null); // a hand drawing wins over any pending AI result
    const f = toPhotoPx(box);
    refine(pts.map((p) => ({ x: p.x * f, y: p.y * f })));
  };

  const onCardLine = (line, box) => {
    const len = Math.hypot(line.x2 - line.x1, line.y2 - line.y1) * toPhotoPx(box);
    setCardScale(refLen / len);
  };

  const toggleInkToShape = () => {
    const next = !inkToShape;
    setInkToShape(next);
    if (ink) setChoice(next ? ink.rec.recommended : "raw");
  };

  const chosen = ink && choice ? ink.rec.options.find((o) => o.kind === choice) : null;
  // a remembered scale only transfers to an image from the same camera mode and resolution
  const lastUsable = lastScale && photoInfo && lastScale.src === photoInfo.src && lastScale.w === photoInfo.w ? lastScale.value : null;
  const scale = useMemo(() => {
    if (!chosen) return null;
    if (sizeMethod === "type") { const t = parseFloat(typedCm); return t > 0 ? t / longSide(chosen.outline) : null; }
    if (sizeMethod === "card") return cardScale;
    if (sizeMethod === "last") return lastUsable;
    return null;
  }, [chosen, sizeMethod, typedCm, cardScale, lastUsable]);
  const chosenFp = useMemo(() => (chosen && scale ? chosen.toFp(scale) : null), [chosen, scale]);
  const norm = (pts) => pts.map((p) => ({ x: p.x / photoInfo.w, y: p.y / photoInfo.h }));
  const clearInk = () => { aiRun.current++; setAiBusy(false); setInk(null); setChoice(null); setOutlines({}); };

  const goSize = () => {
    // "same as last pot" carries on without asking (when the scale transfers to this photo)
    if (sizeLock === "last" && lastUsable && !showAllSizing) { setSizeMethod("last"); setStage("height"); return; }
    // "card" carries on: go straight to marking the card on the new photo
    if (sizeLock === "card" && !showAllSizing) setSizeMethod("card");
    else if (sizeMethod === "last" && !lastUsable) setSizeMethod("type");
    setStage("size");
  };
  const changeSizing = () => { setShowAllSizing(true); setStage("size"); };

  const potWidthCm = chosenFp ? fpLongSideCm(chosenFp) : null;
  const hRefCm = hRef === "pot" && potWidthCm ? potWidthCm : refLen;
  const onHeightLine = (line) => {
    const next = [...hLines, line];
    setHLines(next);
    if (next.length === 2) {
      const px = (l) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
      setHVal(+((px(next[1]) / px(next[0])) * hRefCm).toFixed(1)); setHFromLast(false);
      setStage("height");
    }
  };

  const resetPot = () => {
    aiRun.current++; setAiBusy(false); setAiNote(null); setOutlines({});
    setPhoto(null); setPhotoInfo(null); setContourNorm(null); setInk(null); setChoice(null);
    setTypedCm(""); setCardScale(null);
    setHLines([]); setHPhoto(null);
    setShowAllSizing(false); setSaved(false);
  };

  // Start capturing the next pot in the given mode. Called from a tap, so the
  // photo picker is allowed to open straight away.
  const startCapture = (mode) => {
    resetPot();
    if (mode === "live") { setCamError(null); setStage("live"); }
    else { setStage("traceReady"); fileRef.current?.click(); }
  };

  // discreet mode switch: changes the batch mode and restarts capture in it
  const switchMode = (mode) => {
    onBatchMode(mode);
    startCapture(mode);
  };

  // the batch's capture mode: fixed by the first saved pot
  const currentMode = () => batchMode || (photoInfo?.src === "live" ? "live" : "trace");

  // Save this pot once. The first saved pot fixes the batch mode; card and
  // same-as-last sizing carry over to the next pots, typed sizing asks again.
  const heightOk = parseFloat(hVal) > 0;
  const commit = () => {
    if (saved || !heightOk) return;
    onSave({ footprint: chosenFp, h: parseFloat(hVal), photo, heightPhoto: hPhoto });
    // remember this photo's scale for "same as last pot" (useful with the phone on a stand)
    onScale({ value: scale, src: photoInfo.src, w: photoInfo.w });
    onBatchMode(currentMode());
    onSizeLock(sizeMethod === "type" ? null : sizeMethod);
    setSaved(true);
  };

  // Scan next: save if needed, then straight back to the camera
  const scanNext = () => {
    if (!heightOk) return;
    const mode = currentMode();
    commit();
    startCapture(mode);
    setHFromLast(true); // the next pot starts from this height, labelled as such
    setSavedFlash(true); setTimeout(() => setSavedFlash(false), 1800);
  };

  const closeWindow = () => {
    if (stage === "height" && !saved && chosenFp && heightOk)
      onDiscard?.({ footprint: chosenFp, h: parseFloat(hVal), photo, heightPhoto: hPhoto });
    onClose();
  };

  // where this pot is in the capture: Shape -> Size -> Height
  const stepIndex = { live: 0, traceReady: 0, trace: 0, size: 1, height: 2, heightPhoto: 2 }[stage];

  const banner = (title, tip) => (
    <div style={{ background: "var(--ink)", color: "#F6EFE6", borderRadius: 12, padding: "10px 14px", marginBottom: 10, minHeight: 86, boxSizing: "border-box" }}>
      <div style={{ fontFamily: "var(--display)", fontSize: 16 }}>{title}</div>
      {tip && <div style={{ fontSize: 12.5, opacity: 0.85 }}>{tip}</div>}
    </div>
  );

  const sizeOption = (id, icon, title, sub, body) => {
    const on = sizeMethod === id;
    return (
      <div style={{ ...card, padding: 12, borderColor: on ? "var(--glaze)" : "var(--line)", borderWidth: on ? 2 : 1.5, background: on ? "#F0F5F3" : "#fff" }}>
        <button onClick={() => setSizeMethod(id)} style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", color: "var(--ink)" }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{icon} {title}</div>
          <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.45 }}>{sub}</div>
        </button>
        {on && body && <div style={{ marginTop: 10 }}>{body}</div>}
      </div>
    );
  };

  return (
    // anchored to the top (not centred) so the photo stays put while content below it changes
    <div style={{ position: "fixed", inset: 0, background: "rgba(30,22,16,0.55)", zIndex: 50, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "3vh 14px 14px", backdropFilter: "blur(3px)" }}>
      <div style={{ background: "var(--bisque)", borderRadius: 22, width: "min(560px, 100%)", maxHeight: "94vh", overflowY: "auto", padding: 22, border: "1.5px solid var(--line)", boxShadow: "0 30px 60px rgba(43,34,28,0.35)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 12 }}>
          <h2 style={{ fontFamily: "var(--display)", fontSize: 26, margin: 0 }}>
            Scan a pot {savedFlash && <span role="status" style={{ fontSize: 14, color: "var(--glaze)", fontFamily: "var(--body)" }}>✓ {plural(potCount, "pot")} so far</span>}
          </h2>
          {/* the height screen has its own Close beside Save, so one close control per screen */}
          {stage !== "height" && <button onClick={closeWindow} style={btnGhost}>✕ close</button>}
        </div>

        <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={(e) => handleFile(e, false)} style={{ display: "none" }} />
        <input ref={hFileRef} type="file" accept="image/*" capture="environment" onChange={(e) => handleFile(e, true)} style={{ display: "none" }} />
        <canvas ref={workRef} style={{ display: "none" }} />

        {/* progress through this pot (goal gradient) + discreet mode switch */}
        {stepIndex !== undefined && (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, margin: "-4px 0 8px", fontSize: 11.5, color: "var(--muted)", flexWrap: "wrap" }}>
            <ol aria-label="Steps for this pot" style={{ display: "flex", gap: 4, listStyle: "none", margin: 0, padding: 0, alignItems: "center" }}>
              {["Shape", "Size", "Height"].map((label, i) => (
                <li key={label} aria-current={i === stepIndex ? "step" : undefined} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 18, height: 18, borderRadius: 9, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, fontWeight: 700,
                    background: i < stepIndex ? "var(--glaze)" : i === stepIndex ? "var(--ink)" : "transparent",
                    color: i <= stepIndex ? "#fff" : "var(--muted)", border: i > stepIndex ? "1px solid var(--line)" : "none" }}>{i < stepIndex ? "✓" : i + 1}</span>
                  <span style={{ fontWeight: i === stepIndex ? 700 : 400, color: i === stepIndex ? "var(--ink)" : "var(--muted)" }}>{label}</span>
                  {i < 2 && <span aria-hidden="true" style={{ color: "var(--line)", margin: "0 2px" }}>—</span>}
                </li>
              ))}
            </ol>
            {(stage === "live" || stage === "traceReady" || stage === "trace") && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span>{batchMode ? "Batch mode" : "Mode"}</span>
            <span role="group" aria-label="Capture mode" style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 14, overflow: "hidden", background: "#fff" }}>
              {[["live", "🎥 Live"], ["trace", "✏️ Trace"]].map(([m, label]) => {
                // a live capture being checked is still live mode
                const on = (stage === "live" || (stage === "trace" && photoInfo?.src === "live") ? "live" : "trace") === m;
                return (
                  <button key={m} aria-pressed={on} onClick={() => !on && switchMode(m)} style={{
                    border: "none", padding: "3px 9px", fontSize: 11.5, fontFamily: "inherit", cursor: on ? "default" : "pointer",
                    background: on ? "var(--ink)" : "transparent", color: on ? "var(--bisque)" : "var(--muted)", fontWeight: on ? 700 : 400,
                  }}>{label}</button>
                );
              })}
            </span>
            </span>
            )}
          </div>
        )}

        {stage === "traceReady" && (
          <>
            {banner("Next pot", "Take a top-down photo of the next pot, then trace it.")}
            <button style={{ ...btnPrimary, width: "100%", padding: "16px 20px", fontSize: 16 }} onClick={() => fileRef.current.click()}>
              📷 Take photo of the next pot
            </button>
            <button style={{ ...btnGhost, marginTop: 10 }} onClick={onClose}>done for now</button>
          </>
        )}

        {stage === "mode" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {camError && <div style={{ background: "rgba(224,122,63,0.15)", border: "1px solid var(--ember)", borderRadius: 10, padding: "9px 12px", fontSize: 13 }}>{camError}</div>}
            <button style={{ ...card, textAlign: "left", cursor: "pointer", fontFamily: "inherit" }} onClick={() => { setCamError(null); setStage("live"); }}>
              <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700 }}>🎥 Active camera scan</div>
              <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>Point the camera straight down at the pot on a plain contrasting surface. The outline is detected live — capture when it hugs the pot.</div>
            </button>
            <button style={{ ...card, textAlign: "left", cursor: "pointer", fontFamily: "inherit" }} onClick={() => fileRef.current.click()}>
              <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700 }}>✏️ Photo + trace by hand</div>
              <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>Take a top-down photo, then draw the pot's outline with your finger. Works for any shape — figure-8s, ovals, slab boxes.</div>
            </button>
            <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5 }}>
              No reference card needed — you'll set the size after capturing the shape. For the most precise size, you can still put a credit card beside the pot.
            </div>
          </div>
        )}

        {stage === "live" && (
          <>
            {banner("Live outline detection", contourNorm
              ? "Capture when the outline hugs the pot. The AI tidies it up after capture."
              : aiReady !== false
                ? "Hold the phone level above the pot. No outline yet? Capture anyway and tap the pot."
                : "Hold the phone level above the pot, on a plain surface. Looking for it…")}
            <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", border: "1.5px solid var(--line)" }}>
              <video ref={videoRef} playsInline muted style={{ width: "100%", display: "block" }} />
              <canvas ref={maskRef} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />
              <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} viewBox="0 0 100 100" preserveAspectRatio="none">
                {contourNorm && <polygon points={contourNorm.map((p) => `${p.x * 100},${p.y * 100}`).join(" ")} fill="rgba(62,107,98,0.25)" stroke="#3E6B62" strokeWidth={3} vectorEffect="non-scaling-stroke" />}
              </svg>
            </div>
            <div style={{ marginTop: 10 }}>
              <label style={{ ...labelStyle }}>
                <span style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Sensitivity</span>
                  <span style={{ textTransform: "none", letterSpacing: 0 }}>fewer ← → more</span>
                </span>
                <input type="range" min={25} max={90} value={sens} onChange={(e) => setSens(+e.target.value)} />
              </label>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4, lineHeight: 1.5 }}>
                Shadow included in the outline? Slide left. Part of the pot missing? Slide right.
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
              <button style={{ ...btnPrimary, opacity: contourNorm || aiReady !== false ? 1 : 0.5 }} disabled={!contourNorm && aiReady === false}
                onClick={captureLive}>{contourNorm || aiReady === false ? "📸 Capture outline" : "📸 Capture, then tap the pot"}</button>
              <button style={{ ...btnGhost, ...(maskView ? { background: "var(--glaze)", color: "#fff", borderColor: "var(--glaze)" } : {}) }}
                onClick={() => setMaskView(!maskView)}>👁 mask view</button>
              <button style={btnGhost} onClick={() => setStage("mode")}>back</button>
            </div>
          </>
        )}

        {stage === "trace" && photo && photoInfo && (
          <>
            {aiBusy
              ? banner("✨ Finding the pot…", aiStep > 0 ? `Checking a few spots around it (${Math.min(aiStep, 9)} of 9)` : "The AI is outlining it on your phone.")
              : !ink
                ? (aiReady === false
                    ? banner("Trace the pot", aiNote || "Draw around the widest outline in one stroke. Wobbles get tidied up.")
                    : banner("Tap the pot", aiNote || "The AI outlines it for you. Or draw around it by hand."))
                : banner(
                    choice === ink.rec.recommended && choice !== "raw" && choice !== "smooth"
                      ? `✨ Recognised: ${chosen.label(null)}`
                      : chosen.label(null),
                    aiNote || (ink.source === "ai"
                      ? "Outlined by AI. Not right? Tap the pot again, or draw around it by hand."
                      : "Wrong shape? Tap another option. To redraw, just draw on the photo again."))}

            <MeasureSurface img={photo} mode="trace" onTrace={onTraceDone} onTap={onTapPhoto} busy={aiBusy}
              overlay={ink && chosen ? { raw: choice === "raw" ? null : norm(ink.stroke), shape: norm(chosen.outline) } : null} />

            {/* which outline is in use, with a quiet way back to the other one */}
            {ink && !aiBusy && (ink.source === "ai" || ink.source === "colour") && (outlines.ai && outlines.colour) && (
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, fontSize: 12.5, color: "var(--muted)", flexWrap: "wrap" }}>
                <span>Outline from</span>
                {[["ai", "✨ AI"], ["colour", "Colour detection"]].map(([src, label]) => {
                  const on = ink.source === src;
                  return (
                    <button key={src} aria-pressed={on} onClick={() => !on && refine(outlines[src], src)} style={{
                      padding: "4px 10px", borderRadius: 14, fontSize: 12.5, fontFamily: "inherit", cursor: on ? "default" : "pointer",
                      border: `1px solid ${on ? "var(--ink)" : "var(--line)"}`, background: on ? "var(--ink)" : "#fff", color: on ? "var(--bisque)" : "var(--ink)",
                    }}>{label}</button>
                  );
                })}
              </div>
            )}

            {/* Ink-to-shape toggle */}
            <button onClick={toggleInkToShape} style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", color: "var(--ink)" }}>
              <span style={{ width: 40, height: 22, borderRadius: 11, position: "relative", flexShrink: 0, background: inkToShape ? "var(--glaze)" : "#D8C9B2", transition: "background 0.15s" }}>
                <span style={{ position: "absolute", top: 3, left: inkToShape ? 21 : 3, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left 0.15s", boxShadow: "0 1px 3px rgba(0,0,0,0.3)" }} />
              </span>
              <span style={{ fontSize: 14, fontWeight: 700 }}>✨ Ink to shape</span>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{inkToShape ? "snaps drawings to clean shapes" : "keeps drawings as drawn"}</span>
            </button>

            {/* Shape options */}
            {ink && (
              <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                {ink.rec.options.map((o) => {
                  const on = o.kind === choice;
                  const rec = inkToShape && o.kind === ink.rec.recommended;
                  const name = { circle: "Circle", oval: "Oval", rect: "Rectangle", smooth: "Smoothed", raw: "As drawn" }[o.kind];
                  return (
                    <button key={o.kind} onClick={() => setChoice(o.kind)} style={{
                      padding: "7px 12px", borderRadius: 20, cursor: "pointer", fontFamily: "inherit", fontSize: 13.5, fontWeight: 700,
                      border: `1.5px solid ${on ? "var(--glaze)" : "var(--line)"}`,
                      background: on ? "var(--glaze)" : "#fff", color: on ? "#fff" : "var(--ink)",
                    }}>{rec ? "✨ " : ""}{name}</button>
                  );
                })}
              </div>
            )}

            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              {ink && <button style={btnPrimary} onClick={goSize}>Use this shape →</button>}
              {ink && <button style={btnGhost} onClick={clearInk}>clear</button>}
              <button style={btnGhost} onClick={() => (batchMode ? startCapture(batchMode) : (resetPot(), setStage("mode")))}>retake</button>
            </div>
          </>
        )}

        {stage === "size" && photo && chosen && (
          <>
            {banner(chosenFp ? chosen.label(scale) : "How big is it?",
              chosenFp ? "Looks right? Continue to the height." : "A photo alone can't tell size — a small cup up close looks like a big bowl far away. Pick one way to set it.")}

            {sizeMethod === "card" ? (
              <MeasureSurface img={photo} mode="line" onLine={onCardLine}
                overlay={{ raw: null, shape: norm(chosen.outline) }} />
            ) : (
              <div style={{ display: "flex", justifyContent: "center", padding: 8, background: "#fff", borderRadius: 14, border: "1.5px solid var(--line)" }}>
                {chosenFp ? <ShapePreview fp={chosenFp} /> : (
                  <svg width={170} height={170} viewBox="-85 -85 170 170">
                    {(() => {
                      const pts = chosen.outline, cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
                      const s = 140 / longSide(pts);
                      return <polygon points={pts.map((p) => `${(p.x - cx) * s},${(p.y - cy) * s}`).join(" ")} fill="var(--glaze)" opacity={0.7} stroke="var(--ink)" strokeWidth={1.5} />;
                    })()}
                    <text y={80} textAnchor="middle" fontSize={11} fill="var(--muted)" style={{ fontFamily: "var(--body)" }}>size not set yet</text>
                  </svg>
                )}
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
              {!(sizeLock === "card" && !showAllSizing) && sizeOption("type", "📏", "Type its widest measurement", "Quickest. Measure straight across the widest part with a ruler — for a round pot, that's its diameter.",
                <label style={labelStyle}>
                  Widest measurement
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input type="number" inputMode="decimal" step={0.1} min={0} value={typedCm} placeholder="e.g. 12.5" autoFocus
                      onChange={(e) => setTypedCm(e.target.value)} style={{ ...inputStyle, width: 110 }} />
                    <span style={{ fontSize: 12, textTransform: "none", letterSpacing: 0 }}>cm</span>
                  </span>
                </label>)}
              {sizeOption("card", "💳", "Use a card in the photo", "Most precise, especially for odd shapes. Drag a line along the card's long edge on the photo above.",
                <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
                  <Num label="Card length" value={refLen} onChange={(v) => { setRefLen(v); setCardScale(null); }} step={0.01} />
                  <span style={{ fontSize: 12, color: "var(--muted)", paddingBottom: 9 }}>{cardScale ? "✓ line marked — drag again to redo" : "credit card = 8.56 cm"}</span>
                </div>)}
              {sizeLock === "card" && !showAllSizing && (
                <button onClick={() => setShowAllSizing(true)} style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, color: "var(--glaze)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 12.5 }}>
                  Using the card for this batch · use a different method
                </button>
              )}
              {lastUsable && !(sizeLock === "card" && !showAllSizing) && sizeOption("last", "↻", "Same as last pot", "For batches with the phone on a stand at a fixed height. Only accurate if the camera was the same distance from the shelf.", null)}
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              <button style={{ ...btnPrimary, opacity: chosenFp ? 1 : 0.5 }} disabled={!chosenFp} onClick={() => setStage("height")}>Continue →</button>
              <button style={btnGhost} onClick={() => setStage("trace")}>← shape</button>
            </div>
          </>
        )}

        {stage === "height" && chosenFp && (
          <>
            {banner("Set the height", "A top-down scan can't see height — add it by photo or type it in.")}
            <div style={{ display: "flex", justifyContent: "center", padding: 8, background: "#fff", borderRadius: 14, border: "1.5px solid var(--line)", marginBottom: 12 }}>
              <ShapePreview fp={chosenFp} />
            </div>
            {/* once saved, the pot is edited from its info panel instead */}
            <fieldset disabled={saved} style={{ border: "none", padding: 0, margin: 0, display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap", opacity: saved ? 0.6 : 1 }}>
              <label style={labelStyle}>
                Height
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <input type="number" inputMode="decimal" step={0.1} min={0} value={hVal} placeholder="e.g. 10"
                    autoFocus={!heightOk} aria-invalid={!heightOk}
                    onChange={(e) => { setHVal(e.target.value); setHFromLast(false); }}
                    style={{ ...inputStyle, width: 100, borderColor: heightOk ? "var(--line)" : "var(--ember)" }} />
                  <span style={{ fontSize: 12, textTransform: "none", letterSpacing: 0 }}>cm</span>
                </span>
              </label>
              <button style={btnGhost} onClick={() => { setHLines([]); hFileRef.current.click(); setStage("heightPhoto"); }}>📷 measure from a side photo</button>
            </fieldset>
            {!saved && (heightOk && hFromLast
              ? <p style={{ fontSize: 12.5, color: "var(--glaze)", fontWeight: 700, margin: "8px 0 0" }}>Same height as the last pot. Change it if this one differs.</p>
              : !heightOk && <p style={{ fontSize: 12.5, color: "var(--clay)", margin: "8px 0 0" }}>Enter the height to save this pot.</p>)}
            <p style={{ fontSize: 12, color: "var(--muted)", margin: "10px 0 0" }}>
              Footprint: {describeFp(chosenFp)}
              {sizeMethod === "last" ? ", sized the same as the last pot" : sizeMethod === "card" ? ", sized from the card" : ""}.{" "}
              {saved ? "Edit it any time from the pot's info panel." : (
                <button onClick={changeSizing} style={{ background: "none", border: "none", padding: 0, color: "var(--glaze)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 12 }}>change size</button>
              )}
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
              <button style={btnGhost} onClick={closeWindow}>Close</button>
              <button style={{ ...btnGhost, ...(saved ? { background: "var(--glaze)", color: "#fff", borderColor: "var(--glaze)", cursor: "default" } : { borderColor: "var(--glaze)", color: "var(--glaze)", fontWeight: 700, opacity: heightOk ? 1 : 0.5 }) }}
                disabled={saved || !heightOk} onClick={commit}>{saved ? "✓ Saved" : "Save"}</button>
              <button style={{ ...btnPrimary, flex: 1, minWidth: 150, opacity: heightOk ? 1 : 0.5 }} disabled={!heightOk} onClick={scanNext}>Scan next →</button>
            </div>
          </>
        )}

        {stage === "heightPhoto" && (
          <>
            {banner(
              hPhoto ? (hLines.length === 0 ? "1 · Mark something of known size" : "2 · Mark the height") : "Take a side-on photo",
              hPhoto
                ? (hLines.length === 0
                    ? (hRef === "pot" ? `Drag across the pot's widest point, side to side (${potWidthCm.toFixed(1)} cm).` : `Drag along the card's long edge (${refLen} cm), in the pot's plane.`)
                    : "Drag from the pot's base to its top.")
                : "Photograph the pot from the side, at the pot's mid-height, square on.")}
            {hPhoto ? (
              <>
                {hLines.length === 0 && (
                  <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                    {[["pot", `Pot's width (${potWidthCm.toFixed(1)} cm)`], ["card", `Card (${refLen} cm)`]].map(([id, label]) => (
                      <button key={id} onClick={() => setHRef(id)} style={{
                        padding: "6px 11px", borderRadius: 20, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700,
                        border: `1.5px solid ${hRef === id ? "var(--glaze)" : "var(--line)"}`,
                        background: hRef === id ? "var(--glaze)" : "#fff", color: hRef === id ? "#fff" : "var(--ink)",
                      }}>{label}</button>
                    ))}
                  </div>
                )}
                <MeasureSurface img={hPhoto} mode="line" lines={hLines} onLine={onHeightLine} />
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <button style={btnGhost} onClick={() => setHLines(hLines.slice(0, -1))}>↩ undo line</button>
                  <button style={btnGhost} onClick={() => { setHPhoto(null); hFileRef.current.click(); }}>retake</button>
                  <button style={btnGhost} onClick={() => setStage("height")}>type it instead</button>
                </div>
              </>
            ) : (
              <button style={btnPrimary} onClick={() => hFileRef.current.click()}>📷 Open camera</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ShapePreview({ fp }) {
  const m = fpMaxDim(fp) || 1;
  const s = 140 / m;
  const style = { fill: "var(--glaze)", opacity: 0.7, stroke: "var(--ink)", strokeWidth: 1.5 };
  return (
    <svg width={170} height={170} viewBox="-85 -85 170 170">
      {fp.type === "circle" && <circle r={(fp.dia / 2) * s} {...style} />}
      {fp.type === "rect" && <rect x={(-fp.w / 2) * s} y={(-fp.d / 2) * s} width={fp.w * s} height={fp.d * s} rx={2} {...style} />}
      {fp.type === "poly" && <path d={fpPath(fp, s)} {...style} />}
      <text y={80} textAnchor="middle" fontSize={11} fill="var(--muted)" style={{ fontFamily: "var(--body)" }}>
        {fpArea(fp).toFixed(0)} cm² footprint
      </text>
    </svg>
  );
}

/* ---------------- Pot info panel ---------------- */

function InfoModal({ pot, count, label, onChange, onClose, onRemove }) {
  const fp = pot.footprint;
  const setFp = (patch) => onChange({ footprint: { ...fp, ...patch } });
  const setOwner = (patch) => onChange({ owner: { ...pot.owner, ...patch } });
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(30,22,16,0.55)", zIndex: 50, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "3vh 14px 14px", backdropFilter: "blur(3px)" }}>
      <div style={{ background: "var(--bisque)", borderRadius: 22, width: "min(560px, 100%)", maxHeight: "94vh", overflowY: "auto", padding: 22, border: "1.5px solid var(--line)", boxShadow: "0 30px 60px rgba(43,34,28,0.35)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14 }}>
          <h2 style={{ fontFamily: "var(--display)", fontSize: 26, margin: 0 }}>{pot.name || label}{count > 1 ? ` × ${count}` : ""}</h2>
          <button onClick={onClose} style={btnGhost}>Done</button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {/* identity */}
          <div style={card}>
            <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
              <FootprintThumb fp={fp} color={pot.color} size={64} />
              <Txt label="Name" value={pot.name || ""} placeholder={label} onChange={(v) => onChange({ name: v || null })} />
            </div>
            {count > 1 && (
              <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "10px 0 0" }}>
                {count} identical pieces. Changes here apply to all of them.
              </p>
            )}
          </div>

          {/* dimensions */}
          <div style={card}>
            <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 10 }}>Dimensions</div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
              {fp.type === "circle" && <Num label="Widest Ø" value={fp.dia} onChange={(v) => setFp({ dia: v })} step={0.1} min={0.1} />}
              {fp.type === "rect" && (
                <>
                  <Num label="Width" value={fp.w} onChange={(v) => setFp({ w: v })} step={0.1} min={0.1} />
                  <Num label="Depth" value={fp.d} onChange={(v) => setFp({ d: v })} step={0.1} min={0.1} />
                </>
              )}
              {fp.type === "poly" && (
                <label style={labelStyle}>
                  Resize traced shape
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input type="number" step={1} min={10} value={fp.scale ?? 100}
                      onChange={(e) => {
                        const pct = parseFloat(e.target.value) || 100;
                        setFp({ scale: pct, pts: scalePoly(fp.basePts || fp.pts, pct / 100) });
                      }} style={{ ...inputStyle, width: 80 }} />
                    <span style={{ fontSize: 12, textTransform: "none" }}>%</span>
                  </span>
                </label>
              )}
              <Num label="Height" value={pot.h} onChange={(v) => onChange({ h: v })} step={0.1} min={0.1} />
            </div>
            <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "10px 0 0" }}>
              Footprint: {describeFp(fp)} · {pot.h} cm tall
            </p>
          </div>

          {/* photos */}
          {(pot.photo || pot.heightPhoto) && (
            <div style={card}>
              <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 10 }}>Original capture</div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {pot.photo && (
                  <figure style={{ margin: 0 }}>
                    <img src={pot.photo} alt="top-down" style={{ width: 150, borderRadius: 12, border: "1.5px solid var(--line)", display: "block" }} />
                    <figcaption style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>top-down</figcaption>
                  </figure>
                )}
                {pot.heightPhoto && (
                  <figure style={{ margin: 0 }}>
                    <img src={pot.heightPhoto} alt="side" style={{ width: 150, borderRadius: 12, border: "1.5px solid var(--line)", display: "block" }} />
                    <figcaption style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>side (height)</figcaption>
                  </figure>
                )}
              </div>
            </div>
          )}

          {/* owner details */}
          <div style={card}>
            <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 10 }}>Owner details</div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
              <Txt label="Name" value={pot.owner.name} onChange={(v) => setOwner({ name: v })} placeholder="who made it" />
              <Txt label="Contact" value={pot.owner.contact} onChange={(v) => setOwner({ contact: v })} placeholder="phone / email" />
              <Txt label="Date" type="date" value={pot.owner.date} onChange={(v) => setOwner({ date: v })} width={140} />
            </div>
          </div>

          {/* firing history */}
          <div style={card}>
            <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 8 }}>Firing history</div>
            {pot.firings.length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>Not fired yet. Dates are added automatically when you log a firing from the load plan.</p>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {pot.firings.map((d, i) => (
                  <span key={i} style={{ background: "var(--ink)", color: "var(--bisque)", borderRadius: 20, padding: "4px 12px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: 6 }}>
                    🔥 {d}
                    <button aria-label={`remove firing on ${d}`} onClick={() => onChange({ firings: pot.firings.filter((_, j) => j !== i) })}
                      style={{ background: "none", border: "none", color: "var(--bisque)", cursor: "pointer", fontSize: 13, padding: 0 }}>✕</button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* destructive action kept away from everyday controls (undo is offered afterwards) */}
          <button data-haptic="warning" onClick={() => { onRemove(); onClose(); }} style={{ ...btnGhost, color: "var(--clay)", borderColor: "var(--clay)", alignSelf: "flex-start", marginTop: 6 }}>
            {count > 1 ? `Remove all ${count}` : "Remove this pot"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Shelf + stack drawings ---------------- */

function ShelfSVG({ layer, kiln, index }) {
  const W = kiln.shape === "round" ? kiln.dia : kiln.w;
  const D = kiln.shape === "round" ? kiln.dia : kiln.d;
  const s = 300 / Math.max(W, D);
  const clipId = `lowerHalf${index}`;
  const drawPost = (p, i, half) => (
    <g key={(half ? "hp" : "p") + i} transform={`translate(${p.x * s} ${p.y * s}) rotate(${p.angle ?? 0})`}>
      <rect x={(-POST_SIDE / 2) * s} y={(-POST_SIDE / 2) * s} width={POST_SIDE * s} height={POST_SIDE * s}
        fill={half ? "var(--glaze)" : "var(--ink)"} opacity={0.85} rx={1.5} />
    </g>
  );
  const grp = (g, faded, pref) => g.pots.map((p, i) => (
    <FootprintShape key={pref + p.id} fp={p.footprint} plc={g.placements[i]} s={s} color={p.color} faded={faded} label={p.label} />
  ));
  return (
    <svg viewBox={`-6 -6 ${W * s + 12} ${D * s + 12}`} style={{ width: "100%", maxWidth: 340 }}>
      <defs>
        <clipPath id={clipId}><rect x={-6} y={(D / 2) * s} width={W * s + 12} height={(D / 2) * s + 6} /></clipPath>
      </defs>
      {kiln.shape === "round" ? (
        <circle cx={(W * s) / 2} cy={(D * s) / 2} r={(W * s) / 2} fill="#EFE4D3" stroke="var(--ink)" strokeWidth={2.5} />
      ) : (
        <rect x={0} y={0} width={W * s} height={D * s} rx={6} fill="#EFE4D3" stroke="var(--ink)" strokeWidth={2.5} />
      )}
      {layer.kind === "split" && (
        <>
          {kiln.shape === "round" ? (
            <circle cx={(W * s) / 2} cy={(D * s) / 2} r={(W * s) / 2} fill="var(--glaze)" opacity={0.13} clipPath={`url(#${clipId})`} />
          ) : (
            <rect x={0} y={(D / 2) * s} width={W * s} height={(D / 2) * s} fill="var(--glaze)" opacity={0.13} />
          )}
          <line x1={0} y1={(D / 2) * s} x2={W * s} y2={(D / 2) * s} stroke="var(--glaze)" strokeWidth={2} strokeDasharray="7 5" />
          <text x={6} y={(D / 2) * s + 14} fill="var(--glaze)" fontSize={11} fontWeight={700} style={{ fontFamily: "var(--body)" }}>½ shelf — two tiers</text>
        </>
      )}
      {layer.posts.map((p, i) => drawPost(p, i, false))}
      {layer.kind === "split" && layer.halfPosts.map((p, i) => drawPost(p, i, true))}
      {layer.kind === "split" ? (
        <>
          {grp(layer.tier1, true, "t1")}
          {grp(layer.tall, false, "tall")}
          {grp(layer.tier2, false, "t2")}
        </>
      ) : (
        grp({ pots: layer.pots, placements: layer.placements }, false, "")
      )}
    </svg>
  );
}

function StackSVG({ result, kiln }) {
  const W = 120;
  const s = 200 / kiln.height;
  let z = kiln.height * s;
  const rows = [];
  z -= IN * s; rows.push({ type: "posts", y: z, h: IN * s });
  for (const layer of result.layers) {
    z -= SHELF_T * s; rows.push({ type: "shelf", y: z, h: SHELF_T * s });
    const bandPx = (layer.band ?? layer.tallest + result.headroom) * s;
    z -= bandPx; rows.push({ type: "pots", y: z, h: bandPx, layer });
  }
  return (
    <svg viewBox={`0 0 ${W} 210`} style={{ width: 130 }}>
      <rect x={8} y={4} width={W - 16} height={kiln.height * s} fill="#EFE4D3" stroke="var(--ink)" strokeWidth={2} rx={4} />
      {rows.map((r, i) =>
        r.type === "shelf" ? (
          <rect key={i} x={12} y={r.y + 4} width={W - 24} height={Math.max(2, r.h)} fill="var(--ink)" />
        ) : r.type === "posts" ? (
          <g key={i}>
            <rect x={20} y={r.y + 4} width={5} height={r.h} fill="var(--ink)" opacity={0.7} />
            <rect x={W - 25} y={r.y + 4} width={5} height={r.h} fill="var(--ink)" opacity={0.7} />
          </g>
        ) : (
          <g key={i}>
            {layerAllPots(r.layer).slice(0, 4).map((p, j) => (
              <rect key={j} x={18 + j * 22} y={r.y + 4 + (r.h - p.h * s)} width={16} height={p.h * s} rx={3} fill={p.color} opacity={0.85} />
            ))}
          </g>
        )
      )}
    </svg>
  );
}

/* ---------------- Main App ---------------- */

let potCounter = 0;
let groupCounter = 0;

const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const sizeLine = (pot) => {
  const fp = pot.footprint;
  const across = fp.type === "circle" ? `⌀ ${+fp.dia.toFixed(1)}` : fp.type === "rect" ? `${+fp.w.toFixed(1)} × ${+fp.d.toFixed(1)}` : `${+fpLongSideCm(fp).toFixed(1)} across`;
  return `${across} · ${+(+pot.h).toFixed(1)} cm tall`;
};

function Toggle({ on }) {
  return (
    <span style={{ width: 46, height: 26, borderRadius: 13, flexShrink: 0, position: "relative", background: on ? "var(--glaze)" : "#D8C9B2", transition: "background 0.15s", display: "inline-block" }}>
      <span style={{ position: "absolute", top: 3, left: on ? 23 : 3, width: 20, height: 20, borderRadius: "50%", background: "#fff", transition: "left 0.15s", boxShadow: "0 1px 3px rgba(0,0,0,0.3)" }} />
    </span>
  );
}

const stepBtn = {
  width: 40, height: 40, borderRadius: 12, border: "1.5px solid var(--line)", background: "#fff",
  fontSize: 20, lineHeight: 1, cursor: "pointer", color: "var(--ink)", fontFamily: "inherit",
};

/* ---------------- Haptics ----------------
   A short buzz on every button press. Phones expose this differently:
   - Android (Chrome, Edge, Samsung): navigator.vibrate with a pattern in milliseconds.
   - iPhone (Safari, iOS 18+): no vibrate API, but toggling a hidden "switch" checkbox
     plays the system's light tap, so that is used instead. iOS gives one strength only.
   - Computers: nothing happens.
   Buttons can choose a feel with data-haptic="light | medium | success | warning | off";
   anything else gets "light". Users can turn it off (remembered on this device). */
const HAPTIC_PATTERNS = { light: 8, medium: 16, success: [10, 50, 14], warning: [24, 60, 24] };
const HAPTICS_KEY = "kiln-loader:haptics";
let hapticsOn = true;
let iosSwitch = null;
function haptic(kind = "light") {
  if (!hapticsOn || kind === "off" || typeof window === "undefined") return;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(HAPTIC_PATTERNS[kind] ?? HAPTIC_PATTERNS.light);
      return;
    }
    // iPhone: a switch toggled from inside a tap plays a light tap; a pattern plays it twice
    if (!iosSwitch) {
      iosSwitch = document.createElement("label");
      iosSwitch.setAttribute("aria-hidden", "true");
      iosSwitch.dataset.hapticHelper = "1";
      iosSwitch.style.cssText = "position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:-99px;top:0";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("switch", "");
      input.tabIndex = -1;
      iosSwitch.appendChild(input);
      document.body.appendChild(iosSwitch);
    }
    iosSwitch.click();
    if (kind === "success" || kind === "warning") setTimeout(() => iosSwitch && iosSwitch.click(), 90);
  } catch { /* haptics are a nicety: never let them break a tap */ }
}
// one listener for the whole app: any button, toggle or link-like control buzzes on tap
function useButtonHaptics() {
  useEffect(() => {
    try { hapticsOn = localStorage.getItem(HAPTICS_KEY) !== "off"; } catch { /* default on */ }
    const onClick = (e) => {
      const el = e.target instanceof Element ? e.target.closest('button, [role="button"], a[href], summary, label, input[type="checkbox"], input[type="radio"]') : null;
      if (!el || el.closest("[data-haptic-helper]") || el.disabled) return;
      haptic(el.closest("[data-haptic]")?.getAttribute("data-haptic") || "light");
    };
    const onChange = (e) => { if (e.target instanceof HTMLSelectElement) haptic("light"); };
    document.addEventListener("click", onClick, true);
    document.addEventListener("change", onChange, true);
    return () => { document.removeEventListener("click", onClick, true); document.removeEventListener("change", onChange, true); };
  }, []);
}

/* ---------------- Studio insights ----------------
   Every logged firing is kept as a small record (date, firing type, kiln, shelves,
   pots, how much of each shelf the pots covered, how much of the kiln's height was
   used, whose pots they were). This page turns those records into the numbers a
   studio runs on: how often the kilns fire, how full they go in, which shelves are
   under-used, and how many firings fuller loads would have saved. */

const FIRING_TYPES = ["Bisque", "Glaze", "Other"];
// chart colours, checked for colour-blind separation and contrast on white:
// clay for bisque, cobalt for glaze, a neutral for anything else
const TYPE_COLOR = { Bisque: "#B54A24", Glaze: "#2563A8", Other: "#8A7B6C" };
const FIRINGS_KEY = "kiln-loader:firings:v1";

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const monthKey = (s) => s.slice(0, 7);
const monthLabel = (k, long) => parseDay(k + "-01").toLocaleDateString(undefined, { month: long ? "long" : "short", year: long ? "numeric" : undefined });
const pct = (x) => `${Math.round(x * 100)}%`;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const quantile = (xs, q) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };

// The record kept for one firing, built from the load plan at the moment it is logged.
function firingRecord(result, kiln, date, type) {
  const shelfArea = kiln.shape === "round" ? Math.PI * (kiln.dia / 2) ** 2 : kiln.w * kiln.d;
  const shelves = result.layers.map((l) => {
    const ps = layerAllPots(l);
    return { pots: ps.length, usage: ps.reduce((t, p) => t + fpArea(p.footprint), 0) / shelfArea };
  });
  const all = result.layers.flatMap((l) => layerAllPots(l));
  const owners = {};
  for (const p of all) { const n = (p.owner && p.owner.name || "").trim() || "No name"; owners[n] = (owners[n] || 0) + 1; }
  return {
    id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    date, type, kilnId: kiln.id, kiln: kiln.name,
    shelves: shelves.length, pots: all.length, shelfUsage: shelves.map((s) => s.usage),
    usage: mean(shelves.map((s) => s.usage)),
    heightUsage: Math.min(1, (result.usedHeight || 0) / kiln.height),
    leftOut: result.overflow.reduce((n, l) => n + layerAllPots(l).length, 0) + result.unplaceable.length,
    owners,
  };
}

// Believable sample history, so the page can be explored before any real firings exist.
function sampleFirings() {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const kilns = [{ id: "s-km1027", name: "Skutt KM-1027" }, { id: "s-km818", name: "Skutt KM-818" }];
  const makers = ["Ana", "Ben", "Chloé", "Dev", "Emi", "Farah", "Gus", "Hana"];
  const out = [], now = new Date();
  for (let w = 38; w >= 0; w--) {
    const fires = rnd() < 0.82 ? (rnd() < 0.35 ? 2 : 1) : 0;
    for (let f = 0; f < fires; f++) {
      const d = new Date(now); d.setDate(d.getDate() - w * 7 - Math.floor(rnd() * 6));
      const k = rnd() < 0.68 ? kilns[0] : kilns[1];
      const type = rnd() < 0.55 ? "Bisque" : rnd() < 0.93 ? "Glaze" : "Other";
      const n = k.id === "s-km818" ? 2 + Math.floor(rnd() * 2) : 3 + Math.floor(rnd() * 2);
      // loads get fuller over the months (as if the planner were in use from the middle)
      const base = (type === "Bisque" ? 0.5 : 0.4) + (w < 18 ? 0.1 : 0) ;
      const shelfUsage = Array.from({ length: n }, (_, i) => Math.max(0.12, Math.min(0.72, base - (i === n - 1 ? 0.17 : 0) + (rnd() - 0.5) * 0.2)));
      const pots = shelfUsage.reduce((t, u) => t + Math.round(u * (k.id === "s-km818" ? 30 : 52)), 0);
      const owners = {};
      for (let i = 0; i < pots; i++) { const m = makers[Math.floor(rnd() ** 1.6 * makers.length)]; owners[m] = (owners[m] || 0) + 1; }
      out.push({
        id: `sample-${w}-${f}`, sample: true, date: localDay(d), type, kilnId: k.id, kiln: k.name,
        shelves: n, pots, shelfUsage, usage: mean(shelfUsage), heightUsage: 0.72 + rnd() * 0.24,
        leftOut: rnd() < 0.15 ? 1 + Math.floor(rnd() * 4) : 0, owners,
      });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

// width of an element, kept up to date (charts draw at real pixel size)
function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((es) => setW(Math.floor(es[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const tipStyle = { position: "absolute", pointerEvents: "none", background: "var(--ink)", color: "var(--bisque)", borderRadius: 8, padding: "6px 9px", fontSize: 12.5, lineHeight: 1.35, whiteSpace: "nowrap", transform: "translate(-50%, calc(-100% - 10px))", zIndex: 5, boxShadow: "0 4px 14px rgba(43,34,28,0.25)" };

// Space used per firing: one dot per firing, a rolling average line, and the period average.
function UsageTrend({ firings }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 220, pad = { l: 38, r: 14, t: 16, b: 26 };
  const data = [...firings].sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!data.length) return null;
  const t0 = parseDay(data[0].date).getTime(), t1 = Math.max(t0 + 864e5, parseDay(data[data.length - 1].date).getTime());
  const iw = Math.max(10, W - pad.l - pad.r), ih = H - pad.t - pad.b;
  const top = Math.min(1, Math.max(0.6, Math.ceil(Math.max(...data.map((f) => f.usage)) * 10 + 1) / 10));
  const x = (f) => pad.l + ((parseDay(f.date).getTime() - t0) / (t1 - t0)) * iw;
  const y = (u) => pad.t + ih - (u / top) * ih;
  const avg = mean(data.map((f) => f.usage));
  // rolling average of the last 5 firings
  const roll = data.map((f, i) => ({ f, v: mean(data.slice(Math.max(0, i - 4), i + 1).map((g) => g.usage)) }));
  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1].filter((t) => t <= top + 1e-9);
  const months = [];
  {
    const span = Math.max(1, Math.round((t1 - t0) / (30.4 * 864e5)));
    const every = Math.max(1, Math.ceil(span / Math.max(1, Math.floor(iw / 46))));
    const d = parseDay(data[0].date); d.setDate(1); d.setMonth(d.getMonth() + 1);
    while (d.getTime() <= t1) { months.push(new Date(d)); d.setMonth(d.getMonth() + every); }
  }
  const nearest = (px) => { let best = 0, bd = Infinity; data.forEach((f, i) => { const d = Math.abs(x(f) - px); if (d < bd) { bd = d; best = i; } }); return best; };
  const onMove = (e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(nearest(e.clientX - r.left)); };
  const h = hover != null ? data[hover] : null;
  return (
    <div ref={ref} style={{ position: "relative", height: H }}>
      {W > 0 && (
        <svg width={W} height={H} style={{ display: "block", touchAction: "pan-y" }} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} role="img"
          aria-label={`Space used per firing, average ${pct(avg)}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#EDE3D4" strokeWidth="1" />
              <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{Math.round(t * 100)}%</text>
            </g>
          ))}
          {months.map((m) => {
            const px = pad.l + ((m.getTime() - t0) / (t1 - t0)) * iw;
            return <text key={m.getTime()} x={px} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{m.toLocaleDateString(undefined, { month: "short" })}</text>;
          })}
          <line x1={pad.l} x2={W - pad.r} y1={y(avg)} y2={y(avg)} stroke="var(--ink)" strokeWidth="1" strokeDasharray="4 4" opacity="0.5" />
          {data.map((f, i) => (
            <circle key={f.id} cx={x(f)} cy={y(f.usage)} r={hover === i ? 6 : 4} fill={TYPE_COLOR[f.type] || TYPE_COLOR.Other} stroke="#fff" strokeWidth="2" opacity={hover == null || hover === i ? 0.9 : 0.45} />
          ))}
          <path d={roll.map((p, i) => `${i ? "L" : "M"}${x(p.f).toFixed(1)},${y(p.v).toFixed(1)}`).join("")} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {h && <line x1={x(h)} x2={x(h)} y1={pad.t} y2={pad.t + ih} stroke="var(--ink)" strokeWidth="1" opacity="0.25" />}
        </svg>
      )}
      {h && (
        <div style={{ ...tipStyle, left: Math.min(Math.max(x(h), 80), W - 80), top: y(h.usage) }}>
          <b>{parseDay(h.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</b> · {h.type}<br />
          {h.kiln} · {plural(h.shelves, "shelf", "shelves")} · {plural(h.pots, "pot")}<br />
          {pct(h.usage)} of shelf space used
        </div>
      )}
    </div>
  );
}

// Firings per month, split by firing type (stacked bars with a 2px gap between parts).
function MonthlyFirings({ months }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 200, pad = { l: 28, r: 8, t: 14, b: 26 };
  if (!months.length) return null;
  const iw = Math.max(10, W - pad.l - pad.r), ih = H - pad.t - pad.b;
  const max = Math.max(2, ...months.map((m) => m.total));
  const step = max <= 6 ? 1 : max <= 12 ? 2 : 5;
  const top = Math.ceil(max / step) * step;
  const slot = iw / months.length, bw = Math.max(6, Math.min(34, slot * 0.62));
  const y = (v) => pad.t + ih - (v / top) * ih;
  const every = Math.ceil(months.length / Math.max(1, Math.floor(iw / 44)));
  const h = hover != null ? months[hover] : null;
  return (
    <div ref={ref} style={{ position: "relative", height: H }}>
      {W > 0 && (
        <svg width={W} height={H} style={{ display: "block" }} role="img" aria-label="Firings per month by type" onPointerLeave={() => setHover(null)}>
          {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#EDE3D4" strokeWidth="1" />
              <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{t}</text>
            </g>
          ))}
          {months.map((m, i) => {
            const cx = pad.l + slot * (i + 0.5);
            let acc = 0;
            const parts = FIRING_TYPES.filter((t) => m.byType[t]).map((t) => {
              const y0 = y(acc), y1 = y(acc + m.byType[t]); acc += m.byType[t];
              return { t, y: y1, hgt: Math.max(0, y0 - y1 - (acc > m.byType[t] ? 2 : 0)) };
            });
            return (
              <g key={m.key} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} opacity={hover == null || hover === i ? 1 : 0.55}>
                <rect x={pad.l + slot * i} y={pad.t} width={slot} height={ih} fill="transparent" />
                {parts.map((p, k) => <rect key={p.t} x={cx - bw / 2} y={p.y} width={bw} height={p.hgt} rx={k === parts.length - 1 ? 4 : 0} fill={TYPE_COLOR[p.t]} />)}
                {i % every === 0 && <text x={cx} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{monthLabel(m.key)}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {h && (
        <div style={{ ...tipStyle, left: Math.min(Math.max(pad.l + slot * (hover + 0.5), 80), W - 80), top: y(h.total) }}>
          <b>{monthLabel(h.key, true)}</b><br />
          {FIRING_TYPES.filter((t) => h.byType[t]).map((t) => `${h.byType[t]} ${t.toLowerCase()}`).join(" · ")}<br />
          {plural(h.pots, "pot")} · {pct(h.usage)} space used
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, note }) {
  return (
    <div style={{ ...card, padding: "12px 14px" }}>
      <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{label}</div>
      <div style={{ fontFamily: "var(--display)", fontSize: "clamp(24px, 6vw, 30px)", fontWeight: 700, lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      {note && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{note}</div>}
    </div>
  );
}

const thStyle = { textAlign: "left", fontWeight: 600, fontSize: 12, color: "var(--muted)", padding: "6px 8px 6px 0", borderBottom: "1.5px solid var(--line)" };
const tdStyle = { padding: "7px 8px 7px 0", borderBottom: "1px solid #EFE6D8", fontSize: 13.5, verticalAlign: "top" };
const num = { textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

function InsightsView({ firings, onLoadSample, onClearSample, onDelete, onGoPlan }) {
  const [period, setPeriod] = useState("90");
  const [typeF, setTypeF] = useState("All");
  const [kilnF, setKilnF] = useState("All");
  const [showAll, setShowAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const hasSample = firings.some((f) => f.sample);

  if (!firings.length) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ ...card, padding: 20 }}>
          <div style={{ fontFamily: "var(--display)", fontSize: 22, fontWeight: 700 }}>No firings logged yet</div>
          <p style={{ fontSize: 14.5, lineHeight: 1.55, margin: "8px 0 14px", maxWidth: 520 }}>
            Each time you press <b>Log firing</b> on the load plan, the firing is recorded here: how many shelves and pots went in,
            how much of each shelf was used, and whose pots they were. After a few firings this page shows how full your kilns go in,
            which shelves are under-used and how many firings fuller loads would save.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={btnPrimary} onClick={onLoadSample}>Explore with sample data</button>
            <button style={btnGhost} onClick={onGoPlan}>Go to the load plan</button>
          </div>
        </div>
      </div>
    );
  }

  const kilnNames = [...new Set(firings.map((f) => f.kiln))];
  const now = new Date();
  const days = period === "all" ? Infinity : Number(period);
  const since = new Date(now); since.setDate(since.getDate() - (days === Infinity ? 0 : days));
  const prevSince = new Date(since); prevSince.setDate(prevSince.getDate() - (days === Infinity ? 0 : days));
  const match = (f) => (typeF === "All" || f.type === typeF) && (kilnF === "All" || f.kiln === kilnF);
  const inRange = (f, a, b) => { const t = parseDay(f.date); return t >= a && t <= b; };
  const cur = firings.filter((f) => match(f) && (days === Infinity || inRange(f, since, now)));
  const prev = days === Infinity ? [] : firings.filter((f) => match(f) && inRange(f, prevSince, since) && parseDay(f.date) < since);

  const potsFired = cur.reduce((t, f) => t + f.pots, 0);
  const avgUsage = mean(cur.map((f) => f.usage)), prevUsage = mean(prev.map((f) => f.usage));
  const avgShelves = mean(cur.map((f) => f.shelves));
  const avgPots = mean(cur.map((f) => f.pots));
  const avgHeight = mean(cur.map((f) => f.heightUsage));
  const leftOut = cur.reduce((t, f) => t + (f.leftOut || 0), 0);
  const change = prev.length >= 2 && cur.length >= 2 ? Math.round((avgUsage - prevUsage) * 100) : null;

  // months (with empty months filled in so gaps show)
  const monthMap = new Map();
  for (const f of cur) {
    const k = monthKey(f.date);
    if (!monthMap.has(k)) monthMap.set(k, { key: k, total: 0, pots: 0, byType: {}, us: [] });
    const m = monthMap.get(k); m.total++; m.pots += f.pots; m.byType[f.type] = (m.byType[f.type] || 0) + 1; m.us.push(f.usage);
  }
  const months = [];
  if (cur.length) {
    const ks = [...monthMap.keys()].sort(), d = parseDay(ks[0] + "-01"), end = parseDay(ks[ks.length - 1] + "-01");
    while (d <= end) { const k = localDay(d).slice(0, 7); const m = monthMap.get(k) || { key: k, total: 0, pots: 0, byType: {}, us: [] }; months.push({ ...m, usage: mean(m.us) }); d.setMonth(d.getMonth() + 1); }
  }
  const busiest = months.reduce((b, m) => (!b || m.total > b.total ? m : b), null);

  // shelf position: bottom, middle shelves, top
  const pos = { Bottom: [], Middle: [], Top: [] };
  for (const f of cur) f.shelfUsage.forEach((u, i) => { const n = f.shelfUsage.length; (i === 0 ? pos.Bottom : i === n - 1 ? pos.Top : pos.Middle).push(u); });
  const posRows = Object.entries(pos).filter(([, v]) => v.length).map(([k, v]) => ({ k, v: mean(v), n: v.length }));

  // fuller loads: if every firing were as full as your fullest quarter of firings, per kiln
  let saved = 0;
  for (const k of kilnNames) {
    const fs = cur.filter((f) => f.kiln === k);
    if (fs.length < 4) continue;
    const goal = quantile(fs.map((f) => f.usage), 0.75);
    const capacity = mean(fs.map((f) => f.shelves)); // shelves per firing
    const shelfLoads = fs.reduce((t, f) => t + f.usage * f.shelves, 0); // total area fired, in "full shelves"
    saved += Math.max(0, fs.length - Math.ceil(shelfLoads / (goal * capacity)));
  }

  const byKiln = kilnNames.map((k) => {
    const fs = cur.filter((f) => f.kiln === k);
    return { k, n: fs.length, pots: mean(fs.map((f) => f.pots)), shelves: mean(fs.map((f) => f.shelves)), usage: mean(fs.map((f) => f.usage)), last: fs.length ? fs.map((f) => f.date).sort().pop() : null };
  }).filter((r) => r.n);

  const makers = {};
  for (const f of cur) for (const [n, c] of Object.entries(f.owners || {})) { if (!makers[n]) makers[n] = { pots: 0, firings: 0 }; makers[n].pots += c; makers[n].firings++; }
  const makerRows = Object.entries(makers).sort((a, b) => b[1].pots - a[1].pots);

  // plain-language findings
  const findings = [];
  if (change != null && Math.abs(change) >= 3) findings.push(`Loads are ${change > 0 ? "fuller" : "emptier"} than the previous ${period === "365" ? "year" : `${period} days`}: ${pct(avgUsage)} of shelf space used, ${change > 0 ? "up" : "down"} ${Math.abs(change)} points.`);
  const pb = posRows.find((r) => r.k === "Bottom"), pt = posRows.find((r) => r.k === "Top");
  if (pb && pt && pb.v - pt.v >= 0.08) findings.push(`The top shelf is the emptiest: ${pct(pt.v)} used on average, against ${pct(pb.v)} on the bottom shelf. Holding a few small pieces back for the top shelf, or using half shelves, would even this out.`);
  if (saved > 0) findings.push(`If every firing had been as full as your fullest quarter, ${plural(saved, "firing")} could have been skipped in this period, saving the electricity and kiln wear.`);
  if (leftOut > 0) findings.push(`${plural(leftOut, "pot")} had to wait for a later firing because they did not fit.`);
  if (busiest && busiest.total >= 3 && months.length >= 3) findings.push(`Busiest month: ${monthLabel(busiest.key, true)} with ${plural(busiest.total, "firing")}.`);

  const shown = showAll ? cur : cur.slice(0, 8);
  const copyCsv = async () => {
    const head = "date,type,kiln,shelves,pots,space_used_pct,height_used_pct,left_out";
    const rows = cur.map((f) => [f.date, f.type, `"${f.kiln.replace(/"/g, '""')}"`, f.shelves, f.pots, Math.round(f.usage * 100), Math.round(f.heightUsage * 100), f.leftOut || 0].join(","));
    try { await navigator.clipboard.writeText([head, ...rows].join("\n")); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  };
  const seg = (value, set, options) => (
    <div role="group" style={{ display: "flex", background: "#EDE1CE", borderRadius: 10, padding: 3, border: "1.5px solid var(--line)" }}>
      {options.map(([v, l]) => (
        <button key={v} onClick={() => set(v)} aria-pressed={value === v} style={{ border: "none", borderRadius: 8, padding: "7px 10px", fontFamily: "inherit", fontSize: 13, fontWeight: 600, cursor: "pointer", background: value === v ? "var(--ink)" : "transparent", color: value === v ? "var(--bisque)" : "var(--ink)", minHeight: 34 }}>{l}</button>
      ))}
    </div>
  );
  const h2 = (t, sub) => (
    <div style={{ marginBottom: 8 }}>
      <div style={{ fontFamily: "var(--display)", fontSize: 17, fontWeight: 700 }}>{t}</div>
      {sub && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{sub}</div>}
    </div>
  );
  const legend = (types) => (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12.5, color: "var(--ink)", marginBottom: 6 }}>
      {types.map((t) => <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: TYPE_COLOR[t] }} />{t}</span>)}
    </div>
  );
  const typesPresent = FIRING_TYPES.filter((t) => cur.some((f) => f.type === t));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {hasSample && (
        <div style={{ ...card, background: "var(--warn-bg)", borderColor: "#EBC3AC", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 14px" }}>
          <span style={{ flex: 1, minWidth: 200, fontSize: 13.5 }}>Showing <b>sample firings</b> so you can explore. Your own logged firings appear alongside them.</span>
          <button style={btnGhost} onClick={onClearSample}>Remove sample data</button>
        </div>
      )}

      {/* filters, one row */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {seg(period, setPeriod, [["30", "30 days"], ["90", "90 days"], ["365", "12 months"], ["all", "All"]])}
        <select aria-label="Firing type" value={typeF} onChange={(e) => setTypeF(e.target.value)} style={{ ...inputStyle, fontSize: 14, minHeight: 40 }}>
          <option value="All">All firings</option>
          {FIRING_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        {kilnNames.length > 1 && (
          <select aria-label="Kiln" value={kilnF} onChange={(e) => setKilnF(e.target.value)} style={{ ...inputStyle, fontSize: 14, minHeight: 40 }}>
            <option value="All">All kilns</option>
            {kilnNames.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        )}
      </div>

      {!cur.length ? (
        <div style={{ ...card, fontSize: 14.5 }}>No firings match these filters. Try a longer period.</div>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
            <Stat label="Firings" value={cur.length} note={prev.length ? `${prev.length} the period before` : null} />
            <Stat label="Pots fired" value={potsFired.toLocaleString()} note={`${avgPots.toFixed(0)} per firing on average`} />
            <Stat label="Shelf space used" value={pct(avgUsage)} note={change != null ? `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)} pts vs the period before` : "average across shelves"} />
            <Stat label="Shelves per firing" value={avgShelves.toFixed(1)} note={`kiln height ${pct(avgHeight)} used`} />
          </div>

          {findings.length > 0 && (
            <div style={card}>
              {h2("What stands out")}
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14.5, lineHeight: 1.55 }}>
                {findings.map((t, i) => <li key={i} style={{ marginBottom: 4 }}>{t}</li>)}
              </ul>
            </div>
          )}

          <div style={card}>
            {h2("How full each firing went in", "Shelf space covered by pots, per firing. Tap a dot for details.")}
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
              {legend(typesPresent)}
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, marginBottom: 6 }}><span style={{ width: 16, height: 2, background: "var(--ink)" }} />last 5 firings</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, marginBottom: 6 }}><span style={{ width: 16, borderTop: "1.5px dashed var(--ink)", opacity: 0.6 }} />average {pct(avgUsage)}</span>
            </div>
            <UsageTrend firings={cur} />
          </div>

          <div style={card}>
            {h2("Firings per month", "Tap a bar for the month's pots and space used.")}
            {legend(typesPresent)}
            <MonthlyFirings months={months} />
          </div>

          <div style={card}>
            {h2("Space used by shelf", "Bottom, middle and top shelves, averaged over the period.")}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {posRows.map((r) => (
                <div key={r.k} style={{ display: "grid", gridTemplateColumns: "64px minmax(0, 1fr) 44px", alignItems: "center", gap: 10, fontSize: 13.5 }}>
                  <span>{r.k}</span>
                  <div style={{ background: "#F1E8DA", borderRadius: 6, height: 14, overflow: "hidden" }} title={`${r.k}: ${pct(r.v)} over ${plural(r.n, "shelf", "shelves")}`}>
                    <div style={{ width: `${Math.round(r.v * 100)}%`, height: "100%", background: "var(--clay)", borderRadius: "0 4px 4px 0" }} />
                  </div>
                  <span style={{ ...num }}>{pct(r.v)}</span>
                </div>
              ))}
            </div>
          </div>

          {byKiln.length > 0 && (
            <div style={card}>
              {h2("By kiln")}
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr><th style={thStyle}>Kiln</th><th style={{ ...thStyle, ...num }}>Firings</th><th style={{ ...thStyle, ...num }}>Pots each</th><th style={{ ...thStyle, ...num }}>Space</th><th style={{ ...thStyle, ...num }}>Last</th></tr></thead>
                  <tbody>
                    {byKiln.map((r) => (
                      <tr key={r.k}><td style={tdStyle}>{r.k}<div style={{ fontSize: 12, color: "var(--muted)" }}>{r.shelves.toFixed(1)} shelves a firing</div></td><td style={{ ...tdStyle, ...num }}>{r.n}</td><td style={{ ...tdStyle, ...num }}>{r.pots.toFixed(0)}</td><td style={{ ...tdStyle, ...num }}>{pct(r.usage)}</td><td style={{ ...tdStyle, ...num }}>{r.last ? parseDay(r.last).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "–"}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {makerRows.length > 0 && (
            <div style={card}>
              {h2("Pots by maker", "From the owner name on each pot. Useful for firing fees.")}
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr><th style={thStyle}>Maker</th><th style={{ ...thStyle, ...num }}>Pots</th><th style={{ ...thStyle, ...num }}>Firings</th><th style={{ ...thStyle, ...num }}>Share</th></tr></thead>
                  <tbody>
                    {makerRows.slice(0, 10).map(([n, m]) => (
                      <tr key={n}><td style={tdStyle}>{n}</td><td style={{ ...tdStyle, ...num }}>{m.pots}</td><td style={{ ...tdStyle, ...num }}>{m.firings}</td><td style={{ ...tdStyle, ...num }}>{pct(m.pots / potsFired)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
              {h2("Firing log", `${plural(cur.length, "firing")} in this view`)}
              <button style={btnGhost} onClick={copyCsv}>{copied ? "✓ Copied" : "Copy as CSV"}</button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={thStyle}>Date</th><th style={thStyle}>Firing</th><th style={{ ...thStyle, ...num }}>Shelves</th><th style={{ ...thStyle, ...num }}>Pots</th><th style={{ ...thStyle, ...num }}>Space</th><th style={thStyle}><span style={{ position: "absolute", left: -9999 }}>Delete</span></th></tr></thead>
                <tbody>
                  {shown.map((f) => (
                    <tr key={f.id}>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{parseDay(f.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "2-digit" })}</td>
                      <td style={tdStyle}><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: TYPE_COLOR[f.type], marginRight: 6 }} />{f.type}<div style={{ fontSize: 12, color: "var(--muted)" }}>{f.kiln}</div></td>
                      <td style={{ ...tdStyle, ...num }}>{f.shelves}</td>
                      <td style={{ ...tdStyle, ...num }}>{f.pots}</td>
                      <td style={{ ...tdStyle, ...num }}>{pct(f.usage)}</td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <button aria-label={`Delete firing on ${f.date}`} data-haptic="warning" onClick={() => onDelete(f.id)} style={{ ...btnGhost, padding: "2px 8px", fontSize: 13, border: "none", color: "var(--muted)" }}>✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {cur.length > 8 && <button style={{ ...btnGhost, marginTop: 10 }} onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${cur.length}`}</button>}
          </div>
        </>
      )}
    </div>
  );
}

export default function KilnLoadingPlanner() {
  const [tab, setTab] = useState("pots");
  const [pots, setPots] = useState([]);
  const [scanOpen, setScanOpen] = useState(false);
  const [lastScale, setLastScale] = useState(null); // for "same as last pot" sizing
  const [batchMode, setBatchMode] = useState(null); // "live" | "trace", fixed by the first scanned pot
  const [pendingPhoto, setPendingPhoto] = useState(null); // photo taken from the pots page, handed to the scan window
  const [sizeLock, setSizeLock] = useState(null); // "card" | "last": sizing method carried over between pots
  const [lastHeight, setLastHeight] = useState(null); // prefill for the next pot in a batch
  const scanFileRef = useRef(null);
  const [infoGroup, setInfoGroup] = useState(null);
  const [toast, setToast] = useState(null); // { text, action, onAction }
  const toastTimer = useRef(null);
  const [customKilns, setCustomKilns] = useState([]);
  const [kilnId, setKilnId] = useState(null);
  const [changingKiln, setChangingKiln] = useState(false);
  const [addingKiln, setAddingKiln] = useState(false);
  const [newKiln, setNewKiln] = useState({ name: "", shape: "round", dia: 45, w: 40, d: 40, height: 45 });
  const [gap, setGap] = useState(0.6);
  const [headroom, setHeadroom] = useState(1.0);
  const [halfShelves, setHalfShelves] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manual, setManual] = useState({ name: "", type: "circle", dia: "", w: "", d: "", h: "" });
  const [fireDate, setFireDate] = useState(today());
  const [fireType, setFireType] = useState("Bisque");
  useButtonHaptics();
  const [haptics, setHaptics] = useState(true);
  useEffect(() => { try { setHaptics(localStorage.getItem(HAPTICS_KEY) !== "off"); } catch { /* default on */ } }, []);
  const toggleHaptics = () => {
    const next = !haptics;
    hapticsOn = next; setHaptics(next);
    try { localStorage.setItem(HAPTICS_KEY, next ? "on" : "off"); } catch { /* not remembered */ }
    if (next) haptic("medium");
  };
  // every logged firing, kept on this device so the insights page can show trends
  const [firingLog, setFiringLog] = useState([]);
  const logReady = useRef(false);
  useEffect(() => {
    try { const raw = localStorage.getItem(FIRINGS_KEY); if (raw) setFiringLog(JSON.parse(raw)); } catch { /* storage unavailable: start empty */ }
    logReady.current = true;
  }, []);
  useEffect(() => {
    if (!logReady.current) return;
    try { localStorage.setItem(FIRINGS_KEY, JSON.stringify(firingLog)); } catch { /* storage full or blocked */ }
  }, [firingLog]);
  const [loaded, setLoaded] = useState(() => new Set()); // shelves ticked off while loading

  const allKilns = [...PRESET_KILNS, ...customKilns];
  const kiln = allKilns.find((k) => k.id === kilnId) || null;

  const showToast = (text, action, onAction) => {
    clearTimeout(toastTimer.current);
    setToast({ text, action, onAction });
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  };

  const newPot = (fields, groupId, color) => {
    potCounter++;
    return {
      id: "pot" + potCounter + "_" + Date.now(), groupId, name: null,
      owner: { name: "", contact: "", date: today() }, firings: [],
      color, ...fields,
    };
  };
  const addPot = ({ footprint, h, photo = null, heightPhoto = null, name = null }) => {
    groupCounter++;
    const groupId = "g" + groupCounter;
    setPots((p) => [...p, newPot({ footprint, h, photo, heightPhoto, name }, groupId, POT_COLORS[(groupCounter - 1) % POT_COLORS.length])]);
  };

  // Identical pots share a group: one row "Mug × 3", one colour (law of similarity),
  // but each stays its own pot for the planner, labelled Mug, Mug(1), Mug(2).
  const groups = useMemo(() => {
    const order = [], byId = {};
    for (const p of pots) {
      if (!byId[p.groupId]) { byId[p.groupId] = { groupId: p.groupId, members: [] }; order.push(byId[p.groupId]); }
      byId[p.groupId].members.push(p);
    }
    return order.map((g, i) => ({ ...g, rep: g.members[0], base: g.members[0].name || `#${i + 1}` }));
  }, [pots]);

  const labeledPots = useMemo(() => groups.flatMap((g) =>
    g.members.map((p, k) => ({ ...p, label: k === 0 ? g.base : `${g.base}(${k})` }))), [groups]);

  const addCopy = (g) => {
    const r = g.rep;
    setPots((ps) => {
      // insert after the group's last member so the list order stays stable
      const last = ps.map((p) => p.groupId).lastIndexOf(g.groupId);
      const copy = newPot({ name: r.name, footprint: JSON.parse(JSON.stringify(r.footprint)), h: r.h, photo: r.photo, heightPhoto: r.heightPhoto, owner: { ...r.owner } }, g.groupId, r.color);
      return [...ps.slice(0, last + 1), copy, ...ps.slice(last + 1)];
    });
  };
  const removeCopy = (g) => {
    const lastId = g.members[g.members.length - 1].id;
    setPots((ps) => ps.filter((p) => p.id !== lastId));
  };
  const updateGroup = (groupId, patch) => setPots((ps) => ps.map((p) => (p.groupId === groupId ? { ...p, ...patch } : p)));
  const removeGroup = (g) => {
    const snapshot = pots.map((p, i) => [i, p]).filter(([, p]) => p.groupId === g.groupId);
    setPots((ps) => ps.filter((p) => p.groupId !== g.groupId));
    showToast(`Removed ${g.base}${g.members.length > 1 ? ` × ${g.members.length}` : ""}`, "Undo", () => {
      setPots((ps) => { const next = [...ps]; for (const [i, p] of snapshot) next.splice(Math.min(i, next.length), 0, p); return next; });
    });
  };

  // The plan only depends on shapes, heights and kiln settings. Renaming a pot or editing its
  // owner keeps the plan (labels are refreshed below), and planning runs only while the plan
  // tab is open, a moment after the last change, so typing and scanning never wait on it.
  const planKey = useMemo(() => (!kiln || pots.length === 0 ? null : JSON.stringify([
    labeledPots.map((p) => [p.id, p.h, shapeKey(p.footprint)]),
    kiln.shape, kiln.dia, kiln.w, kiln.d, kiln.height, gap, headroom, halfShelves,
  ])), [labeledPots, kiln, gap, headroom, halfShelves]);
  // Two passes: a quick greedy plan appears within a second, then the optimiser squeezes extra
  // pots onto each shelf in the background (small slices of work, so the page stays smooth)
  // and swaps in its plan if it is better. "Use this plan" stops it early.
  const [planned, setPlanned] = useState(null); // { key, result, final }
  const [squeezeInfo, setSqueezeInfo] = useState(null); // { shelf, gained } while optimising
  const onPlanTab = tab === "plan";
  const planning = onPlanTab && planKey !== null && planned?.key !== planKey; // nothing to show yet
  const optimising = onPlanTab && planKey !== null && planned?.key === planKey && !planned.final;
  const planInputs = useRef(null);
  planInputs.current = { labeledPots, kiln, gap, headroom, halfShelves };
  const plannedRef = useRef(null);
  plannedRef.current = planned;
  const squeezeRef = useRef(null);
  useEffect(() => {
    if (!onPlanTab || planKey === null) return;
    const have = plannedRef.current;
    if (have?.key === planKey && have.final) return;
    const { labeledPots: lp, kiln: k, gap: g, headroom: hr, halfShelves: hs } = planInputs.current;
    const settings = { gap: g, headroom: hr, halfShelves: hs };
    let cancelled = false, timer = null;
    const placed = (r) => r.layers.reduce((n, l) => n + layerAllPots(l).length, 0);
    const better = (a, b) => placed(a) !== placed(b) ? placed(a) > placed(b) : a.layers.length !== b.layers.length ? a.layers.length < b.layers.length : a.usedHeight <= b.usedHeight;
    const optimise = (quick) => {
      const progress = { shelf: 1, gained: 0, stop: false };
      squeezeRef.current = progress;
      setSqueezeInfo({ shelf: 1, gained: 0 });
      const steps = planSteps(lp, k, settings, { budgetMs: 2500, progress });
      const tick = () => {
        if (cancelled) return;
        const end = performance.now() + 30;
        let r;
        do r = steps.next(); while (!r.done && performance.now() < end);
        if (!r.done) { setSqueezeInfo({ shelf: progress.shelf, gained: progress.gained }); timer = setTimeout(tick, 0); return; }
        r.value.headroom = hr;
        setSqueezeInfo(null);
        setPlanned({ key: planKey, result: better(r.value, quick) ? r.value : quick, final: true });
      };
      timer = setTimeout(tick, 0);
    };
    if (have?.key === planKey) optimise(have.result); // came back to the tab mid-optimisation
    else timer = setTimeout(() => {
      if (cancelled) return;
      const quick = planLoad(lp, k, settings);
      quick.headroom = hr;
      setPlanned({ key: planKey, result: quick, final: false });
      optimise(quick);
    }, 60); // lets the "Arranging…" state paint first
    return () => { cancelled = true; clearTimeout(timer); };
  }, [onPlanTab, planKey]);
  const planResult = planKey !== null && planned ? planned.result : null;
  // the planned pots, with their current names and colours
  const result = useMemo(() => {
    if (!planResult) return null;
    const byId = new Map(labeledPots.map((p) => [p.id, p]));
    const fresh = (list) => list.map((p) => byId.get(p.id) || p);
    const relabel = (l) => (l.kind === "split"
      ? { ...l, tall: { ...l.tall, pots: fresh(l.tall.pots) }, tier1: { ...l.tier1, pots: fresh(l.tier1.pots) }, tier2: { ...l.tier2, pots: fresh(l.tier2.pots) } }
      : { ...l, pots: fresh(l.pots) });
    return { ...planResult, layers: planResult.layers.map(relabel), overflow: planResult.overflow.map(relabel), unplaceable: fresh(planResult.unplaceable) };
  }, [planResult, labeledPots]);
  useEffect(() => { setLoaded(new Set()); }, [planResult]); // a new plan starts loading from scratch

  const shelfArea = kiln ? (kiln.shape === "round" ? Math.PI * (kiln.dia / 2) ** 2 : kiln.w * kiln.d) : 1;

  const logFiring = () => {
    if (!result || !kiln) return;
    const ids = new Set(result.layers.flatMap((l) => layerAllPots(l).map((p) => p.id)));
    setPots((ps) => ps.map((p) => (ids.has(p.id) ? { ...p, firings: [...p.firings, fireDate] } : p)));
    setFiringLog((log) => [firingRecord(result, kiln, fireDate, fireType), ...log].sort((a, b) => (a.date < b.date ? 1 : -1)));
    showToast(`${fireType} firing on ${fireDate} logged for ${plural(ids.size, "pot")}`, "See insights", () => setTab("insights"));
  };

  const infoG = groups.find((g) => g.groupId === infoGroup);

  const manualReady = parseFloat(manual.h) > 0 && (manual.type === "circle" ? parseFloat(manual.dia) > 0 : parseFloat(manual.w) > 0 && parseFloat(manual.d) > 0);
  const addManual = () => {
    const fp = manual.type === "circle" ? { type: "circle", dia: parseFloat(manual.dia) } : { type: "rect", w: parseFloat(manual.w), d: parseFloat(manual.d) };
    addPot({ footprint: fp, h: parseFloat(manual.h), name: manual.name || null });
    setManual({ ...manual, name: "", dia: "", w: "", d: "", h: "" });
  };

  const placedCount = result ? result.layers.reduce((n, l) => n + layerAllPots(l).length, 0) : 0;
  const leftOut = result ? [...result.overflow.flatMap((l) => layerAllPots(l)), ...result.unplaceable] : [];
  const allLoaded = result && result.layers.length > 0 && loaded.size === result.layers.length;

  // floating action for the current tab
  let fab = null;
  if (tab === "pots" && pots.length > 0) fab = <button style={btnGlaze} onClick={() => setTab("kiln")}>{kiln ? "Next: check the kiln →" : "Done scanning → choose kiln"}</button>;
  else if (tab === "kiln" && kiln) fab = <button style={btnGlaze} onClick={() => setTab("plan")}>See the load plan →</button>;
  else if (tab === "plan" && result && result.layers.length > 0 && !planning && !optimising)
    fab = (
      <span style={{ display: "flex", gap: 8, alignItems: "center", background: "var(--bisque)", border: `1.5px solid ${allLoaded ? "var(--clay)" : "var(--line)"}`, borderRadius: 14, padding: 6, boxShadow: "0 8px 24px rgba(43,34,28,0.25)" }}>
        <select aria-label="Firing type" value={fireType} onChange={(e) => setFireType(e.target.value)} style={{ ...inputStyle, padding: "8px 6px" }}>
          {FIRING_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <input type="date" aria-label="Firing date" value={fireDate} onChange={(e) => setFireDate(e.target.value)} style={{ ...inputStyle, width: 140, padding: "8px" }} />
        <button style={btnPrimary} onClick={logFiring} data-haptic="success">🔥 Log firing</button>
      </span>
    );

  const sectionTitle = (t) => <div style={{ fontFamily: "var(--display)", fontSize: 17, fontWeight: 700 }}>{t}</div>;

  return (
    <div style={{ minHeight: "100vh", background: "var(--bisque)", color: "var(--ink)", fontFamily: "var(--body)" }}>
      {/* injected as raw HTML: plain text children get their quotes escaped on the
          server, which no longer matches the browser render (hydration error) */}
      <style dangerouslySetInnerHTML={{ __html: `
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,700;9..144,900&family=Albert+Sans:wght@400;600;700&display=swap');
        :root {
          --clay: #B54A24; --ember: #E07A3F; --bisque: #F6EFE6; --ink: #2B221C;
          --line: #D8C9B2; --muted: #7A6B5C; --glaze: #3E6B62; --warn-bg: #FBE3D6;
          --display: 'Fraunces', serif; --body: 'Albert Sans', sans-serif;
        }
        * { box-sizing: border-box; }
        button:active { transform: translateY(1px); }
        button:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible { outline: 3px solid var(--ember); outline-offset: 2px; }
        details > summary { list-style: none; cursor: pointer; }
        details > summary::-webkit-details-marker { display: none; }
        @keyframes kl-spin { to { transform: rotate(360deg); } }
        .kl-spin { animation: kl-spin 0.9s linear infinite; }
        @media (prefers-reduced-motion: reduce) { * { transition: none !important; } .kl-spin { animation-duration: 3s; } }
      ` }} />

      <header style={{ padding: "26px 18px 14px", maxWidth: 760, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: "50% 50% 8px 8px", background: "linear-gradient(160deg, var(--ember), var(--clay))", border: "2px solid var(--ink)", flexShrink: 0 }} />
          <h1 style={{ fontFamily: "var(--display)", fontWeight: 900, fontSize: "clamp(26px, 6vw, 38px)", margin: 0, letterSpacing: "-0.02em" }}>Kiln Loader</h1>
          <span style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.14em", textTransform: "uppercase" }}>pack · stack · fire</span>
          <button onClick={toggleHaptics} aria-pressed={haptics} data-haptic="off" title={haptics ? "Vibration on taps: on" : "Vibration on taps: off"}
            style={{ marginLeft: "auto", alignSelf: "center", flexShrink: 0, minHeight: 36, padding: "6px 10px", borderRadius: 10, border: "1.5px solid var(--line)", background: haptics ? "#fff" : "transparent", color: haptics ? "var(--ink)" : "var(--muted)", fontFamily: "inherit", fontSize: 12.5, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
            {haptics ? "〰 Haptics on" : "Haptics off"}
          </button>
        </div>
        <nav style={{ display: "flex", gap: 6, marginTop: 16, background: "#EDE1CE", padding: 5, borderRadius: 14, border: "1.5px solid var(--line)" }}>
          {[["pots", `Pots (${pots.length})`], ["kiln", kiln ? "Kiln ✓" : "Kiln"], ["plan", "Load plan"], ["insights", "Insights"]].map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined} style={{
              flex: 1, padding: "10px 4px", borderRadius: 10, border: "none", cursor: "pointer", whiteSpace: "nowrap",
              fontFamily: "var(--body)", fontWeight: 700, fontSize: 13.5,
              background: tab === id ? "var(--ink)" : "transparent",
              color: tab === id ? "var(--bisque)" : "var(--ink)",
            }}>{label}</button>
          ))}
        </nav>
      </header>

      <main style={{ maxWidth: 760, margin: "0 auto", padding: "6px 18px 150px" }}>

        {/* ============ POTS TAB ============ */}
        {tab === "pots" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* In a trace batch this button opens the camera itself (a browser only allows
                that straight from a tap), then the scan window opens with the photo ready. */}
            <input ref={scanFileRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => { setPendingPhoto(reader.result); setScanOpen(true); };
                reader.readAsDataURL(f);
              }} />
            <div>
              <button style={{ ...btnPrimary, width: "100%", padding: "15px 20px", fontSize: 16 }}
                onClick={() => (batchMode === "trace" ? scanFileRef.current.click() : setScanOpen(true))}>
                {batchMode === "trace" ? "📷 Photograph the next pot" : batchMode === "live" ? "🎥 Scan the next pot" : "📷 Scan a pot"}
              </button>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 7, fontSize: 12, color: "var(--muted)", flexWrap: "wrap" }}>
                <button onClick={() => setShowManual(!showManual)} aria-expanded={showManual}
                  style={{ background: "none", border: "none", padding: "6px 0", color: "var(--glaze)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 13 }}>
                  {showManual ? "− Hide size form" : "+ Add by size instead"}
                </button>
                {batchMode && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span>Batch mode</span>
                    <span role="group" aria-label="Batch capture mode" style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 14, overflow: "hidden", background: "#fff" }}>
                      {[["live", "🎥 Live"], ["trace", "✏️ Trace"]].map(([m, label]) => {
                        const on = batchMode === m;
                        return (
                          <button key={m} aria-pressed={on} onClick={() => setBatchMode(m)} style={{
                            border: "none", padding: "4px 10px", fontSize: 12, fontFamily: "inherit", cursor: on ? "default" : "pointer",
                            background: on ? "var(--ink)" : "transparent", color: on ? "var(--bisque)" : "var(--muted)", fontWeight: on ? 700 : 400,
                          }}>{label}</button>
                        );
                      })}
                    </span>
                  </span>
                )}
              </div>
            </div>

            {/* manual add: collapsed by default, most pots come from scanning */}
            {showManual && (
              <div style={card}>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
                  <Txt label="Name" value={manual.name} placeholder="e.g. Vase A" width={110} onChange={(v) => setManual({ ...manual, name: v })} />
                  <label style={labelStyle}>
                    Shape
                    <select value={manual.type} onChange={(e) => setManual({ ...manual, type: e.target.value })} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14 }}>
                      <option value="circle">Round</option>
                      <option value="rect">Rectangular</option>
                    </select>
                  </label>
                  {(manual.type === "circle" ? [["dia", "Widest Ø"]] : [["w", "Width"], ["d", "Depth"]]).concat([["h", "Height"]]).map(([k, label]) => (
                    <label key={k} style={labelStyle}>
                      {label}
                      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <input type="number" inputMode="decimal" step={0.1} min={0} value={manual[k]} placeholder="cm"
                          onChange={(e) => setManual({ ...manual, [k]: e.target.value })} style={{ ...inputStyle, width: 74 }} />
                      </span>
                    </label>
                  ))}
                  <button style={{ ...btnGhost, opacity: manualReady ? 1 : 0.5 }} disabled={!manualReady} onClick={addManual}>Add pot</button>
                </div>
              </div>
            )}

            {/* pot list */}
            {pots.length === 0 ? (
              <div style={{ ...card, textAlign: "center", padding: "26px 18px", color: "var(--muted)", borderStyle: "dashed" }}>
                <div style={{ fontFamily: "var(--display)", fontSize: 18, color: "var(--ink)", marginBottom: 4 }}>No pots yet</div>
                Scan your first piece. Each pot keeps its real top-down shape, so figure-8s and slab boxes pack as themselves.
              </div>
            ) : (
              <>
                <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase", marginTop: 4 }}>
                  {plural(pots.length, "pot")}{groups.length !== pots.length ? ` · ${plural(groups.length, "design")}` : ""}
                </div>
                {groups.map((g) => {
                  const p = g.rep, n = g.members.length;
                  return (
                    <div key={g.groupId} style={{ ...card, display: "flex", gap: 12, alignItems: "center", padding: 0, overflow: "hidden" }}>
                      {/* the whole left side opens the pot's details */}
                      <button onClick={() => setInfoGroup(g.groupId)} aria-label={`${g.base} details`}
                        style={{ flex: 1, minWidth: 0, display: "flex", gap: 12, alignItems: "center", padding: "12px 0 12px 14px", background: "none", border: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit", color: "var(--ink)" }}>
                        <span style={{ position: "relative", flexShrink: 0 }}>
                          {p.photo
                            ? <img src={p.photo} alt="" style={{ width: 46, height: 46, objectFit: "cover", borderRadius: 10, border: `2.5px solid ${p.color}`, display: "block" }} />
                            : <FootprintThumb fp={p.footprint} color={p.color} />}
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <span style={{ display: "block", fontFamily: "var(--display)", fontSize: 17, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {g.base}{n > 1 && <span style={{ color: "var(--muted)", fontWeight: 500 }}> × {n}</span>}
                          </span>
                          <span style={{ display: "block", fontSize: 12.5, color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
                            {sizeLine(p)}{p.firings.length > 0 && ` · fired ${plural(p.firings.length, "time")}`}
                          </span>
                        </span>
                      </button>
                      {/* quantity stepper for repeat pieces */}
                      <div style={{ display: "flex", alignItems: "center", gap: 6, paddingRight: 12, flexShrink: 0 }}>
                        {n > 1 && <button aria-label={`one fewer ${g.base}`} onClick={() => removeCopy(g)} style={stepBtn}>−</button>}
                        <button aria-label={`one more ${g.base}`} onClick={() => addCopy(g)} style={{ ...stepBtn, borderColor: "var(--glaze)", color: "var(--glaze)" }}>+</button>
                      </div>
                    </div>
                  );
                })}
                <div style={{ fontSize: 12, color: "var(--muted)", textAlign: "center" }}>Tap a pot for its details · + adds an identical piece</div>
              </>
            )}
          </div>
        )}

        {/* ============ KILN TAB ============ */}
        {tab === "kiln" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {kiln && !changingKiln ? (
              /* the chosen kiln rarely changes: show it first, list only on request */
              <div style={{ ...card, borderColor: "var(--clay)", borderWidth: 2, background: "#FCF3E8" }}>
                <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase" }}>Your kiln</div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
                  <div>
                    <div style={{ fontFamily: "var(--display)", fontSize: 21, fontWeight: 700 }}>{kiln.name}</div>
                    <div style={{ fontSize: 13, color: "var(--muted)" }}>
                      {kiln.shape === "round" ? `⌀ ${cmIn(kiln.dia)}` : `${kiln.w} × ${kiln.d} cm`} · height {cmIn(kiln.height)}
                    </div>
                  </div>
                  <button style={btnGhost} onClick={() => setChangingKiln(true)}>Change</button>
                </div>
              </div>
            ) : (
              <>
                <p style={{ color: "var(--muted)", fontSize: 13.5, margin: "2px 0 0" }}>
                  Pick your kiln. Interior sizes for the listed models are approximate; check your manual or add your own.
                </p>
                {allKilns.map((k) => (
                  <button key={k.id} onClick={() => { setKilnId(k.id); setChangingKiln(false); }} style={{
                    ...card, textAlign: "left", cursor: "pointer", fontFamily: "inherit",
                    borderColor: kilnId === k.id ? "var(--clay)" : "var(--line)",
                    borderWidth: kilnId === k.id ? 2.5 : 1.5,
                    background: kilnId === k.id ? "#FCF3E8" : "#fff",
                    display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, color: "var(--ink)",
                  }}>
                    <div>
                      <div style={{ fontFamily: "var(--display)", fontSize: 17, fontWeight: 700 }}>{k.name}</div>
                      <div style={{ fontSize: 13, color: "var(--muted)" }}>
                        {k.shape === "round" ? `⌀ ${cmIn(k.dia)}` : `${k.w} × ${k.d} cm`} · height {cmIn(k.height)}
                      </div>
                    </div>
                    {kilnId === k.id && <span style={{ color: "var(--clay)", fontWeight: 800, fontSize: 20 }}>✓</span>}
                  </button>
                ))}

                {!addingKiln ? (
                  <button style={btnGhost} onClick={() => setAddingKiln(true)}>+ Add my kiln model</button>
                ) : (
                  <div style={{ ...card, background: "#FCF3E8" }}>
                    <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 10 }}>Custom kiln (interior dimensions)</div>
                    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
                      <Txt label="Model name" value={newKiln.name} placeholder="e.g. My Cromartie" onChange={(v) => setNewKiln({ ...newKiln, name: v })} />
                      <label style={labelStyle}>
                        Chamber shape
                        <select value={newKiln.shape} onChange={(e) => setNewKiln({ ...newKiln, shape: e.target.value })} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14 }}>
                          <option value="round">Round / octagonal (top loader)</option>
                          <option value="rect">Rectangular (front loader)</option>
                        </select>
                      </label>
                      {newKiln.shape === "round"
                        ? <Num label="Interior Ø" value={newKiln.dia} onChange={(v) => setNewKiln({ ...newKiln, dia: v })} />
                        : (<><Num label="Width" value={newKiln.w} onChange={(v) => setNewKiln({ ...newKiln, w: v })} />
                            <Num label="Depth" value={newKiln.d} onChange={(v) => setNewKiln({ ...newKiln, d: v })} /></>)}
                      <Num label="Interior height" value={newKiln.height} onChange={(v) => setNewKiln({ ...newKiln, height: v })} />
                      <button style={btnPrimary} onClick={() => {
                        const id = "custom" + Date.now();
                        setCustomKilns((c) => [...c, { ...newKiln, id, name: newKiln.name || "My kiln" }]);
                        setKilnId(id); setAddingKiln(false); setChangingKiln(false);
                      }}>Save kiln</button>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* kiln furniture belongs with the kiln, not the pots */}
            <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase", marginTop: 8 }}>Kiln furniture</div>
            <button onClick={() => setHalfShelves(!halfShelves)} aria-pressed={halfShelves} style={{
              ...card, cursor: "pointer", fontFamily: "inherit", textAlign: "left", color: "var(--ink)",
              display: "flex", alignItems: "center", gap: 12,
              borderColor: halfShelves ? "var(--glaze)" : "var(--line)", borderWidth: halfShelves ? 2 : 1.5,
              background: halfShelves ? "#F0F5F3" : "#fff",
            }}>
              <Toggle on={halfShelves} />
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>I have half shelves</div>
                <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5 }}>
                  Lets one half of a shelf hold tall pots while the other half stacks two tiers of short pots.
                </div>
              </div>
            </button>
          </div>
        )}

        {/* ============ PLAN TAB ============ */}
        {tab === "plan" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {!kiln && (
              <div style={{ ...card, textAlign: "center", color: "var(--muted)" }}>
                Choose a kiln first. <button onClick={() => setTab("kiln")} style={{ background: "none", border: "none", color: "var(--glaze)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: "inherit" }}>Go to Kiln →</button>
              </div>
            )}
            {kiln && pots.length === 0 && (
              <div style={{ ...card, textAlign: "center", color: "var(--muted)" }}>
                Add some pots first. <button onClick={() => setTab("pots")} style={{ background: "none", border: "none", color: "var(--glaze)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: "inherit" }}>Go to Pots →</button>
              </div>
            )}

            {/* Doherty threshold: instant feedback while the plan is worked out */}
            {(planning || optimising) && (
              <div role="status" style={{ ...card, display: "flex", alignItems: "center", gap: 12, background: "var(--ink)", color: "var(--bisque)", borderColor: "var(--ink)" }}>
                <span aria-hidden="true" className="kl-spin" style={{ width: 18, height: 18, borderRadius: "50%", border: "2.5px solid rgba(246,239,230,0.3)", borderTopColor: "var(--ember)", flex: "none" }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 14.5, fontWeight: 600 }}>
                    {planning ? (result ? "Updating the plan…" : `Arranging ${plural(pots.length, "pot")} on the shelves…`) : "Tightening the layout…"}
                  </span>
                  {optimising && (
                    <span style={{ display: "block", fontSize: 12.5, opacity: 0.8, marginTop: 2 }}>
                      Shelf {squeezeInfo?.shelf ?? 1}{squeezeInfo?.gained ? ` · room found for ${plural(squeezeInfo.gained, "more pot")}` : " · nudging pots to make room for more"}
                    </span>
                  )}
                </span>
                {optimising && (
                  <button onClick={() => { if (squeezeRef.current) squeezeRef.current.stop = true; }}
                    style={{ flex: "none", background: "transparent", color: "var(--bisque)", border: "1.5px solid rgba(246,239,230,0.5)", borderRadius: 10, padding: "7px 10px", fontFamily: "inherit", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
                    Use this plan
                  </button>
                )}
              </div>
            )}
            {result && (
              <div aria-busy={planning || optimising} style={{ display: "flex", flexDirection: "column", gap: 14, opacity: planning ? 0.4 : optimising ? 0.7 : 1, transition: "opacity 0.2s", pointerEvents: planning || optimising ? "none" : undefined }}>
                {/* what didn't fit: the one result that needs action, so it stands apart */}
                {leftOut.length > 0 && (
                  <div role="alert" style={{ ...card, background: "var(--warn-bg)", borderColor: "var(--clay)", borderWidth: 2 }}>
                    <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700, color: "var(--clay)" }}>
                      {plural(leftOut.length, "pot")} won't fit in this firing
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "8px 0" }}>
                      {leftOut.map((p) => (
                        <span key={p.id} style={{ background: "#fff", border: `2px solid ${p.color}`, borderRadius: 16, padding: "3px 10px", fontSize: 13, fontWeight: 700 }}>{p.label}</span>
                      ))}
                    </div>
                    <div style={{ fontSize: 13, color: "var(--ink)", lineHeight: 1.5 }}>
                      {result.unplaceable.length > 0 && <>{plural(result.unplaceable.length, "piece is", "pieces are")} too large for this kiln. </>}
                      {result.overflow.length > 0 && <>{result.unplaceable.length > 0 ? "The others need" : leftOut.length === 1 ? "It needs" : "They need"} a second firing{!halfShelves ? ", or try half shelves on the Kiln tab" : ""}.</>}
                    </div>
                  </div>
                )}

                {/* summary + loading progress */}
                <div style={{ ...card, background: "var(--ink)", color: "var(--bisque)", display: "flex", gap: 20, flexWrap: "wrap", alignItems: "center" }}>
                  <StackSVG result={result} kiln={kiln} />
                  <div style={{ flex: 1, minWidth: 190 }}>
                    <div style={{ fontFamily: "var(--display)", fontSize: 22, fontWeight: 700 }}>{kiln.name}</div>
                    <div style={{ fontSize: 14, opacity: 0.9, lineHeight: 1.7, fontVariantNumeric: "tabular-nums" }}>
                      <b>{placedCount}</b> of {plural(pots.length, "pot")} placed on <b>{plural(result.layers.length, "shelf", "shelves")}</b>
                      {result.layers.some((l) => l.kind === "split") && <> ({result.layers.filter((l) => l.kind === "split").length} split)</>}<br />
                      Height used: <b>{result.usedHeight.toFixed(1)}</b> of {kiln.height} cm
                    </div>
                    {/* goal gradient: progress through the loading steps */}
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 12.5, opacity: 0.85, marginBottom: 5 }}>
                        {allLoaded ? "All shelves loaded" : `Loading: ${loaded.size} of ${plural(result.layers.length, "shelf", "shelves")} done`}
                      </div>
                      <div style={{ height: 8, borderRadius: 4, background: "rgba(246,239,230,0.2)", overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${(loaded.size / result.layers.length) * 100}%`, background: "var(--ember)", transition: "width 0.3s" }} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* shelves as loading steps, bottom first */}
                {result.layers.map((planned, i) => {
                  const last = i === result.layers.length - 1;
                  const layer = last && planned.hasPostsAbove ? { ...planned, posts: [], halfPosts: planned.halfPosts, hasPostsAbove: false } : planned;
                  const all = layerAllPots(layer);
                  const potArea = all.reduce((a, p) => a + fpArea(p.footprint), 0);
                  const isDone = loaded.has(i);
                  const where = i === 0 ? (last ? "Only shelf" : "Bottom shelf") : last ? "Top shelf" : `Shelf ${i + 1}`;
                  const toggle = () => setLoaded((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; });
                  return (
                    <div key={i} style={{ ...card, borderColor: isDone ? "var(--glaze)" : "var(--line)", background: isDone ? "#F0F5F3" : "#fff" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase" }}>Step {i + 1} of {result.layers.length}</div>
                          <div style={{ fontFamily: "var(--display)", fontSize: 19, fontWeight: 700 }}>
                            {where}
                            {layer.kind === "split" && <span style={{ fontSize: 11, background: "var(--glaze)", color: "#fff", borderRadius: 8, padding: "2px 7px", verticalAlign: "middle", fontFamily: "var(--body)", marginLeft: 6 }}>SPLIT</span>}
                          </div>
                          <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                            {layer.kind === "split"
                              ? <>{plural(all.length, "pot")}: {layer.tall.pots.length} tall, {layer.tier1.pots.length} below and {layer.tier2.pots.length} on the ½ shelf</>
                              : <>{plural(all.length, "pot")} · tallest {layer.tallest} cm · {((potArea / shelfArea) * 100).toFixed(0)}% of the shelf</>}
                          </div>
                          {layer.method && (
                            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>
                              <b style={{ color: "var(--ink)", fontWeight: 600 }}>{layer.method}</b>
                              {layer.tried && layer.tried.length > 1 && <> · best of {layer.tried.length} methods ({layer.tried.map((t) => `${t.name.toLowerCase()} ${t.count}`).join(", ")})</>}
                              {layer.squeezed > 0 && <> · +{layer.squeezed} squeezed in</>}
                            </div>
                          )}
                        </div>
                        <button onClick={toggle} aria-pressed={isDone} data-haptic={isDone ? "light" : "medium"} style={{
                          ...btnGhost, flexShrink: 0, minHeight: 40, fontWeight: 700,
                          ...(isDone ? { background: "var(--glaze)", color: "#fff", borderColor: "var(--glaze)" } : {}),
                        }}>{isDone ? "✓ Loaded" : "Mark loaded"}</button>
                      </div>
                      {!isDone && (
                        <>
                          <div style={{ display: "flex", justifyContent: "center", marginTop: 8 }}>
                            <ShelfSVG layer={layer} kiln={kiln} index={i} />
                          </div>
                          <div style={{ fontSize: 12.5, color: "var(--muted)", textAlign: "center" }}>
                            {layer.isBottom && "Sits on 1″ risers, with at least 4″ of room for tall pots. "}
                            {layer.hasPostsAbove ? `Posts: stack to ${(layer.band ?? layer.tallest + result.headroom).toFixed(1)} cm, in the same four spots as below.` : "Nothing above this shelf, so no posts needed."}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}

                {allLoaded && (
                  <div style={{ ...card, borderColor: "var(--glaze)", textAlign: "center" }}>
                    <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700 }}>Kiln loaded 🎉</div>
                    <div style={{ fontSize: 13, color: "var(--muted)" }}>Log the firing below to add today's date to every pot's history.</div>
                  </div>
                )}

                <p style={{ fontSize: 12, color: "var(--muted)", textAlign: "center", lineHeight: 1.6, margin: 0 }}>
                  ▪ black squares are 1″ × 1″ posts{halfShelves && <> · <span style={{ color: "var(--glaze)" }}>▪ teal squares hold the ½ shelf</span></>}
                  {halfShelves && <><br />Split shelves: load the dashed pots first, then the ½ shelf and the pots on it.</>}
                  <br />Turn each piece to match the drawing.
                </p>

                {/* rarely changed, so tucked below the result */}
                <details style={card}>
                  <summary style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    {sectionTitle("Loading rules")}
                    <span style={{ fontSize: 12.5, color: "var(--muted)" }}>gap {gap} cm · headroom {headroom} cm ▾</span>
                  </summary>
                  <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-end", marginTop: 12 }}>
                    <Num label="Gap between pots" value={gap} onChange={setGap} step={0.1} min={0} />
                    <Num label="Headroom above pots" value={headroom} onChange={setHeadroom} step={0.5} min={0} />
                  </div>
                  <ul style={{ fontSize: 12.5, color: "var(--muted)", margin: "12px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
                    <li>Pots stay at least 1″ from the kiln wall</li>
                    <li>Four 1″ posts per shelf, in the same spots on every level</li>
                    <li>Shelves are 1″ thick; the bottom one sits on 1″ risers</li>
                    <li>The bottom shelf keeps at least 4″ of room and prefers tall pots</li>
                  </ul>
                </details>

                {firingLog.some((f) => !f.sample) && (
                  <div style={card}>
                    {sectionTitle("Recent firings")}
                    {firingLog.filter((f) => !f.sample).slice(0, 5).map((f, i, arr) => (
                      <div key={f.id || i} style={{ fontSize: 13.5, padding: "6px 0", borderBottom: i < arr.length - 1 ? "1px solid var(--line)" : "none" }}>
                        🔥 <b>{f.date}</b> · {f.type || "Firing"} · {f.kiln} · {plural(f.pots ?? f.count ?? 0, "pot")}
                      </div>
                    ))}
                    <button style={{ ...btnGhost, marginTop: 10 }} onClick={() => setTab("insights")}>See all in Insights →</button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {/* ============ INSIGHTS TAB ============ */}
        {tab === "insights" && (
          <InsightsView
            firings={firingLog}
            onLoadSample={() => setFiringLog((log) => [...log, ...sampleFirings()].sort((a, b) => (a.date < b.date ? 1 : -1)))}
            onClearSample={() => setFiringLog((log) => log.filter((f) => !f.sample))}
            onDelete={(id) => {
              const gone = firingLog.find((f) => f.id === id);
              setFiringLog((log) => log.filter((f) => f.id !== id));
              if (gone) showToast(`Deleted the firing on ${gone.date}`, "Undo", () => setFiringLog((log) => [...log, gone].sort((a, b) => (a.date < b.date ? 1 : -1))));
            }}
            onGoPlan={() => setTab("plan")}
          />
        )}
      </main>

      {/* floating action bar */}
      {fab && (
        <div style={{ position: "fixed", bottom: 0, left: 0, right: 0, display: "flex", justifyContent: "center", padding: "24px 16px calc(18px + env(safe-area-inset-bottom, 0px))", pointerEvents: "none", background: "linear-gradient(transparent, rgba(246,239,230,0.96) 45%)", zIndex: 40 }}>
          <div style={{ pointerEvents: "auto" }}>{fab}</div>
        </div>
      )}

      {/* toast with undo: mistakes are cheap to reverse */}
      {toast && (
        <div role="status" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: "calc(92px + env(safe-area-inset-bottom, 0px))", zIndex: 70,
          display: "flex", alignItems: "center", gap: 14, background: "var(--ink)", color: "var(--bisque)", borderRadius: 12, padding: "10px 14px",
          boxShadow: "0 8px 24px rgba(43,34,28,0.35)", fontSize: 14, maxWidth: "calc(100% - 32px)" }}>
          <span>{toast.text}</span>
          {toast.action && (
            <button onClick={() => { toast.onAction(); setToast(null); }} style={{ background: "none", border: "none", color: "var(--ember)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 2px" }}>
              {toast.action}
            </button>
          )}
        </div>
      )}

      {scanOpen && <ScanModal
        onClose={() => { setScanOpen(false); setPendingPhoto(null); }}
        onSave={(pot) => { addPot(pot); setLastHeight(pot.h); }}
        onDiscard={(draft) => showToast("Unsaved pot discarded", "Keep it", () => { addPot(draft); setLastHeight(draft.h); })}
        potCount={pots.length} lastHeight={lastHeight}
        lastScale={lastScale} onScale={setLastScale} batchMode={batchMode} onBatchMode={setBatchMode} initialPhoto={pendingPhoto}
        sizeLock={sizeLock} onSizeLock={setSizeLock} />}
      {infoG && (
        <InfoModal
          pot={infoG.rep}
          count={infoG.members.length}
          label={infoG.base}
          onChange={(patch) => updateGroup(infoG.groupId, patch)}
          onClose={() => setInfoGroup(null)}
          onRemove={() => removeGroup(infoG)}
        />
      )}
    </div>
  );
}
