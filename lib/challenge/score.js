/* Scores a person's kiln load by the same rules as the planner: every pot on the shelf and 1"
   from the wall, `gap` from posts and other pots; posts under every shelf that has one above it;
   each shelf's posts as tall as its tallest pot plus headroom (the bottom one at least 4"); only
   the shelves that fit under the kiln's roof are fired. */

import { IN, SHELF_T } from "@/lib/constants";
import { apart, exactClear, placedShape, postShape } from "@/lib/packing/exactClearance";
import { shelfBand } from "@/lib/packing/planLoad";
import { postObstacles } from "@/lib/packing/shelfFurniture";
import { shapeKey } from "@/lib/packing/shapeKey";

// ids of the pots on one shelf that break a rule, each with the reason
export function checkShelf(items, potsById, kiln, gap, withPosts) {
  const posts = withPosts ? postObstacles(kiln, gap).map(postShape) : [];
  const shapes = items.map((it) => placedShape(potsById[it.id], shapeKey(potsById[it.id].footprint), it.rot, it.x, it.y));
  const bad = new Map();
  shapes.forEach((S, i) => {
    if (!exactClear({ kiln, gap, posts: [], placed: [] }, S)) bad.set(items[i].id, "off the shelf or within 1″ of the wall");
    else if (posts.some((p) => !apart(S, p, gap))) bad.set(items[i].id, "too close to a post");
  });
  for (let i = 0; i < shapes.length; i++)
    for (let j = i + 1; j < shapes.length; j++)
      if (!apart(shapes[i], shapes[j], gap)) {
        if (!bad.has(items[i].id)) bad.set(items[i].id, "too close to another pot");
        if (!bad.has(items[j].id)) bad.set(items[j].id, "too close to another pot");
      }
  return bad;
}

// The whole load: per shelf what is wrong, how tall its posts are and whether it fits in the
// kiln, plus the totals that are compared with the algorithm.
export function scoreLayout(shelves, potsById, kiln, { gap, headroom }) {
  const lastUsed = shelves.reduce((m, s, i) => (s.items.length ? i : m), -1);
  let usedH = IN, k = 0, fired = 0, used = 0;
  const perShelf = shelves.map((s, i) => {
    const withPosts = i < lastUsed; // a shelf stands on this one
    const bad = checkShelf(s.items, potsById, kiln, gap, withPosts);
    if (!s.items.length) return { bad, withPosts, band: 0, fits: true, empty: true };
    const tallest = Math.max(...s.items.map((it) => potsById[it.id].h));
    const band = shelfBand(tallest, headroom, k === 0);
    k++;
    const fits = usedH + SHELF_T + band <= kiln.height + 0.01;
    if (fits) { usedH += SHELF_T + band; used++; fired += s.items.filter((it) => !bad.has(it.id)).length; }
    return { bad, withPosts, band, fits, empty: false };
  });
  return { perShelf, fired, shelvesUsed: used, usedHeight: usedH, problems: perShelf.reduce((n, p) => n + p.bad.size, 0) };
}
