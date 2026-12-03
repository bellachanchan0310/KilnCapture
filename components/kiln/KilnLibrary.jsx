"use client";

import { useMemo, useState } from "react";
import { KilnShapeIcon } from "@/components/kiln/KilnShapeIcon";
import { kilnSize } from "@/components/kiln/kilnSize";
import { Segmented } from "@/components/ui/Segmented";
import { btnGhost, btnPrimary, inputStyle } from "@/components/ui/styles";
import { KILN_LIBRARY } from "@/lib/kilnLibrary";

const FILTERS = [["top", "Top loaders"], ["front", "Front loaders"]];

// The library of common kilns: shown the first time, and later from the Kiln tab's edit mode.
// Several can be ticked at once; kilns the user already has are marked and can't be added twice.
export function KilnLibrary({ owned, firstTime, onAdd, onClose, onCustom }) {
  const [loading, setLoading] = useState("top");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(() => new Set());

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = KILN_LIBRARY.filter((k) => (q ? k.name.toLowerCase().includes(q) : k.loading === loading));
    const byBrand = new Map();
    for (const k of list) { if (!byBrand.has(k.brand)) byBrand.set(k.brand, []); byBrand.get(k.brand).push(k); }
    return [...byBrand];
  }, [loading, query]);

  const toggle = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div role="dialog" aria-modal="true" aria-label="Kiln library" style={{ position: "fixed", inset: 0, background: "rgba(30,22,16,0.55)", zIndex: 50, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "3vh 14px 14px", backdropFilter: "blur(3px)" }}>
      <div style={{ background: "var(--bisque)", borderRadius: 22, width: "min(560px, 100%)", maxHeight: "94vh", display: "flex", flexDirection: "column", border: "1.5px solid var(--line)", boxShadow: "0 30px 60px rgba(43,34,28,0.35)", overflow: "hidden" }}>
        <div style={{ padding: "20px 20px 12px", borderBottom: "1.5px solid var(--line)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
            <h2 style={{ fontFamily: "var(--display)", fontSize: 24, margin: 0 }}>{firstTime ? "Which kilns do you have?" : "Kiln library"}</h2>
            <button onClick={onClose} style={btnGhost}>{firstTime ? "Skip" : "Cancel"}</button>
          </div>
          <p style={{ color: "var(--muted)", fontSize: 13.5, margin: "6px 0 12px", lineHeight: 1.5 }}>
            {firstTime
              ? "Tick every kiln you fire. Only these will show on the Kiln tab; you can add or remove kilns later with the ✎ button."
              : "Tick the kilns to add."}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Segmented label="Kiln type" value={query ? null : loading} onChange={(v) => { setLoading(v); setQuery(""); }} options={FILTERS} />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search, e.g. Skutt"
              aria-label="Search kilns" style={{ ...inputStyle, flex: "1 1 140px", minWidth: 0 }} />
          </div>
        </div>

        <div style={{ overflowY: "auto", padding: "10px 20px 16px", display: "flex", flexDirection: "column", gap: 14 }}>
          {shown.length === 0 && <p style={{ color: "var(--muted)", fontSize: 14 }}>No kiln matches “{query}”. You can add yours by its size below.</p>}
          {shown.map(([brand, kilns]) => (
            <div key={brand}>
              <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 6 }}>{brand}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {kilns.map((k) => {
                  const have = owned.has(k.id), on = have || picked.has(k.id);
                  return (
                    <button key={k.id} onClick={() => !have && toggle(k.id)} disabled={have} aria-pressed={on}
                      style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 12, textAlign: "left", fontFamily: "inherit", color: "var(--ink)", cursor: have ? "default" : "pointer",
                        border: `${on ? 2 : 1.5}px solid ${on ? "var(--clay)" : "var(--line)"}`, background: have ? "#F3EADC" : on ? "#FCF3E8" : "#fff" }}>
                      <KilnShapeIcon kiln={k} size={38} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontWeight: 700, fontSize: 15 }}>{k.model}</span>
                        <span style={{ display: "block", fontSize: 12.5, color: "var(--muted)" }}>{kilnSize(k)}</span>
                      </span>
                      <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 7, flexShrink: 0, display: "grid", placeItems: "center", fontWeight: 800, fontSize: 15,
                        border: `2px solid ${on ? "var(--clay)" : "var(--line)"}`, background: on ? "var(--clay)" : "#fff", color: "#fff" }}>{on ? "✓" : ""}</span>
                      {have && <span style={{ fontSize: 11.5, color: "var(--muted)", whiteSpace: "nowrap" }}>Yours</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <button onClick={onCustom} style={{ ...btnGhost, alignSelf: "flex-start" }}>My kiln isn’t listed: add it by its size</button>
        </div>

        <div style={{ padding: "12px 20px 16px", borderTop: "1.5px solid var(--line)", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 13, color: "var(--muted)", flex: 1 }}>{picked.size ? `${picked.size} selected` : "Nothing selected yet"}</span>
          <button style={{ ...btnPrimary, opacity: picked.size ? 1 : 0.5 }} disabled={!picked.size} onClick={() => onAdd([...picked])}>
            {picked.size === 1 ? "Add 1 kiln" : `Add ${picked.size || ""} kilns`.replace("  ", " ")}
          </button>
        </div>
      </div>
    </div>
  );
}
