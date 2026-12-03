import { POST_SIDE, WALL_CLEAR } from "@/lib/constants";

/* Exact clearance check, in cm. Shapes: { c: true, x, y, r } for round pots, and
   { x, y, r, loc, maxEdge } otherwise, where loc is the outline relative to (x, y)
   (resampled so no edge is longer than maxEdge) and r its bounding radius. */
export const segDist = (px, py, ax, ay, bx, by) => {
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
export function edgeBuckets(loc) {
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
export function apart(A, B, lim) {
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
export function placedShape(pot, key, rot, x, y) {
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
export function exactClear(grid, S) {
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
export function postShape(p) {
  const a = ((p.angle || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), h = POST_SIDE / 2, n = 3;
  const corners = [[-h, -h], [h, -h], [h, h], [-h, h]], loc = [];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = corners[i], [bx, by] = corners[(i + 1) % 4];
    for (let k = 0; k < n; k++) { const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n; loc.push({ x: x * c - y * s, y: x * s + y * c }); }
  }
  return { x: p.x, y: p.y, a, r: h * Math.SQRT2, loc, maxEdge: POST_SIDE / n, hash: edgeBuckets(loc) };
}
