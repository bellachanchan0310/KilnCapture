/* Checking a shelf that is already loaded, from a photo taken straight down into the kiln.
   The photo's kiln outline gives the scale and the turn: its corner-to-corner size is the
   kiln's own, so every detected pot can be put on the kiln's plan in cm. Then:
     - the layout as it is: how much of the shelf it covers and which pots break a rule
     - the same pots rearranged by the planner, plus as many more pots of a typical size as
       still fit, which is the room the current layout leaves unused.
   Photo sizes are approximate: pot rims stand above the shelf, closer to the camera, so they
   look a little larger than they are. */

import { recognizeShape } from "@/lib/geometry/shapeRecognition";
import { fpArea } from "@/lib/geometry/footprint";
import { convexHull, polyAreaAbs, rdp } from "@/lib/geometry/polygon";
import { depth, kilnGeom } from "@/lib/kilnGeometry";
import { POT_COLORS } from "@/lib/kilns";
import { apart, placedShape } from "@/lib/packing/exactClearance";
import { shapeKey } from "@/lib/packing/shapeKey";
import { greedyFill } from "@/lib/packing/greedyFill";
import { compactAndRefill, squeezeIn } from "@/lib/packing/improveShelf";
import { postObstacles } from "@/lib/packing/shelfFurniture";
import { toUnit } from "@/lib/vision/kilnOutline";

export const photoSupported = (kiln) => !!kiln && kiln.shape !== "rect";

// photo pixels -> kiln plan cm. The outline maps the kiln's ideal outline (corners at radius 1)
// into the photo with perspective; undoing it puts each point back on the plan, where the
// corners are at half the kiln's corner-to-corner size.
export function photoToPlan(kiln, outline) {
  const g = kilnGeom(kiln), k = kiln.dia / 2;
  return (p) => { const u = toUnit(outline, p); return { x: g.cx + u.x * k, y: g.cy + u.y * k }; };
}

function centroid(pts) {
  let a = 0, x = 0, y = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length], f = p.x * q.y - q.x * p.y;
    a += f; x += (p.x + q.x) * f; y += (p.y + q.y) * f;
  }
  return Math.abs(a) < 1e-9 ? pts[0] : { x: x / (3 * a), y: y / (3 * a) };
}

/* Detected regions (photo px) -> pots in plan cm.
   Seen from above a pot's footprint is its widest outline, so each pot is the convex hull of
   what was found (a notch where a neighbour hid the rim goes away). `sizeScale` corrects the
   sizes (not the positions) when the person knows the real size of one pot.
   Each pot keeps `asIs` (its outline where it stands, rot 0) and `footprint` (the shape the
   planner packs: a circle or rectangle when it is one, else the outline). */
export function potsFromPhoto(regions, kiln, outline, sizeScale = 1) {
  const toPlan = photoToPlan(kiln, outline);
  return regions.map((r, i) => {
    const hull = convexHull(r.pts.map(toPlan));
    const at = centroid(hull);
    const local = rdp([...hull, hull[0]].map((p) => ({ x: (p.x - at.x) * sizeScale, y: (p.y - at.y) * sizeScale })), 0.1).slice(0, -1);
    const rec = recognizeShape(local.map((p) => ({ x: p.x * 10, y: p.y * 10 }))); // in mm, the scale it is tuned for
    const kind = rec.recommended === "rect" || (rec.recommended === "circle" && rec.fit.circleErr < 0.035) ? rec.recommended : null;
    const footprint = kind ? rec.options.find((o) => o.kind === kind).toFp(0.1) : { type: "poly", pts: local, basePts: local, scale: 100 };
    let across = 0;
    for (const a of local) for (const b of local) across = Math.max(across, Math.hypot(a.x - b.x, a.y - b.y));
    return {
      id: `photo-${i}`, label: `#${i + 1}`, color: POT_COLORS[i % POT_COLORS.length], h: 10,
      footprint, asIs: { type: "poly", pts: local }, at, area: polyAreaAbs(local), across,
    };
  });
}

