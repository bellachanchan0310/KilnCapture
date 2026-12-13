import { FootprintThumb } from "@/components/footprint/FootprintThumb";
import { btnGhost, btnPrimary, card } from "@/components/ui/styles";
import { plural } from "@/lib/format";
import { groupPots } from "@/hooks/usePots";

// a row of small top-down shapes, one per design, with "× n" for repeats
function Shapes({ pots }) {
  const groups = groupPots(pots);
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" }}>
      {groups.slice(0, 12).map((g) => (
        <span key={g.groupId} style={{ position: "relative" }} title={g.base}>
          <FootprintThumb fp={g.rep.footprint} color={g.rep.color} size={38} />
          {g.members.length > 1 && <span style={{ position: "absolute", right: -4, bottom: -4, background: "var(--ink)", color: "#fff", fontSize: 10, fontWeight: 700, borderRadius: 8, padding: "1px 5px" }}>×{g.members.length}</span>}
        </span>
      ))}
      {groups.length > 12 && <span style={{ alignSelf: "center", fontSize: 12, color: "var(--muted)" }}>+{groups.length - 12} more</span>}
    </div>
  );
}

const when = (d) => new Date(d + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

// The Drafts and Fired views of the Pots tab: sets put aside for another firing, and what went into each firing.
export function PotsArchive({ show = "drafts", drafts, fired, hasCurrent, onOpenDraft, onDeleteDraft, onRefire, onForget }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {show === "drafts" && <div style={{ fontSize: 13.5, color: "var(--muted)", lineHeight: 1.5 }}>Pots you’ve set aside for another firing.</div>}
      {show === "drafts" && drafts.length === 0 && <div style={{ ...card, color: "var(--muted)", fontSize: 13.5, borderStyle: "dashed" }}>Nothing set aside. On “To fire”, “Set aside for later” keeps the current pots here for another day.</div>}
      {show === "drafts" && drafts.map((d) => (
        <div key={d.id} style={card}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{d.name}</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", whiteSpace: "nowrap" }}>{when(d.date)} · {plural(d.pots.length, "pot")}</div>
          </div>
          <Shapes pots={d.pots} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={btnPrimary} onClick={() => onOpenDraft(d.id)}>{hasCurrent ? "Add to “To fire”" : "Fire these next"}</button>
            <button style={btnGhost} onClick={() => onDeleteDraft(d.id)}>Delete</button>
          </div>
        </div>
      ))}

      {show === "fired" && fired.length === 0 && <div style={{ ...card, color: "var(--muted)", fontSize: 13.5, borderStyle: "dashed" }}>Nothing fired yet. When a firing is logged, its pots move here.</div>}
      {show === "fired" && fired.map((f) => (
        <div key={f.id} style={card}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{f.type} firing · {f.kiln}</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", whiteSpace: "nowrap" }}>{when(f.date)} · {plural(f.pots.length, "pot")}</div>
          </div>
          <Shapes pots={f.pots} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={f.type === "Bisque" ? btnPrimary : btnGhost} onClick={() => onRefire(f.id)}>{f.type === "Bisque" ? "Load again for the glaze firing" : "Load these pots again"}</button>
            <button style={{ ...btnGhost, color: "var(--muted)" }} onClick={() => onForget(f.id)}>Remove from list</button>
          </div>
        </div>
      ))}
    </div>
  );
}
