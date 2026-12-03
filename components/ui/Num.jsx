import { inputStyle, labelStyle } from "@/components/ui/styles";

export function Num({ label, value, onChange, step = 0.5, min = 0, suffix = "cm", width = 88 }) {
  return (
    <label style={labelStyle}>
      {label}
      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input type="number" step={step} min={min} value={value}
          onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
          style={{ ...inputStyle, width }} />
        <span style={{ fontSize: 12, textTransform: "none", letterSpacing: 0 }}>{suffix}</span>
      </span>
    </label>
  );
}
