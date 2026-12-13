/* ---------------- The kiln wall in a photo, with perspective ----------------
   Seen from straight above, the wall is a regular polygon with the kiln's own number of sides
   (a circle for round kilns). Photos are rarely straight above: the camera leans, or the photo
   is of a screen, so the wall comes out stretched and squeezed. Any such view of a flat outline
   is a homography (perspective transform) of the ideal one. So an outline here is:
     the ideal polygon in "unit" coordinates (corners on a circle of radius 1, centre 0,0,
     flat side toward +y as on the kiln plan), plus the homography that maps it into the photo.
   The homography is set by where four control points of the ideal polygon land in the photo
   (`q`): the outline's points straight right, down, left and up of the centre. Those are the
   four handles a person can drag. */

const DEG = Math.PI / 180;

// corners of the ideal polygon (radius 1); sides 0 = circle
export function unitRing(sides, n = 72) {
  const k = sides || n, pts = [];
  for (let i = 0; i < k; i++) {
    const a = Math.PI / 2 + (sides ? Math.PI / sides : 0) + (2 * Math.PI * i) / k;
    pts.push({ x: Math.cos(a), y: Math.sin(a) });
  }
  return pts;
}

// distance from the centre to the ideal outline heading at angle `a`
export function unitReach(sides, a) {
  if (!sides) return 1;
  const ap = Math.cos(Math.PI / sides); // apothem
  // edge normals point at pi/2 + 2 pi k / sides
  const step = (2 * Math.PI) / sides;
  let d = (a - Math.PI / 2) % step;
  if (d < 0) d += step;
  if (d > step / 2) d -= step;
  return ap / Math.cos(d);
}

// the four control points in unit coordinates: right, down, left, up
export function unitControls(sides) {
  return [0, 90, 180, 270].map((deg) => {
    const r = unitReach(sides, deg * DEG);
    return { x: r * Math.cos(deg * DEG), y: r * Math.sin(deg * DEG) };
  });
}

/* ---- homographies ---- */

// 3x3 (row-major, h[8] = 1) taking the four points `src` to `dst`
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

function solve(A, b) { // Gaussian elimination with partial pivoting
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

export function applyH(H, p) {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

export function invertH(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const inv = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det);
  return inv.map((v) => v / inv[8]);
}

/* ---- outlines ---- */

// An outline from its four photo-space control points. Carries what the rest of the app reads:
// H (unit -> photo), Hinv, centre (cx, cy) and R, the average centre-to-corner size in pixels.
export function makeOutline(q, sides) {
  const H = homography(unitControls(sides), q);
  if (!H) return null;
  const Hinv = invertH(H), c = applyH(H, { x: 0, y: 0 });
  const ring = unitRing(sides, 36).map((p) => applyH(H, p));
  const R = ring.reduce((t, p) => t + Math.hypot(p.x - c.x, p.y - c.y), 0) / ring.length;
  return { q, sides, H, Hinv, cx: c.x, cy: c.y, R };
}

// the outline of a straight-down photo: centre, size (centre to corner) and turn; `squash`
// shortens it top to bottom, as a camera leaning forward or back does
const place = (cx, cy, R, rot, squash) => {
  const c = Math.cos(rot), s = Math.sin(rot);
  return (p) => ({ x: cx + R * (p.x * c - p.y * s), y: cy + R * squash * (p.x * s + p.y * c) });
};
export function outlineFromCircle(cx, cy, R, rot, sides, squash = 1) {
  return makeOutline(unitControls(sides).map(place(cx, cy, R, rot, squash)), sides);
}

export const ringPoints = (o, n = 72) => unitRing(o.sides, n).map((p) => applyH(o.H, p));
export const toUnit = (o, p) => applyH(o.Hinv, p);
export const fromUnit = (o, p) => applyH(o.H, p);

// is a photo point inside the outline shrunk to `k` of its size (in the kiln's own frame)?
export function insideOutline(o, p, k = 1) {
  const u = toUnit(o, p), r = Math.hypot(u.x, u.y);
  return r <= k * unitReach(o.sides, Math.atan2(u.y, u.x)) + 1e-9;
}

/* ---- fitting to a photo ----
   `grad` = { w, h, GX, GY }: brightness gradients of the photo at some small size.
   A wall edge runs straight along the outline, so a sample counts the part of the gradient
   across the outline (pot rims crossing it at an angle count less). The score of an outline is
   a low percentile of its samples: the whole ring has to sit on an edge, not just a few bright
   spots; a few samples hidden behind pots or posts don't sink it. */

function samples(o, per) {
  const ring = ringPoints(o, 40), out = [];
  const m = o.sides ? per : Math.max(2, Math.round(per / 4));
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len;
    for (let k = 0; k < m; k++) out.push({ x: a.x + ((b.x - a.x) * (k + 0.5)) / m, y: a.y + ((b.y - a.y) * (k + 0.5)) / m, nx, ny });
  }
  return out;
}

