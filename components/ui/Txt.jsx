import { inputStyle, labelStyle } from "@/components/ui/styles";

export function Txt({ label, value, onChange, placeholder = "", width = 150, type = "text" }) {
  return (
    <label style={labelStyle}>
      {label}
      <input type={type} value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)} style={{ ...inputStyle, width }} />
    </label>
  );
}
