import { FootprintThumb } from "@/components/footprint/FootprintThumb";
import { card, stepBtn } from "@/components/ui/styles";
import { plural, sizeLine } from "@/lib/format";

// One row per design: thumbnail, name × count, size, and a stepper for identical copies.
export function PotGroupRow({ group: g, onOpen, onAddCopy, onRemoveCopy }) {
  const p = g.rep, n = g.members.length;
  return (
    <div style={{ ...card, display: "flex", gap: 12, alignItems: "center", padding: 0, overflow: "hidden" }}>
      {/* the whole left side opens the pot's details */}
      <button onClick={onOpen} aria-label={`${g.base} details`}
        style={{ flex: 1, minWidth: 0, display: "flex", gap: 12, alignItems: "center", padding: "12px 0 12px 14px", background: "none", border: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit", color: "var(--ink)" }}>
        <span style={{ position: "relative", flexShrink: 0 }}>
          {p.photo
            ? <img src={p.photo} alt="" style={{ width: 46, height: 46, objectFit: "cover", borderRadius: 10, border: `2.5px solid ${p.color}`, display: "block" }} />
            : <FootprintThumb fp={p.footprint} color={p.color} />}
        </span>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "block", fontFamily: "var(--display)", fontSize: 17, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {g.base}{n > 1 && <span style={{ color: "var(--muted)", fontWeight: 500 }}> × {n}</span>}
          </span>
          <span style={{ display: "block", fontSize: 12.5, color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
            {sizeLine(p)}{p.firings.length > 0 && ` · fired ${plural(p.firings.length, "time")}`}
          </span>
        </span>
      </button>
      {/* quantity stepper for repeat pieces */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, paddingRight: 12, flexShrink: 0 }}>
        {n > 1 && <button aria-label={`one fewer ${g.base}`} onClick={onRemoveCopy} style={stepBtn}>−</button>}
        <button aria-label={`one more ${g.base}`} onClick={onAddCopy} style={{ ...stepBtn, borderColor: "var(--glaze)", color: "var(--glaze)" }}>+</button>
      </div>
    </div>
  );
}