/* Score from signed samples, `per` per side in order. A wall side is one straight edge, so each
   side scores the median along it (a side that only grazes a pot rim scores low). A brick
   course is lighter on the same side all the way round, so the sides' signs must agree; the
   ring scores a low percentile over its sides, so a few sides hidden behind pots don't sink it. */
function ringStat(vals, per, sides) {
  const group = sides ? per : per * 5; // circles: 40 segments in 8 runs
  const meds = [];
  for (let i = 0; i + group <= vals.length; i += group) {
    const g = Array.from(vals.slice(i, i + group)).sort((a, b) => a - b);
    meds.push(g[Math.floor(g.length / 2)]);
  }
  const sign = meds.reduce((t, v) => t + v, 0) >= 0 ? 1 : -1;
  const m = meds.map((v) => v * sign).sort((a, b) => a - b);
  return m[Math.floor(m.length * 0.25)] * 0.5 + m[Math.floor(m.length * 0.5)] * 0.5;
}

export function scoreOutline(o, grad, per = 10) {
  if (!o) return -1;
  const { w, h, GX, GY } = grad;
  const v = samples(o, per).map((p) => {
    // strongest edge within a pixel of the sample, keeping its sign
    let m = 0;
    const px = Math.round(p.x), py = Math.round(p.y);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = px + dx, y = py + dy;
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      const i = y * w + x, val = GX[i] * p.nx + GY[i] * p.ny;
      if (Math.abs(val) > Math.abs(m)) m = val;
    }
    return m;
  });
  return ringStat(v, o.sides ? per : Math.max(2, Math.round(per / 4)), o.sides);
}

export function gradients(data, w, h) {
  const L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = 0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2];
  const GX = new Float32Array(w * h), GY = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    GX[i] = L[i - w + 1] + 2 * L[i + 1] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - 1] - L[i + w - 1];
    GY[i] = L[i + w - 1] + 2 * L[i + w] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - w] - L[i - w + 1];
  }
  return { w, h, GX, GY };
}

// Move the four control points (one at a time, then all together) while the score improves.
// A real view bends the outline only so far: after taking out any shared move, turn and resize
// (which are free), each handle may be off by at most `bend` of the size.
function bentTooFar(q, q0, R0, bend) {
  const mean = (pts) => ({ x: pts.reduce((t, p) => t + p.x, 0) / 4, y: pts.reduce((t, p) => t + p.y, 0) / 4 });
  const c = mean(q), c0 = mean(q0);
  if (Math.hypot(c.x - c0.x, c.y - c0.y) > 0.25 * R0) return true;
  // best turn and resize taking q0 onto q (as complex numbers: z = a * z0)
  let re = 0, im = 0, n0 = 0;
  for (let i = 0; i < 4; i++) {
    const x0 = q0[i].x - c0.x, y0 = q0[i].y - c0.y, x = q[i].x - c.x, y = q[i].y - c.y;
    re += x0 * x + y0 * y; im += x0 * y - y0 * x; n0 += x0 * x0 + y0 * y0;
  }
  re /= n0; im /= n0;
  return q.some((p, i) => {
    const x0 = q0[i].x - c0.x, y0 = q0[i].y - c0.y;
    return Math.hypot(p.x - c.x - (re * x0 - im * y0), p.y - c.y - (re * y0 + im * x0)) > bend * R0;
  });
}

export function refineOutline(o, grad, { steps = [0.06, 0.03, 0.015, 0.007], per = 10, bend = 0.14 } = {}) {
  let best = o, bestS = scoreOutline(o, grad, per);
  const q0 = o.q, R0 = o.R;
  for (const f of steps) {
    const d = f * best.R;
    for (let round = 0; round < 6; round++) {
      let moved = false;
      const tries = [];
      for (let i = 0; i < 4; i++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) tries.push((q) => q.map((p, j) => (j === i ? { x: p.x + dx * d, y: p.y + dy * d } : p)));
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) tries.push((q) => q.map((p) => ({ x: p.x + dx * d, y: p.y + dy * d })));
      for (const k of [1 + f, 1 - f]) tries.push((q) => q.map((p) => ({ x: best.cx + (p.x - best.cx) * k, y: best.cy + (p.y - best.cy) * k })));
      for (const a of [f, -f]) tries.push((q) => q.map((p) => { // turn about the middle
        const c = Math.cos(a), sn = Math.sin(a), dx = p.x - best.cx, dy = p.y - best.cy;
        return { x: best.cx + dx * c - dy * sn, y: best.cy + dx * sn + dy * c };
      }));
      for (const t of tries) {
        const q = t(best.q);
        if (bentTooFar(q, q0, R0, bend)) continue;
        const c = makeOutline(q, best.sides);
        if (!c || c.R < 5) continue;
        const s = scoreOutline(c, grad, per);
        if (s > bestS) { best = c; bestS = s; moved = true; }
      }
      if (!moved) break;
    }
  }
  return { outline: best, score: bestS };
}

