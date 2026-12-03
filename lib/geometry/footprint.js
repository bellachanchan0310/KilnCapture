import { minAreaRect } from "@/lib/geometry/polygon";

/* ---------------- Footprint geometry ---------------- */
// footprint: {type:'circle', dia} | {type:'rect', w, d} | {type:'poly', pts:[{x,y}]} (pts centred on centroid, cm)

export function fpArea(fp) {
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

export function fpMaxDim(fp) {
  if (fp.type === "circle") return fp.dia;
  if (fp.type === "rect") return Math.hypot(fp.w, fp.d);
  let m = 0;
  const p = fp.pts;
  for (let i = 0; i < p.length; i++)
    for (let j = i + 1; j < p.length; j++) m = Math.max(m, Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y));
  return m;
}

export function describeFp(fp) {
  if (fp.type === "circle") return `⌀ ${fp.dia.toFixed(1)} cm`;
  if (fp.type === "rect") return `${fp.w.toFixed(1)} × ${fp.d.toFixed(1)} cm`;
  return `free-form · ${fpArea(fp).toFixed(0)} cm² · max ${fpMaxDim(fp).toFixed(1)} cm`;
}

export function pointInFp(fp, x, y) {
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

// The pot at one angle: its true cells, its gap-grown cells, and a 1-cell ring around those (for contact).
// Distance (cm) from a point to a footprint's outline, in the pot's own frame; 0 inside.
export function distToFp(fp, x, y) {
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

/* ---------------- Scan modal ---------------- */

// Longest side of the tightest box around an outline: what a ruler held
// across the widest part measures (a circle's diameter, a rectangle's long side).
export const longSide = (pts) => { const r = minAreaRect(pts); return Math.max(r.w, r.h); };
export const fpLongSideCm = (fp) =>
  fp.type === "circle" ? fp.dia : fp.type === "rect" ? Math.max(fp.w, fp.d) : longSide(fp.pts);

// The span `longSide` measures, as a line to show the user: across the outline's tightest box,
// along its long side, through its middle, from one edge to the other. For a round pot that is
// the diameter; for an oval, the long axis. Ticks are short cross-bars at each end.
export function widestSpan(pts) {
  const r = minAreaRect(pts);
  const along = r.w >= r.h ? r.angle : r.angle + Math.PI / 2;
  const half = Math.max(r.w, r.h) / 2, tick = Math.max(r.w, r.h) * 0.06;
  const ux = Math.cos(along), uy = Math.sin(along);
  const a = { x: r.cx - ux * half, y: r.cy - uy * half };
  const b = { x: r.cx + ux * half, y: r.cy + uy * half };
  const bar = (p) => [{ x: p.x + uy * tick, y: p.y - ux * tick }, { x: p.x - uy * tick, y: p.y + ux * tick }];
  return { a, b, length: half * 2, ticks: [bar(a), bar(b)] };
}
