import { useEffect, useMemo, useRef, useState } from "react";
import { layerAllPots, planLoad, planSteps } from "@/lib/packing/planLoad";
import { shapeKey } from "@/lib/packing/shapeKey";

// how hard the optimiser works per shelf, counted in steps (never in time, so every device agrees)
const PLAN_EFFORT = 12;

const placedCount = (r) => r.layers.reduce((n, l) => n + layerAllPots(l).length, 0);
// more pots placed wins, then fewer shelves, then less height
const isBetter = (a, b) => placedCount(a) !== placedCount(b) ? placedCount(a) > placedCount(b)
  : a.layers.length !== b.layers.length ? a.layers.length < b.layers.length : a.usedHeight <= b.usedHeight;

/**
 * Works out the load plan for the current pots and kiln.
 *
 * The plan only depends on shapes, heights and kiln settings. Renaming a pot or editing its
 * owner keeps the plan (labels are refreshed), and planning runs only while `active` (the plan
 * tab is open), a moment after the last change, so typing and scanning never wait on it.
 *
 * Two passes: a quick greedy plan appears within a second, then the optimiser squeezes extra
 * pots onto each shelf in the background (small slices of work, so the page stays smooth)
 * and swaps in its plan if it is better. `stopOptimising` ("Use this plan") stops it early.
 */
export function useLoadPlan({ active, labeledPots, kiln, gap, headroom, halfShelves, shelves = null }) {
  const planKey = useMemo(() => (!kiln || labeledPots.length === 0 ? null : JSON.stringify([
    labeledPots.map((p) => [p.id, p.h, shapeKey(p.footprint)]),
    kiln.shape, kiln.dia, kiln.w, kiln.d, kiln.sides, kiln.shelf, kiln.height, gap, headroom, halfShelves, shelves,
  ])), [labeledPots, kiln, gap, headroom, halfShelves, shelves]);

  const [planned, setPlanned] = useState(null); // { key, result, final }
  const [squeezeInfo, setSqueezeInfo] = useState(null); // { shelf, gained, spacing } while optimising
  const planning = active && planKey !== null && planned?.key !== planKey; // nothing to show yet
  const optimising = active && planKey !== null && planned?.key === planKey && !planned.final;

  const planInputs = useRef(null);
  planInputs.current = { labeledPots, kiln, gap, headroom, halfShelves, shelves };
  const plannedRef = useRef(null);
  plannedRef.current = planned;
  const squeezeRef = useRef(null);

  useEffect(() => {
    if (!active || planKey === null) return;
    const have = plannedRef.current;
    if (have?.key === planKey && have.final) return;
    const { labeledPots: lp, kiln: k, gap: g, headroom: hr, halfShelves: hs, shelves: sv } = planInputs.current;
    const settings = { gap: g, headroom: hr, halfShelves: hs, shelves: sv };
    let cancelled = false, timer = null;
    const optimise = (quick) => {
      const progress = { shelf: 1, gained: 0, stop: false };
      squeezeRef.current = progress;
      setSqueezeInfo({ shelf: 1, gained: 0 });
      const steps = planSteps(lp, k, settings, { effort: PLAN_EFFORT, progress });
      const tick = () => {
        if (cancelled) return;
        const end = performance.now() + 30;
        let r;
        do r = steps.next(); while (!r.done && performance.now() < end);
        if (!r.done) { setSqueezeInfo({ shelf: progress.shelf, gained: progress.gained, spacing: !!progress.spacing }); timer = setTimeout(tick, 0); return; }
        r.value.headroom = hr;
        setSqueezeInfo(null);
        setPlanned({ key: planKey, result: isBetter(r.value, quick) ? r.value : quick, final: true });
      };
      timer = setTimeout(tick, 0);
    };
    if (have?.key === planKey) optimise(have.result); // came back to the tab mid-optimisation
    else timer = setTimeout(() => {
      if (cancelled) return;
      const quick = planLoad(lp, k, settings);
      quick.headroom = hr;
      setPlanned({ key: planKey, result: quick, final: false });
      optimise(quick);
    }, 60); // lets the "Arranging…" state paint first
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active, planKey]);

  const planResult = planKey !== null && planned ? planned.result : null;
  // the planned pots, with their current names and colours
  const result = useMemo(() => {
    if (!planResult) return null;
    const byId = new Map(labeledPots.map((p) => [p.id, p]));
    const fresh = (list) => list.map((p) => byId.get(p.id) || p);
    const relabel = (l) => (l.kind === "split"
      ? { ...l, tall: { ...l.tall, pots: fresh(l.tall.pots) }, tier1: { ...l.tier1, pots: fresh(l.tier1.pots) }, tier2: { ...l.tier2, pots: fresh(l.tier2.pots) } }
      : { ...l, pots: fresh(l.pots) });
    return { ...planResult, layers: planResult.layers.map(relabel), overflow: planResult.overflow.map(relabel), unplaceable: fresh(planResult.unplaceable) };
  }, [planResult, labeledPots]);

  const stopOptimising = () => { if (squeezeRef.current) squeezeRef.current.stop = true; };

  // planResult changes only when a new plan is made (not on a rename), so callers can reset per-plan state on it
  return { result, planResult, planning, optimising, squeezeInfo, stopOptimising };
}
