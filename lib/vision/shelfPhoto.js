import { convexHull, polyAreaAbs } from "@/lib/geometry/polygon";
import { getSegmenter, maskToContour } from "@/lib/vision/aiOutline";

/* ---------------- Reading a photo of a loaded shelf ----------------
   1. Find the kiln wall: the regular polygon (or circle) with the kiln's own number of sides
      whose outline runs along the strongest edges in the photo. Brick courses make several
      nested rings; the innermost strong one is the wall right above the shelf.
   2. Find the pots: run the on-device segmenter from a grid of points inside the wall and keep
      the regions that are pot-sized, solid and not part of another pot.
   Everything here works in "work" pixels: the photo scaled so its longer side is WORK_SIDE. */

export const WORK_SIDE = 768;

export async function loadWorkCanvas(dataUrl) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const s = Math.min(1, WORK_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  canvas.getContext("2d", { willReadFrequently: true }).drawImage(img, 0, 0, w, h);
  return { canvas, w, h };
}

// corners of the outline { cx, cy, R, rot } (R centre to corner; sides 0 = circle)
export function ringPoints({ cx, cy, R, rot }, sides, n = 72) {
  const k = sides || n;
  const pts = [];
  for (let i = 0; i < k; i++) {
    const a = rot + Math.PI / 2 + (sides ? Math.PI / sides : 0) + (2 * Math.PI * i) / k;
    pts.push({ x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) });
  }
  return pts;
}

// points spread evenly along the outline's edges
function perimeter(o, sides, per = 14) {
  const c = ringPoints(o, sides, 64), out = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length], m = sides ? per : 2;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len;
    for (let k = 0; k < m; k++) out.push({ x: a.x + ((b.x - a.x) * (k + 0.5)) / m, y: a.y + ((b.y - a.y) * (k + 0.5)) / m, nx, ny });
  }
  return out;
}

/* Fit the kiln wall. Scores every candidate by the edge strength along its outline (a low
   percentile, so the whole ring has to be on an edge, not just a few bright spots). */
export function fitKilnOutline(canvas, sides) {
  const W0 = canvas.width, H0 = canvas.height;
  const s = 256 / Math.max(W0, H0), w = Math.round(W0 * s), h = Math.round(H0 * s);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  // brightness gradients; a wall edge runs straight across the outline, so only the part of
  // the gradient along the outline's normal counts (pot rims crossing it at an angle count less)
  const d = ctx.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = 0.3 * d[4 * i] + 0.59 * d[4 * i + 1] + 0.11 * d[4 * i + 2];
  const GX = new Float32Array(w * h), GY = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    GX[i] = L[i - w + 1] + 2 * L[i + 1] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - 1] - L[i + w - 1];
    GY[i] = L[i + w - 1] + 2 * L[i + w] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - w] - L[i - w + 1];
  }
  const at = (p) => {
    let m = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = Math.round(p.x) + dx, y = Math.round(p.y) + dy;
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      const v = Math.abs(GX[y * w + x] * p.nx + GY[y * w + x] * p.ny);
      if (v > m) m = v;
    }
    return m;
  };
  const score = (o) => {
    const v = perimeter(o, sides).map(at).sort((a, b) => a - b);
    return v[Math.floor(v.length * 0.25)] * 0.6 + v[Math.floor(v.length * 0.5)] * 0.4;
  };
  const minSide = Math.min(w, h), rotSpan = sides ? (2 * Math.PI) / sides : 0;
  const byR = []; // best candidate at each radius
  for (let R = 0.3 * minSide; R <= 0.75 * minSide; R += 0.012 * minSide) {
    let best = null;
    for (let dx = -0.12; dx <= 0.1201; dx += 0.03) for (let dy = -0.12; dy <= 0.1201; dy += 0.03)
      for (let rot = 0; rot < Math.max(rotSpan, 1e-9); rot += sides ? rotSpan / 15 : 1) {
        const o = { cx: w / 2 + dx * w, cy: h / 2 + dy * h, R, rot };
        const sc = score(o);
        if (!best || sc > best.sc) best = { ...o, sc };
      }
    byR.push(best);
  }
  // refine each radius' best a little, then take the innermost ring that is nearly as strong as the best one
  const refine = (o) => {
    let b = o;
    for (const step of [0.012, 0.006]) for (let i = 0; i < 2; i++)
      for (const [dx, dy, dR, dr] of [[1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1]]) {
        const c2 = { cx: b.cx + dx * step * w, cy: b.cy + dy * step * h, R: b.R + dR * step * minSide, rot: b.rot + (sides ? dr * rotSpan / 40 : 0) };
        const sc = score(c2);
        if (sc > b.sc) b = { ...c2, sc };
      }
    return b;
  };
  const top = Math.max(...byR.map((b) => b.sc));
  const strong = byR.filter((b) => b.sc >= 0.8 * top);
  const pick = refine(strong[0]);
  // the outline repeats every 1/sides of a turn: keep the smallest turn from the plan's own
  let rot = sides ? ((pick.rot % rotSpan) + rotSpan) % rotSpan : 0;
  if (rot > rotSpan / 2) rot -= rotSpan;
  return { cx: pick.cx / s, cy: pick.cy / s, R: pick.R / s, rot, strength: pick.sc / (top || 1) };
}

const inPoly = (pts, x, y) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

