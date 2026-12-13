/* ---------------- Pots waiting for review ----------------
   Every way of adding pots (shelf photo, single scan, typed sizes) puts them here first. The
   review screen lists them, grouped when identical, and only then are they added to "To fire".
   A staged entry: { id, footprint, h, name, photo, heightPhoto, count, from }. */

let seq = 0;
const sid = () => `s${Date.now().toString(36)}${(++seq).toString(36)}`;

const round = (v) => Math.round(v * 100) / 100;
// what makes two pots "the same piece": shape, size, height and name; photos don't count
const fpKey = (fp) => JSON.stringify(fp, (k, v) => (typeof v === "number" ? round(v) : v));
export const sameKey = (e) => `${e.name || ""}|${round(+e.h)}|${fpKey(e.footprint)}`;

// add pots to the list; one that matches an entry already there just raises its count
export function stage(list, pots, from = "scan") {
  const out = list.map((e) => ({ ...e }));
  for (const p of pots) {
    const entry = { footprint: p.footprint, h: +p.h, name: p.name || null, photo: p.photo || null, heightPhoto: p.heightPhoto || null, count: Math.max(1, Math.round(p.count || 1)), from };
    const twin = !entry.photo && out.find((e) => !e.photo && sameKey(e) === sameKey(entry));
    if (twin) twin.count += entry.count;
    else out.push({ id: sid(), ...entry });
  }
  return out;
}

export const stagedCount = (list) => list.reduce((n, e) => n + e.count, 0);

export function updateStaged(list, id, patch) {
  return list.map((e) => (e.id === id ? { ...e, ...patch, count: Math.max(1, Math.round(patch.count ?? e.count)) } : e));
}
export const removeStaged = (list, id) => list.filter((e) => e.id !== id);
