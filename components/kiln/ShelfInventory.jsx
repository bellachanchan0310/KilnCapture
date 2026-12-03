"use client";

import { useState } from "react";
import { Num } from "@/components/ui/Num";
import { Segmented } from "@/components/ui/Segmented";
import { btnGhost, btnPrimary, card, inputStyle, labelStyle, stepBtn } from "@/components/ui/styles";
import { plural } from "@/lib/format";
import { levelsFrom, shelfBudget, shelfLabel, suggestedShelf } from "@/lib/shelves";

const newId = () => "sh" + Date.now() + Math.floor(Math.random() * 1000);

// The shelves the user owns for one kiln, with how many of each. The plan uses only these.
export function ShelfInventory({ kiln, shelves, onChange }) {
  const [draft, setDraft] = useState(null); // shelf type being added
  const suggested = suggestedShelf(kiln);
  const budget = shelfBudget(shelves);

  const setQty = (id, qty) => onChange(shelves.map((s) => (s.id === id ? { ...s, qty } : s)));
  const remove = (id) => onChange(shelves.filter((s) => s.id !== id));
  const add = (s) => { onChange([...shelves, { ...s, id: newId() }]); setDraft(null); };
  const startDraft = () => setDraft({ ...suggested, qty: 4 });

  return (
    <div style={{ ...card, display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <div style={{ fontFamily: "var(--display)", fontSize: 17, fontWeight: 700 }}>Your shelves</div>
        <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5, marginTop: 2 }}>
          {budget
            ? <>Enough for {plural(levelsFrom(budget), "level")}. The plan never uses more shelves than this{budget.half ? ", and uses a spare half shelf to stack short pots in two tiers" : ""}.</>
            : "List the shelves you have for this kiln, so the plan only uses what you own. Until then it assumes you have as many full shelves as fit."}
        </div>
      </div>

      {shelves.map((s) => (
        <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>{shelfLabel(s)}</div>
          <button style={stepBtn} aria-label="One fewer" onClick={() => setQty(s.id, Math.max(0, s.qty - 1))}>−</button>
          <span aria-live="polite" style={{ minWidth: 26, textAlign: "center", fontWeight: 800, fontSize: 17 }}>{s.qty}</span>
          <button style={stepBtn} aria-label="One more" onClick={() => setQty(s.id, s.qty + 1)}>+</button>
          <button style={{ ...stepBtn, fontSize: 15, color: "var(--muted)" }} aria-label={`Remove ${shelfLabel(s)}`} onClick={() => remove(s.id)}>✕</button>
        </div>
      ))}

      {draft ? (
        <ShelfForm value={draft} onChange={setDraft} onSave={() => add(draft)} onCancel={() => setDraft(null)} />
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!shelves.length && (
            <button style={btnPrimary} onClick={() => add({ ...suggested, qty: suggested.kind === "half" ? 8 : 4 })}>
              + {suggested.kind === "half" ? "8 half shelves" : "4 shelves"} · {shelfLabel(suggested).split(" · ").slice(1).join(" · ")}
            </button>
          )}
          <button style={btnGhost} onClick={startDraft}>{shelves.length ? "+ Add another shelf size" : "+ Other shelf"}</button>
        </div>
      )}
    </div>
  );
}

function ShelfForm({ value: s, onChange, onSave, onCancel }) {
  const set = (patch) => onChange({ ...s, ...patch });
  const ok = s.qty > 0 && (s.shape === "rect" ? s.w > 0 && s.d > 0 : s.dia > 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, background: "#FCF3E8", borderRadius: 12, padding: 12 }}>
      <Segmented label="Shelf kind" value={s.kind} onChange={(kind) => set({ kind })} options={[["full", "Full shelf"], ["half", "Half shelf"]]} />
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label style={labelStyle}>
          Shape
          <select value={s.shape} onChange={(e) => set({ shape: e.target.value, sides: s.sides ?? 8, w: s.w ?? 30, d: s.d ?? 30, dia: s.dia ?? 40 })} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14 }}>
            <option value="round">Round</option>
            <option value="poly">Many-sided</option>
            <option value="rect">Rectangle</option>
          </select>
        </label>
        {s.shape === "poly" && (
          <label style={labelStyle}>
            Sides
            <select value={s.sides ?? 8} onChange={(e) => set({ sides: Number(e.target.value) })} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14 }}>
              {[6, 7, 8, 9, 10, 12].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        {s.shape === "rect"
          ? <><Num label="Width" value={s.w} onChange={(w) => set({ w })} /><Num label="Depth" value={s.d} onChange={(d) => set({ d })} /></>
          : <Num label={s.shape === "poly" ? "Across, corner to corner" : "Across"} value={s.dia} onChange={(dia) => set({ dia })} />}
        <Num label="How many" value={s.qty} onChange={(qty) => set({ qty: Math.round(qty) })} step={1} suffix="" width={64} />
      </div>
      {s.kind === "half" && (
        <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5 }}>
          {s.shape === "rect" ? "Enter one half shelf’s size; two side by side make a level." : "Enter the size of the whole circle the two halves make."}
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button style={{ ...btnPrimary, opacity: ok ? 1 : 0.5 }} disabled={!ok} onClick={onSave}>Save shelves</button>
        <button style={btnGhost} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