// Segment around one point. The whole loaded shelf is itself an "object", so the model is
// shown only a crop around the point (sized to the kiln), where a pot is the obvious thing.
// Returns the region in work pixels, or null; `clipped` when it ran into the crop's edge.
const CROP_PX = 320;
function segmentCrop(seg, canvas, pt, side) {
  const c = document.createElement("canvas");
  c.width = CROP_PX; c.height = CROP_PX;
  const x0 = pt.x - side / 2, y0 = pt.y - side / 2;
  const g = c.getContext("2d");
  g.fillStyle = "#808080"; g.fillRect(0, 0, CROP_PX, CROP_PX);
  g.drawImage(canvas, x0, y0, side, side, 0, 0, CROP_PX, CROP_PX);
  let conf = null, mw = 0, mh = 0;
  seg.segment(c, { keypoint: { x: 0.5, y: 0.5 } }, (r) => {
    const m = r.confidenceMasks && r.confidenceMasks[0];
    if (m) { conf = m.getAsFloat32Array().slice(); mw = m.width; mh = m.height; }
  });
  if (!conf) return null;
  const bin = new Uint8Array(mw * mh);
  for (let i = 0; i < bin.length; i++) bin[i] = conf[i] > 0.5 ? 1 : 0;
  const reg = maskToContour(bin, mw, mh, { x: 0.5, y: 0.5 });
  if (!reg || !reg.fill[Math.floor(mh / 2) * mw + Math.floor(mw / 2)]) return null;
  let edge = 0;
  for (const q of reg.raw) if (q.x < 2 || q.y < 2 || q.x > mw - 2 || q.y > mh - 2) edge++;
  const sx = side / mw, sy = side / mh;
  const pts = reg.pts.map((q) => ({ x: x0 + q.x * sx, y: y0 + q.y * sy }));
  return { pts, area: reg.area * sx * sy, clipped: edge / reg.raw.length > 0.02 };
}

// a polygon (work px) as a mask the size of the work canvas
function rasterize(pts, w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath();
  g.fillStyle = "#fff"; g.fill();
  const d = g.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h);
  let area = 0;
  for (let i = 0; i < m.length; i++) if (d[4 * i] > 127) { m[i] = 1; area++; }
  return { m, area };
}

function describe(reg, ringArea) {
  const hullA = Math.max(1, polyAreaAbs(convexHull(reg.pts)));
  let cx = 0, cy = 0;
  for (const q of reg.pts) { cx += q.x; cy += q.y; }
  return { ...reg, frac: reg.area / ringArea, solidity: polyAreaAbs(reg.pts) / hullA, cx: cx / reg.pts.length, cy: cy / reg.pts.length };
}

// one pot at `pt`: try a crop the size of a big bowl, then a bigger one if the pot ran off it
async function potNear(seg, canvas, pt, outline, ringArea) {
  for (const f of [0.75, 1.15]) {
    const r = segmentCrop(seg, canvas, pt, outline.R * f);
    if (!r) return null;
    if (!r.clipped) return describe(r, ringArea);
  }
  return null;
}

/* Find the pots inside `outline`. Calls onProgress(done, total). Returns regions:
   { pts (work px), area (px²), cx, cy, frac (share of the kiln floor), solidity } */
export async function detectPots(canvas, outline, sides, { onProgress, minFrac = 0.02, maxFrac = 0.3 } = {}) {
  const seg = await getSegmenter();
  const w = canvas.width, h = canvas.height;
  const ring = ringPoints(outline, sides);
  const ringArea = polyAreaAbs(ring);
  const step = outline.R * 0.15;
  const seeds = [];
  for (let y = outline.cy - outline.R; y <= outline.cy + outline.R; y += step)
    for (let x = outline.cx - outline.R; x <= outline.cx + outline.R; x += step) {
      const dx = x - outline.cx, dy = y - outline.cy; // stay off the wall
      if (inPoly(ring, outline.cx + dx / 0.9, outline.cy + dy / 0.9)) seeds.push({ x, y });
    }
  const px = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const found = [];
  const covered = new Uint8Array(w * h);
  let done = 0;
  for (const p of seeds) {
    done++;
    onProgress?.(done, seeds.length);
    if (covered[Math.round(p.y) * w + Math.round(p.x)]) continue; // already inside a pot
    await new Promise((r) => setTimeout(r, 0)); // let the progress bar draw
    const reg = await potNear(seg, canvas, p, outline, ringArea);
    if (!reg || reg.frac < minFrac || reg.frac > maxFrac || reg.solidity < 0.9 || !inPoly(ring, reg.cx, reg.cy)) continue;
    const { m, area } = rasterize(reg.pts, w, h);
    // kiln posts with sanded caps: a lot of the region is sandy yellow, which bisque and glaze rarely are
    let sandy = 0;
    for (let k = 0; k < m.length; k++) if (m[k]) { const r = px[4 * k], g = px[4 * k + 1], b = px[4 * k + 2]; if (r - b > 18 && g - b > 15 && Math.abs(r - g) < 20) sandy++; }
    if (sandy / area > 0.25) continue;
    // overlapping what was already found: the bigger one is the whole pot (rim beats inner well)
    let keep = true;
    for (let j = found.length - 1; j >= 0; j--) {
      const f = found[j];
      let both = 0;
      for (let k = 0; k < m.length; k++) if (m[k] && f.mask[k]) both++;
      if (both / Math.min(f.maskArea, area) < 0.3) continue;
      if (area > f.maskArea) found.splice(j, 1); else { keep = false; break; }
    }
    if (!keep) continue;
    found.push({ ...reg, mask: m, maskArea: area });
    for (let k = 0; k < m.length; k++) if (m[k]) covered[k] = 1;
  }
  return found.map(({ mask, maskArea, ...r }) => r); // eslint-disable-line no-unused-vars
}

// one more pot where the person tapped (work px); null if nothing pot-like is there
export async function potAt(canvas, pt, outline, sides) {
  const seg = await getSegmenter();
  const reg = await potNear(seg, canvas, pt, outline, polyAreaAbs(ringPoints(outline, sides)));
  return reg && reg.frac < 0.4 ? reg : null;
}

export { inPoly };
