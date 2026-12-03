import { fpArea } from "@/lib/geometry/footprint";
import { layerAllPots } from "@/lib/packing/planLoad";

/* ---------------- Studio insights ----------------
   Every logged firing is kept as a small record (date, firing type, kiln, shelves,
   pots, how much of each shelf the pots covered, how much of the kiln's height was
   used, whose pots they were). This page turns those records into the numbers a
   studio runs on: how often the kilns fire, how full they go in, which shelves are
   under-used, and how many firings fuller loads would have saved. */

export const FIRING_TYPES = ["Bisque", "Glaze", "Other"];
// chart colours, checked for colour-blind separation and contrast on white:
// clay for bisque, cobalt for glaze, a neutral for anything else
export const TYPE_COLOR = { Bisque: "#B54A24", Glaze: "#2563A8", Other: "#8A7B6C" };
// sort comparator: most recent firing first
export const newestFirst = (a, b) => (a.date < b.date ? 1 : -1);
export const FIRINGS_KEY = "kiln-loader:firings:v1";

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const monthKey = (s) => s.slice(0, 7);
export const monthLabel = (k, long) => parseDay(k + "-01").toLocaleDateString(undefined, { month: long ? "long" : "short", year: long ? "numeric" : undefined });
export const pct = (x) => `${Math.round(x * 100)}%`;
export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const quantile = (xs, q) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };

// The record kept for one firing, built from the load plan at the moment it is logged.
export function firingRecord(result, kiln, date, type) {
  const shelfArea = kiln.shape === "round" ? Math.PI * (kiln.dia / 2) ** 2 : kiln.w * kiln.d;
  const shelves = result.layers.map((l) => {
    const ps = layerAllPots(l);
    return { pots: ps.length, usage: ps.reduce((t, p) => t + fpArea(p.footprint), 0) / shelfArea };
  });
  const all = result.layers.flatMap((l) => layerAllPots(l));
  const owners = {};
  for (const p of all) { const n = (p.owner && p.owner.name || "").trim() || "No name"; owners[n] = (owners[n] || 0) + 1; }
  return {
    id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    date, type, kilnId: kiln.id, kiln: kiln.name,
    shelves: shelves.length, pots: all.length, shelfUsage: shelves.map((s) => s.usage),
    usage: mean(shelves.map((s) => s.usage)),
    heightUsage: Math.min(1, (result.usedHeight || 0) / kiln.height),
    leftOut: result.overflow.reduce((n, l) => n + layerAllPots(l).length, 0) + result.unplaceable.length,
    owners,
  };
}

// Believable sample history, so the page can be explored before any real firings exist.
export function sampleFirings() {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const kilns = [{ id: "s-km1027", name: "Skutt KM-1027" }, { id: "s-km818", name: "Skutt KM-818" }];
  const makers = ["Ana", "Ben", "Chloé", "Dev", "Emi", "Farah", "Gus", "Hana"];
  const out = [], now = new Date();
  for (let w = 38; w >= 0; w--) {
    const fires = rnd() < 0.82 ? (rnd() < 0.35 ? 2 : 1) : 0;
    for (let f = 0; f < fires; f++) {
      const d = new Date(now); d.setDate(d.getDate() - w * 7 - Math.floor(rnd() * 6));
      const k = rnd() < 0.68 ? kilns[0] : kilns[1];
      const type = rnd() < 0.55 ? "Bisque" : rnd() < 0.93 ? "Glaze" : "Other";
      const n = k.id === "s-km818" ? 2 + Math.floor(rnd() * 2) : 3 + Math.floor(rnd() * 2);
      // loads get fuller over the months (as if the planner were in use from the middle)
      const base = (type === "Bisque" ? 0.5 : 0.4) + (w < 18 ? 0.1 : 0) ;
      const shelfUsage = Array.from({ length: n }, (_, i) => Math.max(0.12, Math.min(0.72, base - (i === n - 1 ? 0.17 : 0) + (rnd() - 0.5) * 0.2)));
      const pots = shelfUsage.reduce((t, u) => t + Math.round(u * (k.id === "s-km818" ? 30 : 52)), 0);
      const owners = {};
      for (let i = 0; i < pots; i++) { const m = makers[Math.floor(rnd() ** 1.6 * makers.length)]; owners[m] = (owners[m] || 0) + 1; }
      out.push({
        id: `sample-${w}-${f}`, sample: true, date: localDay(d), type, kilnId: k.id, kiln: k.name,
        shelves: n, pots, shelfUsage, usage: mean(shelfUsage), heightUsage: 0.72 + rnd() * 0.24,
        leftOut: rnd() < 0.15 ? 1 + Math.floor(rnd() * 4) : 0, owners,
      });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}
