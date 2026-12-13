/* Runs the load planner off the main thread for the challenge, so it can be timed fairly while
   the person plays: first the quick plan, then the full optimiser (as on the Plan tab). */

import { isBetterPlan, placedCount, planLoad, planSteps } from "@/lib/packing/planLoad";

const PLAN_EFFORT = 12; // same effort as the app's Plan tab

self.onmessage = (e) => {
  const { pots, kiln, settings } = e.data;
  const t0 = performance.now();
  const quick = planLoad(pots, kiln, settings);
  const quickMs = performance.now() - t0;
  self.postMessage({ type: "quick", ms: quickMs, placed: placedCount(quick), shelves: quick.layers.length });
  const progress = { shelf: 1, gained: 0, stop: false };
  const steps = planSteps(pots, kiln, settings, { effort: PLAN_EFFORT, progress });
  let r, n = 0;
  do {
    r = steps.next();
    if (++n % 200 === 0) self.postMessage({ type: "progress", shelf: progress.shelf, ms: performance.now() - t0 });
  } while (!r.done);
  const best = isBetterPlan(r.value, quick) ? r.value : quick;
  self.postMessage({ type: "done", ms: performance.now() - t0, quickMs, plan: best });
};
