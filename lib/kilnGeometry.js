/* The shape of a kiln seen from above, and where pots may stand on its shelves.
   Lengths in cm. Plan coordinates: x across (0..W), y front to back (0..D), y grows toward the
   front (the bottom of the 2D drawing), so the kiln's door or lid hinge side is at y = 0.

   A kiln is one of:
     { shape: "round", dia }                  cylindrical chamber
     { shape: "rect", w, d }                  box chamber (front loaders)
     { shape: "poly", sides, dia }            many-sided chamber (most top loaders: Skutt, L&L...)
                                              `dia` is measured corner to corner, as makers quote it
   plus, optionally, the maker's shelf:
     shelf: { shape: "round", dia } | { shape: "poly", sides, dia } | { shape: "rect", w, d }

   Pots must stand on the shelf and stay WALL_CLEAR (1") from the chamber wall, so the usable
   area is the chamber pulled in by 1", cut down to the shelf. Without shelf data the shelf is
   drawn just inside the wall (SHELF_INSET). Every outline is centred in the W x D box. */

import { WALL_CLEAR } from "@/lib/constants";

const SHELF_INSET = 0.3; // gap between the chamber wall and a shelf when the maker's size isn't known
const CIRCLE_SIDES = 180; // a circle cut against a polygon becomes a polygon with this many sides

/* ---------------- regions: { type: "circle", cx, cy, r } | { type: "poly", pts, edges } ---------------- */

// convex polygon with an inward normal per edge: inside means n . (p - a) >= 0 for every edge
export function polyRegion(pts) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const edges = pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    if (nx * (cx - a.x) + ny * (cy - a.y) < 0) { nx = -nx; ny = -ny; }
    return { ax: a.x, ay: a.y, nx, ny, c: nx * a.x + ny * a.y };
  });
  return { type: "poly", pts, edges };
}

// Regular polygon with a flat side facing the front (and back, for an even number of sides).
export function regularPolygon(cx, cy, R, sides) {
  const pts = [];
  for (let k = 0; k < sides; k++) {
    const a = Math.PI / 2 + Math.PI / sides + (2 * Math.PI * k) / sides;
    pts.push({ x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) });
  }
  return polyRegion(pts);
}

// how far (x, y) is inside the region; negative outside
export function depth(region, x, y) {
  if (region.type === "circle") return region.r - Math.hypot(x - region.cx, y - region.cy);
  let m = Infinity;
  for (const e of region.edges) { const d = e.nx * x + e.ny * y - e.c; if (d < m) m = d; }
  return m;
}

export function regionArea(region) {
  if (region.type === "circle") return Math.PI * region.r ** 2;
  let a = 0;
  const p = region.pts;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y; }
  return Math.abs(a) / 2;
}

// the region shrunk by `d` all round (every edge moved in; neighbouring edges re-met)
export function inset(region, d) {
  if (region.type === "circle") return { ...region, r: region.r - d };
  const lines = region.edges.map((e) => ({ nx: e.nx, ny: e.ny, c: e.c + d }));
  const pts = lines.map((l1, i) => {
    const l0 = lines[(i - 1 + lines.length) % lines.length];
    const det = l0.nx * l1.ny - l0.ny * l1.nx;
    return { x: (l0.c * l1.ny - l1.c * l0.ny) / det, y: (l0.nx * l1.c - l1.nx * l0.c) / det };
  });
  return polyRegion(pts);
}

const asPoly = (region) => {
  if (region.type === "poly") return region;
  const pts = [];
  for (let k = 0; k < CIRCLE_SIDES; k++) {
    const a = (2 * Math.PI * k) / CIRCLE_SIDES;
    pts.push({ x: region.cx + region.r * Math.cos(a), y: region.cy + region.r * Math.sin(a) });
  }
  return polyRegion(pts);
};

// keep the part of a convex polygon where n . p >= c (Sutherland-Hodgman, one edge)
export function clipHalfPlane(pts, nx, ny, c) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const da = nx * a.x + ny * a.y - c, db = nx * b.x + ny * b.y - c;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
  }
  return out;
}

