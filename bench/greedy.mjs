// First-shelf greedy fill only, across settings. Usage: npx vite-node -c vitest.config.mjs bench/greedy.mjs
import { SCENARIOS } from "./scenarios.js";
import { greedyFill, GREEDY } from "@/lib/packing/greedyFill";
import { postObstacles } from "@/lib/packing/shelfFurniture";
const variants = JSON.parse(process.env.VARIANTS || "[{}]");
const pools = SCENARIOS.map((sc) => ({ sc, pots: sc.make() }));
const base = { ...GREEDY };
for (const v of variants) {
  Object.assign(GREEDY, base, v);
  const t = performance.now(); const counts = [];
  for (const { sc, pots } of pools) counts.push(greedyFill(pots, sc.kiln, 0.6, postObstacles(sc.kiln, 0.6), null).pots.length);
  console.log(JSON.stringify(v).padEnd(60), counts.join(" "), " total", counts.reduce((a, b) => a + b), " ms", Math.round(performance.now() - t));
}
