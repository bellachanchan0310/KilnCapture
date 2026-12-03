import { KilnShapeIcon } from "@/components/kiln/KilnShapeIcon";
import { kilnSize } from "@/components/kiln/kilnSize";
import { card } from "@/components/ui/styles";

export function KilnOption({ kiln: k, selected, onSelect }) {
  return (
    <button onClick={onSelect} style={{
      ...card, width: "100%", textAlign: "left", cursor: "pointer", fontFamily: "inherit",
      borderColor: selected ? "var(--clay)" : "var(--line)",
      borderWidth: selected ? 2.5 : 1.5,
      background: selected ? "#FCF3E8" : "#fff",
      display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, color: "var(--ink)",
    }}>
      <KilnShapeIcon kiln={k} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: "var(--display)", fontSize: 17, fontWeight: 700 }}>{k.name}</div>
        <div style={{ fontSize: 13, color: "var(--muted)" }}>{kilnSize(k)}</div>
      </div>
      {selected && <span style={{ color: "var(--clay)", fontWeight: 800, fontSize: 20 }}>✓</span>}
    </button>
  );
}