// overlap of two convex regions; stays a circle, or one of the two, where it can
export function intersect(A, B) {
  if (A.type === "circle" && B.type === "circle" && A.cx === B.cx && A.cy === B.cy) return A.r <= B.r ? A : B;
  const contains = (outer, inner) => (inner.type === "circle"
    ? depth(outer, inner.cx, inner.cy) >= inner.r - 1e-9
    : inner.pts.every((p) => depth(outer, p.x, p.y) >= -1e-9));
  if (contains(A, B)) return B;
  if (contains(B, A)) return A;
  let pts = asPoly(A).pts;
  for (const e of asPoly(B).edges) pts = clipHalfPlane(pts, e.nx, e.ny, e.c);
  return polyRegion(pts);
}

// outline points of a region (circles sampled), for drawing
export function outlinePoints(region, n = 96) {
  if (region.type === "poly") return region.pts;
  return Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n;
    return { x: region.cx + region.r * Math.cos(a), y: region.cy + region.r * Math.sin(a) };
  });
}

/* ---------------- the kiln ---------------- */

// a round, many-sided or box outline centred on (cx, cy)
export const outlineOf = (spec, cx, cy) => {
  if (spec.shape === "poly") return regularPolygon(cx, cy, spec.dia / 2, spec.sides);
  if (spec.shape === "rect") {
    const hw = spec.w / 2, hd = spec.d / 2;
    return polyRegion([{ x: cx - hw, y: cy - hd }, { x: cx + hw, y: cy - hd }, { x: cx + hw, y: cy + hd }, { x: cx - hw, y: cy + hd }]);
  }
  return { type: "circle", cx, cy, r: spec.dia / 2 };
};

const cache = new Map();

// Everything the planner and the drawings need about a kiln's floor plan.
//   W, D: the box the chamber sits in   chamber, shelf, usable: regions
//   usableArea, shelfArea: cm^2         rect: true for box kilns (rows along the walls suit them)
export function kilnGeom(kiln) {
  const sh = kiln.shelf;
  const key = JSON.stringify([kiln.shape, kiln.dia, kiln.w, kiln.d, kiln.sides, sh && [sh.shape, sh.dia, sh.sides, sh.w, sh.d]]);
  let g = cache.get(key);
  if (g) return g;
  const rect = kiln.shape === "rect";
  const W = rect ? kiln.w : kiln.dia, D = rect ? kiln.d : kiln.dia;
  const cx = W / 2, cy = D / 2;
  const chamber = rect
    ? polyRegion([{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: D }, { x: 0, y: D }])
    : outlineOf(kiln, cx, cy);
  const makerShelf = sh && (sh.shape === "rect" ? sh.w > 0 && sh.d > 0 : sh.dia > 0) ? outlineOf(sh, cx, cy) : null;
  const shelf = makerShelf ? intersect(makerShelf, inset(chamber, 0)) : inset(chamber, SHELF_INSET);
  const awayFromWall = inset(chamber, WALL_CLEAR);
  const usable = makerShelf ? intersect(awayFromWall, makerShelf) : awayFromWall;
  g = { key, W, D, cx, cy, rect, chamber, shelf, usable, makerShelf: !!makerShelf, usableArea: regionArea(usable), shelfArea: regionArea(shelf) };
  cache.set(key, g);
  return g;
}

// Distance from the centre to the edge of `region` heading at `deg` degrees (0 = +x, 90 = front).
export function reach(region, deg, cx, cy) {
  const ux = Math.cos((deg * Math.PI) / 180), uy = Math.sin((deg * Math.PI) / 180);
  if (region.type === "circle") return region.r;
  let best = Infinity;
  for (const e of region.edges) {
    const dn = -(e.nx * ux + e.ny * uy); // how fast the edge comes closer along the ray
    if (dn > 1e-9) best = Math.min(best, (e.nx * cx + e.ny * cy - e.c) / dn);
  }
  return best;
}
