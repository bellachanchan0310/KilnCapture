import { KilnShapeIcon } from "@/components/kiln/KilnShapeIcon";
import { kilnSize } from "@/components/kiln/kilnSize";
import { btnGhost, card } from "@/components/ui/styles";

// the chosen kiln rarely changes: show it first, list only on request
export function SelectedKilnCard({ kiln, onChange }) {
  return (
    <div style={{ ...card, borderColor: "var(--clay)", borderWidth: 2, background: "#FCF3E8" }}>
      <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase" }}>Your kiln</div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
        <KilnShapeIcon kiln={kiln} size={52} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: "var(--display)", fontSize: 21, fontWeight: 700 }}>{kiln.name}</div>
          <div style={{ fontSize: 13, color: "var(--muted)" }}>{kilnSize(kiln)}</div>
        </div>
        <button style={btnGhost} onClick={onChange}>Change</button>
      </div>
    </div>
  );
}
