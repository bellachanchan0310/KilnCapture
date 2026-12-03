import { POST_R, POST_SIDE } from "@/lib/constants";
import { depth, kilnGeom, reach } from "@/lib/kilnGeometry";

/* ---------------- Shelf furniture ---------------- */

// Posts are 1" squares turned so a flat face is toward the nearest wall (never a corner):
// in a round kiln each post is turned to its own angle around the centre; in a rectangular
// kiln, and for half-shelf posts along the middle edge, they sit square to the walls.
// `angle` is in degrees; `r` (bounding circle + gap/2) is kept for callers that want a quick bound.
export function postObstacles(kiln, gap) {
  const r = POST_R + gap / 2;
  const g = kilnGeom(kiln);
  // many-sided kilns, and kilns whose shelf is known: posts go at the shelf's edge
  if (usesShelfEdge(kiln, g)) return [45, 135, 225, 315].map((deg) => ({ ...postAt(g, deg), r, post: true }));
  const margin = 0.4;
  if (kiln.shape === "round") {
    const R = kiln.dia / 2;
    const rad = R - POST_SIDE / 2 - margin; // flat face toward the wall, so it can sit this close
    return [45, 135, 225, 315].map((deg) => ({
      x: R + rad * Math.cos((deg * Math.PI) / 180),
      y: R + rad * Math.sin((deg * Math.PI) / 180),
      r, angle: deg, post: true,
    }));
  }
  const inset = POST_SIDE / 2 + margin;
  return [
    { x: inset, y: inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: inset, r, angle: 0, post: true },
    { x: inset, y: kiln.d - inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: kiln.d - inset, r, angle: 0, post: true },
  ];
}

export function halfPostObstacles(kiln, gap) {
  const r = POST_R + gap / 2;
  const m = 0.4;
  const g = kilnGeom(kiln);
  if (usesShelfEdge(kiln, g)) {
    // two along the middle edge of the half shelf, two at its curved/angled side
    const half = reach(g.shelf, 0, g.cx, g.cy) * 0.5, edgeY = g.cy + POST_SIDE / 2 + m + 0.3;
    return [
      { x: g.cx - half, y: edgeY, r, angle: 0, post: true },
      { x: g.cx + half, y: edgeY, r, angle: 0, post: true },
      { ...postAt(g, 60), r, post: true },
      { ...postAt(g, 120), r, post: true },
    ];
  }
  if (kiln.shape === "round") {
    const R = kiln.dia / 2;
    const rad = R - POST_SIDE / 2 - m;
    const edgeY = R + POST_SIDE / 2 + m + 0.3;
    return [
      { x: R - R * 0.5, y: edgeY, r, angle: 0, post: true },
      { x: R + R * 0.5, y: edgeY, r, angle: 0, post: true },
      { x: R + rad * Math.cos(Math.PI / 3), y: R + rad * Math.sin(Math.PI / 3), r, angle: 60, post: true },
      { x: R + rad * Math.cos((2 * Math.PI) / 3), y: R + rad * Math.sin((2 * Math.PI) / 3), r, angle: 120, post: true },
    ];
  }
  const inset = POST_SIDE / 2 + m;
  return [
    { x: inset, y: kiln.d / 2 + inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: kiln.d / 2 + inset, r, angle: 0, post: true },
    { x: inset, y: kiln.d - inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: kiln.d - inset, r, angle: 0, post: true },
  ];
}

// Round kilns without shelf data and box kilns keep their fixed post spots (by the wall).
const usesShelfEdge = (kiln, g) => !g.rect && (kiln.shape === "poly" || g.makerShelf);

// A post on the line from the middle at `deg` degrees, as far out as the shelf allows, turned
// so a flat face meets the shelf edge (for a many-sided shelf, square to the edge it is near).
function postAt(g, deg) {
  const region = g.shelf, h = POST_SIDE / 2, margin = 0.1;
  let face = deg;
  if (region.type === "poly") {
    // the edge the line from the middle meets first
    const ux = Math.cos((deg * Math.PI) / 180), uy = Math.sin((deg * Math.PI) / 180);
    let best = Infinity;
    for (const e of region.edges) {
      const dn = -(e.nx * ux + e.ny * uy);
      if (dn > 1e-9) { const t = (e.nx * g.cx + e.ny * g.cy - e.c) / dn; if (t < best) { best = t; face = (Math.atan2(-e.ny, -e.nx) * 180) / Math.PI; } }
    }
  }
  const a = (face * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const ux = Math.cos((deg * Math.PI) / 180), uy = Math.sin((deg * Math.PI) / 180);
  const fits = (d) => {
    const x = g.cx + d * ux, y = g.cy + d * uy;
    return [[h, h], [h, -h], [-h, h], [-h, -h]].every(([u, v]) => depth(region, x + u * c - v * s, y + u * s + v * c) >= margin);
  };
  let lo = 0, hi = reach(region, deg, g.cx, g.cy);
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  return { x: g.cx + lo * ux, y: g.cy + lo * uy, angle: ((face % 360) + 360) % 360 };
}