// Fast score for straight-down outlines (no perspective): the samples of the ideal outline are
// worked out once, then only moved, turned and squashed.
function coarseScorer(grad, sides, per) {
  const unit = unitRing(sides, 40), base = [];
  const m = sides ? per : Math.max(2, Math.round(per / 4));
  for (let i = 0; i < unit.length; i++) {
    const a = unit[i], b = unit[(i + 1) % unit.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y), nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len;
    for (let k = 0; k < m; k++) base.push({ x: a.x + ((b.x - a.x) * (k + 0.5)) / m, y: a.y + ((b.y - a.y) * (k + 0.5)) / m, nx, ny });
  }
  const { w, h, GX, GY } = grad, vals = new Float32Array(base.length);
  return (cx, cy, R, rot, squash) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    for (let i = 0; i < base.length; i++) {
      const p = base[i];
      const x = Math.round(cx + R * (p.x * c - p.y * s)), y = Math.round(cy + R * squash * (p.x * s + p.y * c));
      // the normal of a squashed outline: turn, then scale by the inverse squash and renormalise
      let nx = p.nx * c - p.ny * s, ny = (p.nx * s + p.ny * c) / squash;
      const nl = Math.hypot(nx, ny); nx /= nl; ny /= nl;
      let best = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 1 || yy < 1 || xx >= w - 1 || yy >= h - 1) continue;
        const j = yy * w + xx, v = GX[j] * nx + GY[j] * ny;
        if (Math.abs(v) > Math.abs(best)) best = v;
      }
      vals[i] = best;
    }
    return ringStat(vals, m, sides);
  };
}

/* Find the wall. `coarse`, `fine` and `sharp` are gradients of the same photo at about 160,
   320 and full working size. `load` (optional) is the loaded shelf as the segmenter sees it:
   { pts (outline, `coarse` pixels), area }.
   1. For each size, the straight-down outline (middle, turn, squash for a leaning camera) that
      runs best along edges.
   2. The sizes where that peaks are rings: brick courses, the shelf edge, or by chance a ring
      round some pots. Each bends into perspective on the `fine` gradients.
   3. Pick the ring that is strong and, when the loaded shelf is known, closely surrounds it:
      the wall just above the shelf. A ring round some pots doesn't contain the load; an outer
      brick course is much bigger than it.
   4. Snap it onto the edge at full detail.
   Returns { outline, rings (all rings, smallest first, same pixels as outline), index (of the
   pick in rings), strength }. Pixels are `sharp` pixels when given, else `fine`. */
