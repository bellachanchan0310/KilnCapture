import { convexHull, polyAreaAbs } from "@/lib/geometry/polygon";
import { getSegmenter, maskToContour } from "@/lib/vision/aiOutline";
import { fitOutline, gradients, insideOutline, makeOutline, refineOutline, ringPoints, snapOutline } from "@/lib/vision/kilnOutline";

/* ---------------- Reading a photo of a loaded shelf ----------------
   1. Find the kiln wall: the kiln's own outline (its number of sides, or a circle), seen in
      perspective, running along the wall just above the shelf (see kilnOutline.js).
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

const gradAt = (canvas, side) => {
  const s = side / Math.max(canvas.width, canvas.height), w = Math.round(canvas.width * s), h = Math.round(canvas.height * s);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, w, h);
  return gradients(ctx.getImageData(0, 0, w, h).data, w, h);
};

// The loaded shelf as one region (shelf, pots and posts), from the segmenter tapped near the
// middle of the photo: a hint of where the wall is. Null when it doesn't come out cleanly.
async function loadRegion(canvas, coarseW) {
  try {
    const seg = await getSegmenter();
    const w = canvas.width, h = canvas.height, found = [];
    for (const [fx, fy] of [[0.5, 0.5], [0.44, 0.46], [0.56, 0.46], [0.44, 0.56], [0.56, 0.56]]) {
      let conf = null, mw = 0, mh = 0;
      seg.segment(canvas, { keypoint: { x: fx, y: fy } }, (r) => {
        const m = r.confidenceMasks && r.confidenceMasks[0];
        if (m) { conf = m.getAsFloat32Array().slice(); mw = m.width; mh = m.height; }
      });
      if (!conf) continue;
      const bin = new Uint8Array(mw * mh);
      for (let i = 0; i < bin.length; i++) bin[i] = conf[i] > 0.5 ? 1 : 0;
      const reg = maskToContour(bin, mw, mh, { x: fx, y: fy });
      if (!reg) continue;
      const frac = reg.area / (mw * mh), solidity = polyAreaAbs(reg.pts) / Math.max(1, polyAreaAbs(convexHull(reg.pts)));
      if (frac > 0.08 && frac < 0.8 && solidity > 0.85) found.push({ reg, mw, mh, frac });
      await new Promise((r) => setTimeout(r, 0));
    }
    if (found.length < 3) return null; // the taps disagree: no clear load region
    found.sort((a, b) => a.frac - b.frac);
    const { reg, mw, mh } = found[Math.floor(found.length / 2)];
    const k = coarseW / w, sx = (w / mw) * k, sy = (h / mh) * k;
    const step = Math.max(1, Math.floor(reg.pts.length / 64));
    return { pts: reg.pts.filter((_, i) => i % step === 0).map((p) => ({ x: p.x * sx, y: p.y * sy })), area: reg.area * sx * sy };
  } catch { return null; }
}

/* Find the kiln wall in the photo (work pixels). Returns { outline, rings, index, strength }:
   `rings` are all the rings found (brick courses, smallest first) so a person can step to the
   next one in or out. */
export async function fitKilnOutline(canvas, sides) {
  const coarse = gradAt(canvas, 160), fine = gradAt(canvas, 320);
  const sharp = gradients(canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  const load = await loadRegion(canvas, coarse.w);
  return fitOutline(coarse, fine, sides, sharp, load);
}

// After a person has moved the outline roughly into place: pull it exactly onto the edge.
export function snapToWall(canvas, outline) {
  const sharp = gradients(canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  const fine = gradAt(canvas, 320), k = fine.w / canvas.width;
  const small = makeOutline(outline.q.map((p) => ({ x: p.x * k, y: p.y * k })), outline.sides);
  const near = refineOutline(small, fine, { steps: [0.03, 0.015, 0.008], bend: 0.1 }).outline;
  return snapOutline(makeOutline(near.q.map((p) => ({ x: p.x / k, y: p.y / k })), outline.sides), sharp);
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
export async function detectPots(canvas, outline, { onProgress, minFrac = 0.02, maxFrac = 0.3 } = {}) {
  const seg = await getSegmenter();
  const w = canvas.width, h = canvas.height;
  const ring = ringPoints(outline);
  const ringArea = polyAreaAbs(ring);
  const step = outline.R * 0.15;
  const seeds = [];
  for (let y = outline.cy - outline.R; y <= outline.cy + outline.R; y += step)
    for (let x = outline.cx - outline.R; x <= outline.cx + outline.R; x += step) {
      if (insideOutline(outline, { x, y }, 0.9)) seeds.push({ x, y }); // stay off the wall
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
export async function potAt(canvas, pt, outline) {
  const seg = await getSegmenter();
  const reg = await potNear(seg, canvas, pt, outline, polyAreaAbs(ringPoints(outline)));
  return reg && reg.frac < 0.4 ? reg : null;
}

export { inPoly, ringPoints };
