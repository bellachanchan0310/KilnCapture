/* How full a planned load leaves the kiln, so the app can warn before a half-empty firing.
   An electric kiln uses about the same electricity whether it is full or nearly empty (most of
   the energy heats the bricks, shelves and air), so every pot that could have gone in and didn't
   is energy wasted.

   Fullness weighs each shelf's slice of the kiln's height by how well that shelf is covered;
   height above the top shelf counts as empty. A shelf counts as full at FULL_COVER: pots are
   round and need gaps and wall clearance, so even a tightly packed shelf covers only about
   60% of its area. */

import { IN, SHELF_T } from "@/lib/constants";
import { fpArea } from "@/lib/geometry/footprint";
import { kilnGeom } from "@/lib/kilnGeometry";
import { layerAllPots } from "@/lib/packing/planLoad";

export const FULL_COVER = 0.6;
export const WARN_BELOW = 0.5; // ask before logging a firing below this
export const NUDGE_BELOW = 0.75; // gentle "room for more" below this

export function kilnFullness(result, kiln) {
  if (!result || !result.layers.length) return null;
  const { shelfArea } = kilnGeom(kiln);
  const room = kiln.height - IN; // above the risers
  let filled = 0, pots = 0, area = 0;
  for (const l of result.layers) {
    const ps = layerAllPots(l);
    const a = ps.reduce((t, p) => t + fpArea(p.footprint), 0);
    const band = l.band ?? l.tallest;
    filled += Math.min(1, a / shelfArea / FULL_COVER) * (SHELF_T + band);
    pots += ps.length; area += a;
  }
  const fullness = Math.max(0, Math.min(1, filled / room));
  // a rough "how many more like these": pots scale with the empty share of the kiln
  const morePots = fullness > 0 ? Math.max(0, Math.round(pots * (1 / fullness - 1))) : 0;
  const level = fullness < WARN_BELOW ? "warn" : fullness < NUDGE_BELOW ? "nudge" : "good";
  return { fullness, morePots, level, avgArea: pots ? area / pots : 0 };
}
