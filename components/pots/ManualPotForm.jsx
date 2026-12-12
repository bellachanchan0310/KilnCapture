import { DecimalField } from "@/components/ui/DecimalField";
import { Txt } from "@/components/ui/Txt";
import { btnGhost, card, inputStyle, labelStyle } from "@/components/ui/styles";

export const EMPTY_MANUAL_POT = { name: "", type: "circle", dia: "", w: "", d: "", h: "" };

// Add a pot by typing its size. `value` is the form draft, kept by the parent so it survives tab switches.
export function ManualPotForm({ value: manual, onChange, onAdd }) {
  const ready = parseFloat(manual.h) > 0 && (manual.type === "circle" ? parseFloat(manual.dia) > 0 : parseFloat(manual.w) > 0 && parseFloat(manual.d) > 0);
  const add = () => {
    const fp = manual.type === "circle" ? { type: "circle", dia: parseFloat(manual.dia) } : { type: "rect", w: parseFloat(manual.w), d: parseFloat(manual.d) };
    onAdd({ footprint: fp, h: parseFloat(manual.h), name: manual.name || null });
    onChange({ ...manual, name: "", dia: "", w: "", d: "", h: "" });
  };

  return (
    <div style={card}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Txt label="Name" value={manual.name} placeholder="e.g. Vase A" width={110} onChange={(v) => onChange({ ...manual, name: v })} />
        <label style={labelStyle}>
          Shape
          <select value={manual.type} onChange={(e) => onChange({ ...manual, type: e.target.value })} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14 }}>
            <option value="circle">Round</option>
            <option value="rect">Rectangular</option>
          </select>
        </label>
        {(manual.type === "circle" ? [["dia", "Widest Ø"]] : [["w", "Width"], ["d", "Depth"]]).concat([["h", "Height"]]).map(([k, label]) => (
          <label key={k} style={labelStyle}>
            {label}
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <DecimalField value={manual[k]} placeholder="cm" aria-label={`${label} in cm`}
                onChange={(v) => onChange({ ...manual, [k]: v })} style={{ width: 74 }} />
            </span>
          </label>
        ))}
        <button style={{ ...btnGhost, opacity: ready ? 1 : 0.5 }} disabled={!ready} onClick={add}>Add pot</button>
      </div>
    </div>
  );
}