export function fitOutline(coarse, fine, sides, sharp = null, load = null) {
  const { w, h } = coarse, minSide = Math.min(w, h);
  const score = coarseScorer(coarse, sides, 4);
  const rotSpan = sides ? (2 * Math.PI) / sides : 1, rotSteps = sides ? 8 : 1;
  const bySize = [];
  for (let R = 0.2 * minSide; R <= 0.8 * minSide; R += 0.02 * minSide) {
    let best = null;
    for (let fx = 0.22; fx <= 0.781; fx += 0.03) for (let fy = 0.22; fy <= 0.781; fy += 0.03) {
      const cx = fx * w, cy = fy * h;
      for (const squash of [1, 0.93, 0.86, 0.79]) {
        if (cx - R < -0.08 * w || cx + R > 1.08 * w || cy - R * squash < -0.08 * h || cy + R * squash > 1.08 * h) continue;
        for (let r = 0; r < rotSteps; r++) {
          const rot = (r / rotSteps) * rotSpan - rotSpan / 2;
          const sc = score(cx, cy, R, rot, squash);
          if (!best || sc > best.s) best = { cx, cy, R, rot, squash, s: sc };
        }
      }
    }
    if (best) bySize.push(best);
  }
  if (!bySize.length) return null;
  // Neighbouring brick courses blur together at the coarse size, so sweep the size finely on
  // the `fine` gradients around each promising coarse ring; every local peak is a ring.
  const top = Math.max(...bySize.map((p) => p.s));
  const k = fine.w / coarse.w, fineScore = coarseScorer(fine, sides, 8);
  const cands = [];
  for (const b of bySize.filter((p) => p.s > 0 && p.s >= 0.4 * top)) {
    const prof = [];
    for (let f = 0.9; f <= 1.101; f += 0.01) prof.push({ R: b.R * k * f, s: fineScore(b.cx * k, b.cy * k, b.R * k * f, b.rot, b.squash) });
    prof.forEach((p, i) => {
      if (i > 0 && i < prof.length - 1 && p.s >= prof[i - 1].s && p.s >= prof[i + 1].s && p.s > 0) cands.push({ ...b, R: p.R, s: p.s });
    });
  }
  cands.sort((a, b) => b.s - a.s);
  const kept = [];
  for (const c of cands) if (!kept.some((o) => Math.abs(o.R - c.R) < 0.025 * c.R && Math.hypot(o.cx - c.cx, o.cy - c.cy) * k < 0.05 * c.R)) kept.push(c);
  const fineTop = kept.length ? kept[0].s : 0;
  // the turn barely shows at the coarse size (a many-sided wall turned by half a side moves its
  // corners a pixel or two), so search it again here, with the squash
  const chosen = kept.filter((c) => c.s >= 0.4 * fineTop).slice(0, 12).map((c) => {
    let bc = c;
    const d = 0.02 * c.R / k; // centre steps, in coarse pixels
    for (let r = 0; r < (sides ? 24 : 1); r++) for (const dq of [-0.04, 0, 0.04]) for (const dR of [0.985, 1, 1.015])
      for (const dx of [-d, 0, d]) for (const dy of [-d, 0, d]) {
        const rot = (r / 24) * rotSpan - rotSpan / 2, squash = c.squash + dq, cx = c.cx + dx, cy = c.cy + dy, R = c.R * dR;
        const sc = fineScore(cx * k, cy * k, R, rot, squash);
        if (sc > bc.s) bc = { ...c, cx, cy, R, rot, squash, s: sc };
      }
    return bc;
  });
  let rings = chosen
    .map((c) => refineOutline(outlineFromCircle(c.cx * k, c.cy * k, c.R, c.rot, sides, c.squash), fine, { steps: [0.02, 0.01, 0.005], bend: 0.07 }))
    .sort((a, b) => a.outline.R - b.outline.R);
  // the same ring found from two sizes counts once
  rings = rings.filter((r, i) => !rings.some((o, j) => j < i && Math.abs(o.outline.R - r.outline.R) < 0.04 * r.outline.R
    && Math.hypot(o.outline.cx - r.outline.cx, o.outline.cy - r.outline.cy) < 0.05 * r.outline.R));
  const best = Math.max(...rings.map((r) => r.score));
  // how well each ring fits round the loaded shelf: it should hold the load, and be a bit
  // bigger than it (the shelf and the gap round it), not a course or two further out
  const fit = (r) => {
    const o = r.outline;
    const inside = load.pts.filter((p) => insideOutline(o, { x: p.x * k, y: p.y * k }, 1.04)).length / load.pts.length;
    const ratio = ringArea(o) / (load.area * k * k);
    const size = ratio < 0.85 ? ratio / 0.85 : ratio > 1.45 ? (1.45 / ratio) ** 4 : 1;
    return Math.sqrt(inside) * size;
  };
  const Rmax = Math.max(...rings.map((r) => r.outline.R));
  let index;
  if (load) {
    rings.forEach((r) => { r.rank = (r.score / best) * fit(r); });
    index = rings.reduce((bi, r, i) => (r.rank > rings[bi].rank ? i : bi), 0);
  } else {
    // no view of the load: small rings round pots score well too, so favour the big ones; the
    // winner is a wall course, then step in to the innermost course round the same middle that is
    // still clear (the wall just above the shelf)
    rings.forEach((r) => { r.rank = (r.score / best) * (r.outline.R / Rmax); });
    index = rings.reduce((bi, r, i) => (r.rank > rings[bi].rank ? i : bi), 0);
    const st = rings[index];
    const inner = rings.findIndex((r) => r.score >= 0.7 * st.score && r.outline.R < 0.95 * st.outline.R && r.outline.R >= 0.8 * st.outline.R
      && Math.hypot(r.outline.cx - st.outline.cx, r.outline.cy - st.outline.cy) < 0.2 * st.outline.R);
    if (inner >= 0) index = inner;
  }
  const strength = rings[index].score / (best || 1);
  if (sharp) {
    const k2 = sharp.w / fine.w;
    rings = rings.map((r) => ({ ...r, outline: makeOutline(r.outline.q.map((p) => ({ x: p.x * k2, y: p.y * k2 })), sides) }));
    rings[index] = { ...rings[index], outline: snapOutline(rings[index].outline, sharp) };
  }
  return { outline: rings[index].outline, rings: rings.map((r) => r.outline), index, strength };
}

// Pull an outline that is nearly right exactly onto the edge (small moves only).
export function snapOutline(o, grad, reach = 1) {
  return refineOutline(o, grad, { steps: [0.02 * reach, 0.01, 0.005, 0.0025], per: 14, bend: 0.06 * reach }).outline;
}

export function ringArea(o) {
  const p = ringPoints(o, 48);
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y; }
  return Math.abs(a) / 2;
}
