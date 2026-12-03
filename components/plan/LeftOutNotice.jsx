import { card } from "@/components/ui/styles";
import { plural } from "@/lib/format";

// what didn't fit: the one result that needs action, so it stands apart
export function LeftOutNotice({ leftOut, result, halfShelves }) {
  const outOfShelves = result.overflow.some((l) => l.overflowReason === "shelves");
  return (
    <div role="alert" style={{ ...card, background: "var(--warn-bg)", borderColor: "var(--clay)", borderWidth: 2 }}>
      <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700, color: "var(--clay)" }}>
        {plural(leftOut.length, "pot")} won&apos;t fit in this firing
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "8px 0" }}>
        {leftOut.map((p) => (
          <span key={p.id} style={{ background: "#fff", border: `2px solid ${p.color}`, borderRadius: 16, padding: "3px 10px", fontSize: 13, fontWeight: 700 }}>{p.label}</span>
        ))}
      </div>
      <div style={{ fontSize: 13, color: "var(--ink)", lineHeight: 1.5 }}>
        {result.unplaceable.length > 0 && <>{plural(result.unplaceable.length, "piece is", "pieces are")} too large for this kiln. </>}
        {result.overflow.length > 0 && <>{result.unplaceable.length > 0 ? "The others need" : leftOut.length === 1 ? "It needs" : "They need"} a second firing{outOfShelves ? ": you’re out of shelves, so add any spares on the Kiln tab" : !halfShelves ? ", or add half shelves on the Kiln tab" : ""}.</>}
      </div>
    </div>
  );
}
