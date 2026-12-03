import { KilnShapeIcon } from "@/components/kiln/KilnShapeIcon";
import { Num } from "@/components/ui/Num";
import { Txt } from "@/components/ui/Txt";
import { btnGhost, btnPrimary, card, inputStyle, labelStyle } from "@/components/ui/styles";

export const DEFAULT_CUSTOM_KILN = { name: "", loading: "top", shape: "poly", sides: 8, dia: 45, w: 40, d: 40, height: 45 };

// Interior dimensions of the user's own kiln. `value` is the draft, kept by the parent.
export function CustomKilnForm({ value: newKiln, onChange, onSave, onCancel }) {
  return (
    <div style={{ ...card, background: "#FCF3E8" }}>
      <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 10 }}>Custom kiln (interior dimensions)</div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Txt label="Model name" value={newKiln.name} placeholder="e.g. My Cromartie" onChange={(v) => onChange({ ...newKiln, name: v })} />
        <label style={labelStyle}>
          Loads from
          <select value={newKiln.loading ?? "top"} onChange={(e) => onChange({ ...newKiln, loading: e.target.value })} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14 }}>
            <option value="top">The top (lid)</option>
            <option value="front">The front (door)</option>
          </select>
        </label>
        <label style={labelStyle}>
          Chamber shape
          <select value={newKiln.shape} onChange={(e) => { const shape = e.target.value; onChange({ ...newKiln, shape, loading: shape === "rect" ? "front" : newKiln.loading }); }} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14 }}>
            <option value="poly">Many-sided (most top loaders)</option>
            <option value="round">Round</option>
            <option value="rect">Rectangular (front loader)</option>
          </select>
        </label>
        {newKiln.shape === "poly" && (
          <label style={labelStyle}>
            Sides
            <select value={newKiln.sides ?? 8} onChange={(e) => onChange({ ...newKiln, sides: Number(e.target.value) })} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14 }}>
              {[6, 7, 8, 9, 10, 12].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        {newKiln.shape !== "rect"
          ? <Num label={newKiln.shape === "poly" ? "Across, corner to corner" : "Interior Ø"} value={newKiln.dia} onChange={(v) => onChange({ ...newKiln, dia: v })} />
          : (<><Num label="Width" value={newKiln.w} onChange={(v) => onChange({ ...newKiln, w: v })} />
              <Num label="Depth" value={newKiln.d} onChange={(v) => onChange({ ...newKiln, d: v })} /></>)}
        <Num label="Interior height" value={newKiln.height} onChange={(v) => onChange({ ...newKiln, height: v })} />
        <KilnShapeIcon kiln={newKiln} size={52} />
        <button style={btnPrimary} onClick={onSave}>Save kiln</button>
        {onCancel && <button style={btnGhost} onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  );
}
