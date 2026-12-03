import { exactClear, postShape, placedShape } from "@/lib/packing/exactClearance";
import { shapeKey } from "@/lib/packing/shapeKey";

// Independent check of one planned shelf against the loading rules: every pot at least 1" from
// the wall and at least `gap` from every post and every other pot on its level.
// Returns a list of problems (empty when the shelf is fine).
export function validateLayer(layer, kiln, gap) {
  const problems = [];
  const levels = layer.kind === "split"
    ? [["tall", layer.tall, layer.posts.filter((p) => p.y <= layer.mid)], ["lower tier", layer.tier1, [...layer.posts.filter((p) => p.y > layer.mid), ...layer.halfPosts]], ["½ shelf", layer.tier2, layer.posts.filter((p) => p.y > layer.mid)]]
    : [["shelf", layer, layer.posts]];
  for (const [name, level, posts] of levels) {
    const grid = { kiln, gap, posts: posts.map(postShape), placed: [] };
    level.pots.forEach((pot, i) => {
      const q = level.placements[i];
      const S = placedShape(pot, shapeKey(pot.footprint), q.rot, q.x, q.y);
      if (!exactClear(grid, S)) problems.push(`${name}: pot ${pot.label ?? pot.id} is too close to the wall, a post or another pot`);
      grid.placed.push(S);
    });
  }
  return problems;
}
