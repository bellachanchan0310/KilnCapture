import { Num } from "@/components/ui/Num";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { card } from "@/components/ui/styles";

// rarely changed, so tucked below the result
export function LoadingRules({ gap, onGapChange, headroom, onHeadroomChange }) {
  return (
    <details style={card}>
      <summary style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <SectionTitle>Loading rules</SectionTitle>
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>gap {gap} cm · headroom {headroom} cm ▾</span>
      </summary>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-end", marginTop: 12 }}>
        <Num label="Gap between pots" value={gap} onChange={onGapChange} step={0.1} min={0} />
        <Num label="Headroom above pots" value={headroom} onChange={onHeadroomChange} step={0.5} min={0} />
      </div>
      <ul style={{ fontSize: 12.5, color: "var(--muted)", margin: "12px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
        <li>Pots stay at least 1″ from the kiln wall</li>
        <li>Four 1″ posts per shelf, in the same spots on every level</li>
        <li>Shelves are 1″ thick; the bottom one sits on 1″ risers</li>
        <li>The bottom shelf keeps at least 4″ of room and prefers tall pots</li>
      </ul>
    </details>
  );
}
