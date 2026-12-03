// Benchmark: how many irregular pots the planner fits on the first shelf.
// Usage: npx vite-node -c vitest.config.mjs bench/run.mjs [effort] [--draw dir]
import fs from "node:fs";
import { SCENARIOS } from "./scenarios.js";
import { planSteps, layerAllPots } from "@/lib/packing/planLoad";
import { fpArea } from "@/lib/geometry/footprint";
import { WALL_CLEAR } from "@/lib/constants";
import { drawShelf } from "./draw.js";
import { validateLayer } from "@/lib/packing/validate";

const effort = Number(process.argv[2] ?? 60);
const drawDir = process.argv.includes("--draw") ? process.argv[process.argv.indexOf("--draw") + 1] : null;
const only = process.env.ONLY;
const settings = { gap: 0.6, headroom: 1, halfShelves: false };
const rows = [];
for (const sc of SCENARIOS) {
  if (only && !sc.name.includes(only)) continue;
  const pots = sc.make(), kiln = sc.kiln;
  const t0 = performance.now();
  const progress = { shelf: 1, gained: 0, stop: false };
  const it = planSteps(pots, kiln, settings, effort > 0 ? { effort, progress } : null);
  let r = it.next(); while (!r.done) r = it.next();
  const ms = performance.now() - t0;
  const L = r.value.layers[0] || r.value.overflow[0];
  const all = layerAllPots(L);
  const W = kiln.shape === "round" ? kiln.dia : kiln.w, D = kiln.shape === "round" ? kiln.dia : kiln.d;
  const usable = kiln.shape === "round" ? Math.PI * (W / 2 - WALL_CLEAR) ** 2 : (W - 2 * WALL_CLEAR) * (D - 2 * WALL_CLEAR);
  const fill = all.reduce((a, p) => a + fpArea(p.footprint), 0) / usable;
  const bad = [...r.value.layers, ...r.value.overflow].flatMap((l) => validateLayer(l, kiln, settings.gap));
  if (bad.length) console.error(sc.name, bad);
  rows.push({ scenario: sc.name, rulesBroken: bad.length, shelf1: all.length, shelves: r.value.layers.length + r.value.overflow.length, method: L.method, squeezed: L.squeezed || 0, fill: (fill * 100).toFixed(1) + "%", ms: Math.round(ms) });
  if (drawDir) { fs.mkdirSync(drawDir, { recursive: true }); fs.writeFileSync(`${drawDir}/${sc.name.replace(/[^a-z0-9]+/gi, "_")}.svg`, drawShelf(L, kiln, `${sc.name}: ${all.length} pots`)); }
}
console.table(rows);
console.log("TOTAL shelf-1 pots:", rows.reduce((a, r) => a + r.shelf1, 0), " total ms:", rows.reduce((a, r) => a + r.ms, 0));
