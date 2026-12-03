import { rdp } from "@/lib/geometry/polygon";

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
export function segmentFrame(data, w, h, sensitivity = 50) {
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
