// A row of mutually exclusive choices. `options` is a list of [value, label] pairs.
export function Segmented({ value, onChange, options, label }) {
  return (
    <div role="group" aria-label={label} style={{ display: "flex", background: "#EDE1CE", borderRadius: 10, padding: 3, border: "1.5px solid var(--line)" }}>
      {options.map(([v, l]) => (
        <button key={v} onClick={() => onChange(v)} aria-pressed={value === v} style={{ border: "none", borderRadius: 8, padding: "7px 10px", fontFamily: "inherit", fontSize: 13, fontWeight: 600, cursor: "pointer", background: value === v ? "var(--ink)" : "transparent", color: value === v ? "var(--bisque)" : "var(--ink)", minHeight: 34 }}>{l}</button>
      ))}
    </div>
  );
}
