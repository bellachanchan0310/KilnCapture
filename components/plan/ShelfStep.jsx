import { ShelfSVG } from "@/components/plan/ShelfSVG";
import { btnGhost, card } from "@/components/ui/styles";
import { WALL_CLEAR } from "@/lib/constants";
import { plural } from "@/lib/format";
import { fpArea } from "@/lib/geometry/footprint";
import { layerAllPots } from "@/lib/packing/planLoad";

// One shelf as a loading step (bottom first). With onToggle it has a "Mark loaded" tick (Load tab);
// without, it just shows the shelf (Plan tab).
export function ShelfStep({ planned, index: i, total, kiln, gap, headroom, shelfArea, isDone, onToggle }) {
  const last = i === total - 1;
  // nothing stands on the top shelf, so it needs no posts
  const layer = last && planned.hasPostsAbove ? { ...planned, posts: [], halfPosts: planned.halfPosts, hasPostsAbove: false } : planned;
  const all = layerAllPots(layer);
  const potArea = all.reduce((a, p) => a + fpArea(p.footprint), 0);
  const where = i === 0 ? (last ? "Only shelf" : "Bottom shelf") : last ? "Top shelf" : `Shelf ${i + 1}`;

  return (
    <div style={{ ...card, borderColor: isDone ? "var(--glaze)" : "var(--line)", background: isDone ? "#F0F5F3" : "#fff" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase" }}>Step {i + 1} of {total}</div>
          <div style={{ fontFamily: "var(--display)", fontSize: 19, fontWeight: 700 }}>
            {where}
            {layer.kind === "split" && <span style={{ fontSize: 11, background: "var(--glaze)", color: "#fff", borderRadius: 8, padding: "2px 7px", verticalAlign: "middle", fontFamily: "var(--body)", marginLeft: 6 }}>SPLIT</span>}
          </div>
          <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
            {layer.kind === "split"
              ? <>{plural(all.length, "pot")}: {layer.tall.pots.length} tall, {layer.tier1.pots.length} below and {layer.tier2.pots.length} on the ½ shelf</>
              : <>{plural(all.length, "pot")} · tallest {layer.tallest} cm · {((potArea / shelfArea) * 100).toFixed(0)}% of the shelf</>}
            {layer.shelfUse === "halves" && <> · on 2 half shelves</>}
          </div>
          {layer.method && (
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 3 }}>
              <b style={{ color: "var(--ink)", fontWeight: 600 }}>{layer.method}</b>
              {layer.tried && layer.tried.length > 1 && <> · best of {layer.tried.length} methods ({layer.tried.map((t) => `${t.name.toLowerCase()} ${t.count}`).join(", ")})</>}
              {layer.squeezed > 0 && <> · +{layer.squeezed} squeezed in</>}
            </div>
          )}
          {layer.spread > 0 && (
            <div style={{ fontSize: 12, color: "var(--glaze)", marginTop: 3 }}>
              <b style={{ fontWeight: 600 }}>Spaced for an even firing</b> · the spare room went to the edge: middle pots {gap} cm apart, edge pots up to {(gap + 2 * layer.spread).toFixed(1)} cm apart, every pot at least {(WALL_CLEAR + layer.spread).toFixed(1)} cm from the wall
            </div>
          )}
        </div>
        {onToggle && <button onClick={onToggle} aria-pressed={isDone} data-haptic={isDone ? "light" : "medium"} style={{
          ...btnGhost, flexShrink: 0, minHeight: 40, fontWeight: 700,
          ...(isDone ? { background: "var(--glaze)", color: "#fff", borderColor: "var(--glaze)" } : {}),
        }}>{isDone ? "✓ Loaded" : "Mark loaded"}</button>}
      </div>
      {!isDone && (
        <>
          <div style={{ display: "flex", justifyContent: "center", marginTop: 8 }}>
            <ShelfSVG layer={layer} kiln={kiln} index={i} gap={gap} />
          </div>
          <div style={{ fontSize: 12.5, color: "var(--muted)", textAlign: "center" }}>
            {layer.isBottom && "Sits on 1″ risers, with at least 4″ of room for tall pots. "}
            {layer.hasPostsAbove ? `Posts: stack to ${(layer.band ?? layer.tallest + headroom).toFixed(1)} cm, in the same four spots as below.` : "Nothing above this shelf, so no posts needed."}
          </div>
        </>
      )}
    </div>
  );
}
