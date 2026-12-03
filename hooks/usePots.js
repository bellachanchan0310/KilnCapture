import { useMemo, useState } from "react";
import { today } from "@/lib/format";
import { POT_COLORS } from "@/lib/kilns";

let potCounter = 0;
let groupCounter = 0;

// The pots being loaded. Identical pots share a group: one row "Mug × 3", one colour
// (law of similarity), but each stays its own pot for the planner, labelled Mug, Mug(1), Mug(2).
export function usePots(showToast) {
  const [pots, setPots] = useState([]);

  const newPot = (fields, groupId, color) => {
    potCounter++;
    return {
      id: "pot" + potCounter + "_" + Date.now(), groupId, name: null,
      owner: { name: "", contact: "", date: today() }, firings: [],
      color, ...fields,
    };
  };
  const addPot = ({ footprint, h, photo = null, heightPhoto = null, name = null }) => {
    groupCounter++;
    const groupId = "g" + groupCounter;
    setPots((p) => [...p, newPot({ footprint, h, photo, heightPhoto, name }, groupId, POT_COLORS[(groupCounter - 1) % POT_COLORS.length])]);
  };

  const groups = useMemo(() => {
    const order = [], byId = {};
    for (const p of pots) {
      if (!byId[p.groupId]) { byId[p.groupId] = { groupId: p.groupId, members: [] }; order.push(byId[p.groupId]); }
      byId[p.groupId].members.push(p);
    }
    return order.map((g, i) => ({ ...g, rep: g.members[0], base: g.members[0].name || `#${i + 1}` }));
  }, [pots]);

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
  // add a firing date to the history of every pot whose id is in `ids`
  const markFired = (ids, date) => setPots((ps) => ps.map((p) => (ids.has(p.id) ? { ...p, firings: [...p.firings, date] } : p)));

  return { pots, groups, labeledPots, addPot, addCopy, removeCopy, updateGroup, removeGroup, markFired };
}
