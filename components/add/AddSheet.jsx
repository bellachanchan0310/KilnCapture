"use client";

import { Sheet } from "@/components/ui/Sheet";

// fastest for a whole load first
export const ADD_METHODS = [
  { id: "shelf", icon: "🗂", title: "Snap a loaded shelf", help: "Already loaded? Photograph the shelf and we’ll list every pot." },
  { id: "scan", icon: "📷", title: "Scan one pot", help: "For a single or unusual piece." },
  { id: "type", icon: "✏️", title: "Type sizes", help: "Plain mugs, bowls and plates. Fastest for batches." },
];

/* The centre button's sheet: the one place to start adding pots. Every method ends on the same
   review screen before anything is added. */
export function AddSheet({ onClose, onPick, lastUsed, note, waiting, onReview, shelfNote }) {
  return (
    <Sheet title="Add pots" onClose={onClose}>
      {note && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{note}</p>}
      {waiting > 0 && (
        <button onClick={onReview} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 52, padding: "10px 14px", borderRadius: 14, border: "1.5px solid var(--glaze)", background: "#F0F5F3", color: "var(--ink)", font: "inherit", fontSize: 14.5, cursor: "pointer", textAlign: "left" }}>
          <span><b>{waiting} {waiting === 1 ? "pot" : "pots"}</b> waiting to be checked</span>
          <span style={{ color: "var(--glaze)", fontWeight: 700 }}>Review →</span>
        </button>
      )}
      {ADD_METHODS.map((m) => {
        const off = m.id === "shelf" && shelfNote;
        return (
          <button key={m.id} onClick={() => onPick(m.id)} disabled={!!off}
            style={{ display: "flex", gap: 14, alignItems: "center", textAlign: "left", width: "100%", minHeight: 76, padding: "14px 16px", borderRadius: 16, border: `1.5px solid ${lastUsed === m.id ? "var(--clay)" : "var(--line)"}`, background: "#fff", color: "var(--ink)", font: "inherit", cursor: off ? "default" : "pointer", opacity: off ? 0.55 : 1 }}>
            <span aria-hidden style={{ fontSize: 30, width: 40, textAlign: "center", flexShrink: 0 }}>{m.icon}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700 }}>{m.title}</span>
                {lastUsed === m.id && <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.04em", color: "#fff", background: "var(--clay)", borderRadius: 8, padding: "2px 7px" }}>LAST USED</span>}
              </span>
              <span style={{ display: "block", fontSize: 13.5, color: "var(--muted)", lineHeight: 1.4, marginTop: 2 }}>{off || m.help}</span>
            </span>
          </button>
        );
      })}
    </Sheet>
  );
}
