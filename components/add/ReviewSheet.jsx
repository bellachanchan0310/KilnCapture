"use client";

import { useState } from "react";
import { FootprintThumb } from "@/components/footprint/FootprintThumb";
import { DecimalField } from "@/components/ui/DecimalField";
import { Sheet } from "@/components/ui/Sheet";
import { btnGhost, btnPrimary, inputStyle, stepBtn } from "@/components/ui/styles";
import { plural, sizeLine } from "@/lib/format";
import { stagedCount } from "@/lib/staging";

const REVIEW_COLOR = "#B9876A";

function Row({ e, onChange, onRemove }) {
  const [open, setOpen] = useState(false);
  const [h, setH] = useState(String(+(+e.h).toFixed(1)));
  return (
    <div style={{ background: "#fff", border: "1.5px solid var(--line)", borderRadius: 16, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 10px 10px 12px" }}>
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Edit ${e.name || "pot"}`}
          style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 10, background: "none", border: "none", padding: 0, textAlign: "left", font: "inherit", color: "var(--ink)", cursor: "pointer", minHeight: 48 }}>
          {e.photo
            ? <img src={e.photo} alt="" style={{ width: 46, height: 46, objectFit: "cover", borderRadius: 10, flexShrink: 0 }} />
            : <FootprintThumb fp={e.footprint} color={REVIEW_COLOR} />}
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 700, fontSize: 15.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {e.name || "Unnamed pot"}{e.count > 1 && <span style={{ color: "var(--muted)", fontWeight: 500 }}> × {e.count}</span>}
            </span>
            <span style={{ display: "block", fontSize: 12.5, color: "var(--muted)" }}>{sizeLine(e)} · tap to edit</span>
          </span>
        </button>
        <button aria-label={`Remove ${e.name || "this pot"}`} onClick={onRemove} style={{ ...stepBtn, width: 44, height: 44, fontSize: 18, color: "var(--muted)" }}>✕</button>
      </div>
      {open && (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end", padding: "4px 12px 12px", borderTop: "1px dashed var(--line)" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--muted)", flex: "1 1 140px" }}>
            Name (optional)
            <input value={e.name || ""} placeholder="e.g. Jo’s mugs" onChange={(ev) => onChange({ name: ev.target.value || null })} style={{ ...inputStyle, width: "100%", minHeight: 44 }} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--muted)" }}>
            Height (cm)
            <DecimalField value={h} aria-label="Height in cm" style={{ width: 80, minHeight: 44 }}
              onChange={(v) => { setH(v); if (parseFloat(v) > 0) onChange({ h: parseFloat(v) }); }} />
          </label>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--muted)" }}>
            How many
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button aria-label="One fewer" disabled={e.count <= 1} onClick={() => onChange({ count: e.count - 1 })} style={{ ...stepBtn, width: 44, height: 44, opacity: e.count <= 1 ? 0.4 : 1 }}>−</button>
              <span style={{ minWidth: 22, textAlign: "center", fontWeight: 700, fontSize: 16, color: "var(--ink)" }}>{e.count}</span>
              <button aria-label="One more" onClick={() => onChange({ count: e.count + 1 })} style={{ ...stepBtn, width: 44, height: 44, borderColor: "var(--glaze)", color: "var(--glaze)" }}>+</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* The last step of every way of adding pots: what is about to be added, to fix before planning. */
export function ReviewSheet({ staged, onChange, onRemove, onAdd, onAddMore, onDiscard, onClose, headline }) {
  const n = stagedCount(staged);
  return (
    <Sheet title="Check and add" onClose={onClose}
      footer={n > 0 && (
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button style={{ ...btnGhost, minHeight: 48 }} onClick={onAddMore}>+ More</button>
          <button style={{ ...btnPrimary, flex: 1, minHeight: 50, fontSize: 16 }} onClick={onAdd}>Add {plural(n, "pot")}</button>
        </div>
      )}>
      {headline && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{headline}</p>}
      {n === 0 ? (
        <div style={{ textAlign: "center", color: "var(--muted)", padding: "20px 0" }}>
          Nothing to add yet. <button onClick={onAddMore} style={{ background: "none", border: "none", color: "var(--glaze)", fontWeight: 700, font: "inherit", cursor: "pointer", minHeight: 44 }}>Add pots</button>
        </div>
      ) : (
        <>
          <div style={{ fontSize: 13, color: "var(--muted)" }}>Tap a pot to change its name, height or how many. Nothing is added until you tap “Add”.</div>
          {staged.map((e) => <Row key={e.id} e={e} onChange={(patch) => onChange(e.id, patch)} onRemove={() => onRemove(e.id)} />)}
          <button onClick={onDiscard} style={{ alignSelf: "center", background: "none", border: "none", color: "var(--muted)", font: "inherit", fontSize: 13.5, textDecoration: "underline", cursor: "pointer", minHeight: 44 }}>Discard these pots</button>
        </>
      )}
    </Sheet>
  );
}