/* The layout as photographed. Photo sizes are a little rough, so only clear problems are
   flagged: a pot well inside the 1" wall margin (by more than `slack` cm), or two pots touching. */
export function currentLayout(pots, kiln, gap, slack = 1) {
  const U = kilnGeom(kiln).usable;
  const shapes = pots.map((p) => placedShape({ footprint: p.asIs }, shapeKey(p.asIs), 0, p.at.x, p.at.y));
  const bad = new Map();
  pots.forEach((p, i) => {
    const S = shapes[i];
    const worst = Math.min(...S.loc.map((q) => depth(U, q.x + S.x, q.y + S.y)));
    if (worst < -slack) bad.set(p.id, "is close to the wall");
  });
  for (let i = 0; i < pots.length; i++)
    for (let j = i + 1; j < pots.length; j++)
      if (!apart(shapes[i], shapes[j], 0)) {
        if (!bad.has(pots[i].id)) bad.set(pots[i].id, `touches ${pots[j].label}`);
        if (!bad.has(pots[j].id)) bad.set(pots[j].id, `touches ${pots[i].label}`);
      }
  const used = pots.reduce((t, p) => t + p.area, 0);
  return {
    layer: { kind: "normal", pots: pots.map((p) => ({ ...p, footprint: p.asIs })), placements: pots.map((p) => ({ x: p.at.x, y: p.at.y, rot: 0 })), posts: [], halfPosts: [] },
    bad, coverage: used / kilnGeom(kiln).usableArea,
  };
}

const run = (gen) => { let r = gen.next(); while (!r.done) r = gen.next(); return r.value; };

/* The same pots rearranged, plus copies of a typical pot for as long as they fit.
   Returns { layer, placedOwn, extra, like, coverage }. */
export function rearranged(pots, kiln, gap) {
  const posts = postObstacles(kiln, gap);
  const own = [...pots].sort((a, b) => fpArea(b.footprint) - fpArea(a.footprint));
  const like = [...own].sort((a, b) => fpArea(a.footprint) - fpArea(b.footprint))[Math.floor((own.length - 1) / 2)];
  const free = kilnGeom(kiln).usableArea - own.reduce((t, p) => t + fpArea(p.footprint), 0);
  const n = Math.max(0, Math.min(60, Math.ceil(free / fpArea(like.footprint)) + 2));
  const extras = Array.from({ length: n }, (_, i) => ({ ...like, id: `extra-${i}`, label: "+", ghost: true }));
  let fill = greedyFill([...own, ...extras], kiln, gap, posts, null);
  const ownIn = (f) => own.every((p) => f.pots.some((q) => q.id === p.id));
  if (!ownIn(fill)) fill = greedyFill(own, kiln, gap, posts, null); // keep every pot of the photo first
  const left = extras.filter((e) => !fill.pots.some((q) => q.id === e.id));
  if (left.length && ownIn(fill)) {
    const opts = { effort: 8 };
    const packed = run(compactAndRefill(fill, left, kiln, gap, posts, opts));
    const rest = left.filter((e) => !packed.pots.some((q) => q.id === e.id));
    const squeezed = run(squeezeIn(packed, rest, kiln, gap, posts, opts));
    if (ownIn(squeezed) && squeezed.pots.length > fill.pots.length) fill = squeezed;
  }
  const placedOwn = fill.pots.filter((p) => !p.ghost).length;
  const extra = fill.pots.length - placedOwn;
  const used = fill.pots.reduce((t, p) => t + fpArea(p.footprint), 0);
  return {
    layer: { kind: "normal", pots: fill.pots, placements: fill.placements, posts: postObstacles(kiln, 0), halfPosts: [] },
    placedOwn, extra, like, coverage: used / kilnGeom(kiln).usableArea,
  };
}
