import { useEffect, useMemo, useRef, useState } from "react";
import { plural, today } from "@/lib/format";
import { POT_COLORS } from "@/lib/kilns";

export const POTS_KEY = "kiln-loader:pots:v1";

let seq = 0;
const uid = (p) => `${p}${Date.now().toString(36)}${(++seq).toString(36)}`;

/* The pots, kept on this device.
   - pots: the set being recorded for the next firing ("To fire")
   - drafts: sets put aside for later, [{ id, name, date, pots }]
   - fired: what went into each logged firing, [{ id (the firing's id), date, type, kiln, pots }]
   Identical pots share a group: one row "Mug × 3", one colour (law of similarity), but each stays
   its own pot for the planner, labelled Mug, Mug(1), Mug(2). */
export function usePots(showToast) {
  const [store, setStore] = useState({ pots: [], drafts: [], fired: [] });
  const loaded = useRef(false);
  const { pots, drafts, fired } = store;
  const setPots = (fn) => setStore((s) => ({ ...s, pots: typeof fn === "function" ? fn(s.pots) : fn }));

  useEffect(() => {
    try {
      const raw = localStorage.getItem(POTS_KEY);
      if (raw) { const s = JSON.parse(raw); setStore({ pots: s.pots || [], drafts: s.drafts || [], fired: s.fired || [] }); }
    } catch { /* storage unavailable: start empty */ }
    loaded.current = true;
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    const save = (s) => localStorage.setItem(POTS_KEY, JSON.stringify(s));
    try { save(store); } catch {
      // photos are large: if the device is out of room, keep the shapes and sizes without them
      const bare = (ps) => ps.map((p) => ({ ...p, photo: null, heightPhoto: null }));
      try { save({ pots: store.pots, drafts: store.drafts.map((d) => ({ ...d, pots: bare(d.pots) })), fired: store.fired.map((f) => ({ ...f, pots: bare(f.pots) })) }); }
      catch { try { save({ pots: bare(store.pots), drafts: store.drafts.map((d) => ({ ...d, pots: bare(d.pots) })), fired: store.fired.map((f) => ({ ...f, pots: bare(f.pots) })) }); } catch { /* still full */ } }
    }
  }, [store]);

  const newPot = (fields, groupId, color) => ({
    id: uid("pot"), groupId, name: null,
    owner: { name: "", contact: "", date: today() }, firings: [],
    color, ...fields,
  });
  const addPot = ({ footprint, h, photo = null, heightPhoto = null, name = null }) => {
    setPots((ps) => {
      const groupsSoFar = new Set(ps.map((p) => p.groupId)).size;
      return [...ps, newPot({ footprint, h, photo, heightPhoto, name }, uid("g"), POT_COLORS[groupsSoFar % POT_COLORS.length])];
    });
  };

  // the reviewed list from the Add flow: each entry becomes one group of `count` identical pots
  const addBatch = (entries) => {
    setPots((ps) => {
      let groupsSoFar = new Set(ps.map((p) => p.groupId)).size;
      const added = entries.flatMap(({ footprint, h, name = null, photo = null, heightPhoto = null, count = 1 }) => {
        const g = uid("g"), color = POT_COLORS[groupsSoFar++ % POT_COLORS.length];
        return Array.from({ length: count }, () => newPot({ footprint: JSON.parse(JSON.stringify(footprint)), h, photo, heightPhoto, name }, g, color));
      });
      return [...ps, ...added];
    });
  };

  const groups = useMemo(() => groupPots(pots), [pots]);
  const labeledPots = useMemo(() => groups.flatMap((g) =>
    g.members.map((p, k) => ({ ...p, label: k === 0 ? g.base : `${g.base}(${k})` }))), [groups]);

  const addCopy = (g) => {
    const r = g.rep;
    setPots((ps) => {
      // insert after the group's last member so the list order stays stable
      const last = ps.map((p) => p.groupId).lastIndexOf(g.groupId);
      const copy = newPot({ name: r.name, footprint: JSON.parse(JSON.stringify(r.footprint)), h: r.h, photo: r.photo, heightPhoto: r.heightPhoto, owner: { ...r.owner } }, g.groupId, r.color);
      return [...ps.slice(0, last + 1), copy, ...ps.slice(last + 1)];
    });
  };
  const removeCopy = (g) => {
    const lastId = g.members[g.members.length - 1].id;
    setPots((ps) => ps.filter((p) => p.id !== lastId));
  };
  const updateGroup = (groupId, patch) => setPots((ps) => ps.map((p) => (p.groupId === groupId ? { ...p, ...patch } : p)));
  const removeGroup = (g) => {
    const snapshot = pots.map((p, i) => [i, p]).filter(([, p]) => p.groupId === g.groupId);
    setPots((ps) => ps.filter((p) => p.groupId !== g.groupId));
    showToast(`Removed ${g.base}${g.members.length > 1 ? ` × ${g.members.length}` : ""}`, "Undo", () => {
      setPots((ps) => { const next = [...ps]; for (const [i, p] of snapshot) next.splice(Math.min(i, next.length), 0, p); return next; });
    });
  };

  // A firing was logged: its pots get the date in their history and leave "To fire" for the
  // firing's record. Pots that didn't fit stay to be fired next time.
  const fire = (ids, firing) => setStore((s) => {
    const went = s.pots.filter((p) => ids.has(p.id)).map((p) => ({ ...p, firings: [...p.firings, firing.date] }));
    return { ...s, pots: s.pots.filter((p) => !ids.has(p.id)), fired: [{ ...firing, pots: went }, ...s.fired] };
  });
  const unfire = (firingId) => setStore((s) => {
    const f = s.fired.find((x) => x.id === firingId);
    if (!f) return s;
    return { ...s, fired: s.fired.filter((x) => x.id !== firingId), pots: [...f.pots.map((p) => ({ ...p, firings: p.firings.slice(0, -1) })), ...s.pots] };
  });

  // put the current set aside, to come back to later
  const saveDraft = (name) => setStore((s) => (s.pots.length
    ? { ...s, pots: [], drafts: [{ id: uid("d"), name: name || `Draft · ${plural(groupPots(s.pots).length, "design")}`, date: today(), pots: s.pots }, ...s.drafts] }
    : s));
  // bring a draft back into "To fire" (added to whatever is there)
  const openDraft = (id) => setStore((s) => {
    const d = s.drafts.find((x) => x.id === id);
    return d ? { ...s, drafts: s.drafts.filter((x) => x.id !== id), pots: [...s.pots, ...d.pots] } : s;
  });
  const deleteDraft = (id) => {
    const index = drafts.findIndex((x) => x.id === id), d = drafts[index];
    setStore((s) => ({ ...s, drafts: s.drafts.filter((x) => x.id !== id) }));
    if (d) showToast(`Deleted ${d.name}`, "Undo", () => setStore((s) => { const ds = [...s.drafts]; ds.splice(index, 0, d); return { ...s, drafts: ds }; }));
  };
  // load the pots of a past firing again (after a bisque firing, the same pots go in for glaze)
  const refire = (firingId) => setStore((s) => {
    const f = s.fired.find((x) => x.id === firingId);
    if (!f) return s;
    const regroup = new Map();
    const copies = f.pots.map((p) => {
      if (!regroup.has(p.groupId)) regroup.set(p.groupId, uid("g"));
      return { ...p, id: uid("pot"), groupId: regroup.get(p.groupId) };
    });
    return { ...s, pots: [...s.pots, ...copies] };
  });
  const forgetFiring = (firingId) => {
    const index = fired.findIndex((x) => x.id === firingId), f = fired[index];
    setStore((s) => ({ ...s, fired: s.fired.filter((x) => x.id !== firingId) }));
    if (f) showToast("Removed from the fired list", "Undo", () => setStore((s) => { const fs = [...s.fired]; fs.splice(index, 0, f); return { ...s, fired: fs }; }));
  };

  return {
    pots, groups, labeledPots, drafts, fired,
    addPot, addBatch, addCopy, removeCopy, updateGroup, removeGroup,
    fire, unfire, saveDraft, openDraft, deleteDraft, refire, forgetFiring,
  };
}

// rows of identical pots, in the order they were added
export function groupPots(pots) {
  const order = [], byId = {};
  for (const p of pots) {
    if (!byId[p.groupId]) { byId[p.groupId] = { groupId: p.groupId, members: [] }; order.push(byId[p.groupId]); }
    byId[p.groupId].members.push(p);
  }
  return order.map((g, i) => ({ ...g, rep: g.members[0], base: g.members[0].name || `#${i + 1}` }));
}
