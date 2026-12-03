import { useEffect, useMemo, useRef, useState } from "react";
import { libraryKiln } from "@/lib/kilnLibrary";

export const MY_KILNS_KEY = "kiln-loader:my-kilns:v1";

/* The kilns this user owns, kept on this device.
   Saved entries are { id, libId, shelves } for kilns from the library (so they pick up
   corrections to the library) or { id, custom: true, ...interior sizes, shelves } for kilns the
   user measured. `onboarded` turns true once they have been through the library the first time. */
export function useMyKilns() {
  const [saved, setSaved] = useState({ entries: [], selectedId: null, onboarded: false });
  const [ready, setReady] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(MY_KILNS_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        setSaved({ entries: Array.isArray(s.entries) ? s.entries : [], selectedId: s.selectedId ?? null, onboarded: !!s.onboarded });
      }
    } catch { /* storage unavailable: start empty */ }
    loaded.current = true;
    setReady(true);
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    try { localStorage.setItem(MY_KILNS_KEY, JSON.stringify(saved)); } catch { /* storage full or blocked */ }
  }, [saved]);

  // every saved kiln, with its library details filled in
  const kilns = useMemo(() => saved.entries.map((e) => {
    if (e.custom) return { ...e, shelves: e.shelves || [] };
    const lib = libraryKiln(e.libId);
    return lib ? { ...lib, id: e.id, libId: e.libId, shelves: e.shelves || [] } : null;
  }).filter(Boolean), [saved.entries]);
  const selected = kilns.find((k) => k.id === saved.selectedId) || kilns[0] || null;

  const update = (fn) => setSaved((s) => fn(s));

  const addFromLibrary = (libIds) => update((s) => {
    const have = new Set(s.entries.map((e) => e.libId).filter(Boolean));
    const added = libIds.filter((id) => !have.has(id) && libraryKiln(id)).map((id) => ({ id, libId: id, shelves: [] }));
    const entries = [...s.entries, ...added];
    return { entries, onboarded: true, selectedId: s.selectedId && entries.some((e) => e.id === s.selectedId) ? s.selectedId : entries[0]?.id ?? null };
  });
  const addCustom = (spec) => {
    const id = "custom" + Date.now();
    update((s) => ({ ...s, onboarded: true, entries: [...s.entries, { ...spec, id, custom: true, shelves: [] }], selectedId: id }));
    return id;
  };
  // returns what was removed, so it can be put back
  const removeKiln = (id) => {
    const index = saved.entries.findIndex((e) => e.id === id);
    const entry = saved.entries[index];
    update((s) => {
      const entries = s.entries.filter((e) => e.id !== id);
      return { ...s, entries, selectedId: s.selectedId === id ? entries[0]?.id ?? null : s.selectedId };
    });
    return entry ? { entry, index } : null;
  };
  const restoreKiln = ({ entry, index }) => update((s) => {
    if (s.entries.some((e) => e.id === entry.id)) return s;
    const entries = [...s.entries];
    entries.splice(Math.min(index, entries.length), 0, entry);
    return { ...s, entries };
  });
  const selectKiln = (id) => update((s) => ({ ...s, selectedId: id }));
  const setShelves = (id, shelves) => update((s) => ({ ...s, entries: s.entries.map((e) => (e.id === id ? { ...e, shelves } : e)) }));
  const finishOnboarding = () => update((s) => ({ ...s, onboarded: true }));

  return {
    ready, onboarded: saved.onboarded, kilns, selected,
    addFromLibrary, addCustom, removeKiln, restoreKiln, selectKiln, setShelves, finishOnboarding,
  };
}
