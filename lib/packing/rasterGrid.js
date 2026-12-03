import { POST_SIDE, RES, WALL_CLEAR } from "@/lib/constants";
import { distToFp, fpMaxDim } from "@/lib/geometry/footprint";
import { depth, kilnGeom } from "@/lib/kilnGeometry";
import { postShape } from "@/lib/packing/exactClearance";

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

export function rotationsFor(fp) {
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
export function potKernel(fp, rotDeg, gap, cacheKey) {
  const key = `${cacheKey}|${rotDeg}|${gap}`;
  if (cellCache.has(key)) return cellCache.get(key);
  if (cellCache.size > 4000) cellCache.clear(); // keep memory bounded across long sessions
  const reach = Math.max(0, gap - HALF_DIAG), ringReach = reach + 1.5 * RES;
  const R = fpMaxDim(fp) / 2 + ringReach + RES;
  const n = Math.ceil(R / RES) + 1;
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

export function makeGrid(kiln, gap, postCircles, region) {
  const geom = kilnGeom(kiln);
  const { W, D, usable } = geom;
  const gw = Math.round(W / RES), gd = Math.round(D / RES);
  const wpr = Math.ceil(gw / 32) + 2; // spare words so shifted kernels never read past a row
  const occ = new Uint32Array(gd * wpr);
  const set = (x, y) => { occ[y * wpr + (x >> 5)] |= 1 << (x & 31); };
  // the wall line: a spot is refused only if the pot is certainly outside the usable area
  // (closer than WALL_CLEAR to the wall, or off the shelf); `e` is measured from that edge
  const e = Math.max(0, WALL_CLEAR - gap + HALF_DIAG) - WALL_CLEAR;
  for (let gy = 0; gy < gd; gy++) {
    const outRegion = region && (gy < region.min || gy > region.max);
    for (let gx = 0; gx < gw; gx++) {
      const x = (gx + 0.5) * RES, y = (gy + 0.5) * RES;
      const inside = depth(usable, x, y) >= e;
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

export const cloneGrid = (g) => ({ ...g, occ: g.occ.slice(), placed: g.placed.slice(), set: null });

export function fits(grid, k, cx, cy) {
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

export function contact(grid, ring, cx, cy) {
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

export function stampBody(grid, body, cx, cy) {
  for (const [dx, dy] of body) {
    const x = cx + dx, y = cy + dy;
    if (x >= 0 && y >= 0 && x < grid.gw && y < grid.gd) grid.occ[y * grid.wpr + (x >> 5)] |= 1 << (x & 31);
  }
}

// grid cells ordered by distance from a fill origin (cached per grid size and origin)
const orderCache = new Map();
export function cellOrder(gw, gd, ox, oy) {
  const key = `${gw}x${gd}@${ox},${oy}`;
  if (orderCache.has(key)) return orderCache.get(key);
  const idx = new Int32Array(gw * gd), dist = new Float32Array(gw * gd);
  for (let y = 0; y < gd; y++) for (let x = 0; x < gw; x++) { const i = y * gw + x; idx[i] = i; dist[i] = (x - ox) ** 2 + (y - oy) ** 2; }
  idx.sort((a, b) => dist[a] - dist[b]);
  orderCache.set(key, idx);
  return idx;
}

export function clearance(grid) {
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

// How many taken cells a kernel would cover at (cx, cy); -1 if it reaches past the grid.
// Zero means the spot is free on the grid; small numbers mean "almost fits".
export function overlapCount(grid, k, cx, cy) {
  const left = cx + k.minX, top = cy + k.minY;
  if (left < 0 || top < 0 || cx + k.maxX >= grid.gw || cy + k.maxY >= grid.gd) return -1;
  const wi = left >> 5, sh = k.shifted[left & 31], sw = k.sw, wpr = grid.wpr, occ = grid.occ;
  let n = 0;
  for (let r = 0; r < k.rows; r++) {
    const base = (top + r) * wpr + wi, kb = r * sw;
    for (let j = 0; j < sw; j++) { const v = occ[base + j] & sh[kb + j]; if (v) n += popcount(v); }
  }
  return n;
}

// grid cell of a pot centred at (x, y) cm (placements sit at cell centres)
export const toCell = (v) => Math.round(v / RES - 0.5);

// Mark the cells whose centre lies inside an exact placed shape (see exactClearance: { c, x, y, r }
// for round pots, { x, y, loc } otherwise). A scanline fill: much cheaper than building a kernel
// for an arbitrary angle, and the same cells as a kernel's body.
export function stampShape(grid, S) {
  const { gw, gd, wpr, occ } = grid;
  const set = (gx, gy) => { occ[gy * wpr + (gx >> 5)] |= 1 << (gx & 31); };
  const y0 = Math.max(0, Math.ceil((S.y - S.r) / RES - 0.5)), y1 = Math.min(gd - 1, Math.floor((S.y + S.r) / RES - 0.5));
  if (S.c) {
    for (let gy = y0; gy <= y1; gy++) {
      const dy = (gy + 0.5) * RES - S.y, h = S.r * S.r - dy * dy;
      if (h < 0) continue;
      const w = Math.sqrt(h), a = Math.max(0, Math.ceil((S.x - w) / RES - 0.5)), b = Math.min(gw - 1, Math.floor((S.x + w) / RES - 0.5));
      for (let gx = a; gx <= b; gx++) set(gx, gy);
    }
    return;
  }
  const P = S.loc, xs = [];
  for (let gy = y0; gy <= y1; gy++) {
    const v = (gy + 0.5) * RES - S.y;
    xs.length = 0;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++)
      if ((P[i].y > v) !== (P[j].y > v)) xs.push(P[j].x + ((v - P[j].y) * (P[i].x - P[j].x)) / (P[i].y - P[j].y));
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil((S.x + xs[k]) / RES - 0.5)), b = Math.min(gw - 1, Math.floor((S.x + xs[k + 1]) / RES - 0.5));
      for (let gx = a; gx <= b; gx++) set(gx, gy);
    }
  }
}
