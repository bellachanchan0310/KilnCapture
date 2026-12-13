import { convexHull, polyAreaAbs, rdp } from "@/lib/geometry/polygon";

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
export function getSegmenter() {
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
export function maskToContour(mask, w, h, seed) {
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
export function edgeMap(data, w, h) {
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
export async function aiOutline(photoDataUrl, photoW, photoH, roi, { search = true, onProgress } = {}) {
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
