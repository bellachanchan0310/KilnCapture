import { inputStyle } from "@/components/ui/styles";

// Keeps only digits and one decimal point; a comma (the decimal key on many phone keyboards
// outside the US) counts as a point.
export const cleanDecimal = (text) => {
  const t = text.replace(/,/g, ".").replace(/[^\d.]/g, "");
  const i = t.indexOf(".");
  return i < 0 ? t : t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, "");
};

/* A text box for a decimal number that works on every phone keyboard. A type="number" box
   drops "12." and "12,5" while they are being typed (the browser reports them as empty), so
   the decimal point could never be entered; this box keeps the text as typed and the caller
   reads it with parseFloat. */
export function DecimalField({ value, onChange, style, ...rest }) {
  return (
    <input type="text" inputMode="decimal" enterKeyHint="done" autoComplete="off" {...rest}
      value={value} onChange={(e) => onChange(cleanDecimal(e.target.value))}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      style={{ ...inputStyle, ...style }} />
  );
}
