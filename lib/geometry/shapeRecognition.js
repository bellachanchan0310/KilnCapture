import { centerPoly, convexHull, minAreaRect, polyAreaAbs, rdp } from "@/lib/geometry/polygon";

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
export function recognizeShape(stroke) {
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
