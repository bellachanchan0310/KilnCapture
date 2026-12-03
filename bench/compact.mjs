// First shelf: greedy, then compact-and-refill. Usage: npx vite-node -c vitest.config.mjs bench/compact.mjs
import fs from "node:fs";
import { SCENARIOS } from "./scenarios.js";
import { greedyFill } from "@/lib/packing/greedyFill";
import { postObstacles } from "@/lib/packing/shelfFurniture";
import { compactAndRefill, squeezeIn } from "@/lib/packing/improveShelf";
import { drawShelf } from "./draw.js";
const opts = JSON.parse(process.env.OPTS || "{}"), dir = process.env.DRAW;
let tg = 0, tc = 0, ms = 0;
for (const sc of SCENARIOS) {
  const pots = sc.make(), posts = postObstacles(sc.kiln, 0.6);
  const g = greedyFill(pots, sc.kiln, 0.6, posts, null);
  const t = performance.now();
  const it = compactAndRefill(g, g.rest, sc.kiln, 0.6, posts, opts);
  let r = it.next(); while (!r.done) r = it.next();
  if (process.env.SQUEEZE) {
    const it2 = squeezeIn(r.value, r.value.rest, sc.kiln, 0.6, posts, { effort: Number(process.env.SQUEEZE) });
    let r2 = it2.next(); while (!r2.done) r2 = it2.next();
    r = r2;
  }
  const dt = performance.now() - t; ms += dt;
  tg += g.pots.length; tc += r.value.pots.length;
  console.log(sc.name.padEnd(24), g.pots.length, "->", r.value.pots.length, Math.round(dt) + "ms");
  if (dir) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(`${dir}/${sc.name.replace(/[^a-z0-9]+/gi, "_")}.svg`, drawShelf({ ...r.value, hasPostsAbove: true }, sc.kiln, `${sc.name}: ${g.pots.length} → ${r.value.pots.length}`)); }
}
console.log("greedy", tg, "compacted", tc, "ms", Math.round(ms));
