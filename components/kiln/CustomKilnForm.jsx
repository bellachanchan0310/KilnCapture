import { Num } from "@/components/ui/Num";
import { Txt } from "@/components/ui/Txt";
import { btnPrimary, card, inputStyle, labelStyle } from "@/components/ui/styles";

export const DEFAULT_CUSTOM_KILN = { name: "", shape: "round", dia: 45, w: 40, d: 40, height: 45 };

// Interior dimensions of the user's own kiln. `value` is the draft, kept by the parent.
export function CustomKilnForm({ value: newKiln, onChange, onSave }) {
  return (
    <div style={{ ...card, background: "#FCF3E8" }}>
      <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 10 }}>Custom kiln (interior dimensions)</div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Txt label="Model name" value={newKiln.name} placeholder="e.g. My Cromartie" onChange={(v) => onChange({ ...newKiln, name: v })} />
        <label style={labelStyle}>
          Chamber shape
          <select value={newKiln.shape} onChange={(e) => onChange({ ...newKiln, shape: e.target.value })} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14 }}>
            <option value="round">Round / octagonal (top loader)</option>
            <option value="rect">Rectangular (front loader)</option>
          </select>
        </label>
        {newKiln.shape === "round"
          ? <Num label="Interior Ø" value={newKiln.dia} onChange={(v) => onChange({ ...newKiln, dia: v })} />
          : (<><Num label="Width" value={newKiln.w} onChange={(v) => onChange({ ...newKiln, w: v })} />
              <Num label="Depth" value={newKiln.d} onChange={(v) => onChange({ ...newKiln, d: v })} /></>)}
        <Num label="Interior height" value={newKiln.height} onChange={(v) => onChange({ ...newKiln, height: v })} />
        <button style={btnPrimary} onClick={onSave}>Save kiln</button>
      </div>
    </div>
  );
}
