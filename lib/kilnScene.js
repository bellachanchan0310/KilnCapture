/* Turns a load plan into a 3D model of the stacked kiln: where every shelf, post and pot sits.
   Pure data (no three.js), so it can be tested. Lengths in cm.
   Plan coordinates are kept: x across (0..W), y front to back (0..D); `z` here is height
   above the kiln floor. */

import { IN, POST_SIDE, SHELF_T } from "@/lib/constants";
import { kilnGeom } from "@/lib/kilnGeometry";
import { postObstacles } from "@/lib/packing/shelfFurniture";

// the kiln's floor plan (chamber wall and shelf outlines, see lib/kilnGeometry) and height
export function kilnSize(kiln) {
  const g = kilnGeom(kiln);
  return { W: g.W, D: g.D, chamber: g.chamber, shelf: g.shelf, height: kiln.height };
}

// Corner points of a footprint in plan coordinates, after the pot's rotation and position.
// Circles come back as { circle: r, x, y } since they are drawn as cylinders.
export function placedOutline(fp, plc) {
  if (fp.type === "circle") return { circle: fp.dia / 2, x: plc.x, y: plc.y };
  const local = fp.type === "rect"
    ? [{ x: -fp.w / 2, y: -fp.d / 2 }, { x: fp.w / 2, y: -fp.d / 2 }, { x: fp.w / 2, y: fp.d / 2 }, { x: -fp.w / 2, y: fp.d / 2 }]
    : fp.pts;
  const a = ((plc.rot || 0) * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  return { pts: local.map((p) => ({ x: plc.x + p.x * c - p.y * s, y: plc.y + p.x * s + p.y * c })) };
}

const potsOf = (group, z) => group.pots.map((pot, i) => ({ pot, plc: group.placements[i], z }));

// One level per shelf, bottom first:
//   { index, z (underside of the shelf), top (where pots stand), band, pots: [{ pot, plc, z }],
//     posts: [{ x, y, angle, z, h }], half: { z, mid, posts } | null }
// plus the 1" risers the bottom shelf stands on.
export function buildKilnScene(result, kiln, headroom = 1) {
  const size = kilnSize(kiln);
  const risers = postObstacles(kiln, 0).map((p) => ({ x: p.x, y: p.y, angle: p.angle ?? 0, z: 0, h: IN }));
  const levels = [];
  let z = IN;
  result.layers.forEach((layer, index) => {
    const last = index === result.layers.length - 1;
    const top = z + SHELF_T;
    const band = layer.band ?? layer.tallest + headroom;
    const level = { index, z, top, band, kind: layer.kind, pots: [], posts: [], half: null };
    // posts hold up the next shelf; nothing stands on the top one
    if (!last) level.posts = layer.posts.map((p) => ({ x: p.x, y: p.y, angle: p.angle ?? 0, z: top, h: band }));
    if (layer.kind === "split") {
      const t1 = Math.max(0, ...layer.tier1.pots.map((p) => p.h));
      const halfZ = top + t1 + headroom;
      level.half = {
        z: halfZ, mid: layer.mid,
        posts: layer.halfPosts.map((p) => ({ x: p.x, y: p.y, angle: p.angle ?? 0, z: top, h: halfZ - top })),
      };
      level.pots = [...potsOf(layer.tall, top), ...potsOf(layer.tier1, top), ...potsOf(layer.tier2, halfZ + SHELF_T)];
    } else {
      level.pots = potsOf(layer, top);
    }
    levels.push(level);
    z = top + band;
  });
  return { ...size, risers, levels, postSide: POST_SIDE, shelfT: SHELF_T, stackTop: z };
}
