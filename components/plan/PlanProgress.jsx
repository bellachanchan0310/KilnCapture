import { card } from "@/components/ui/styles";
import { plural } from "@/lib/format";

// Doherty threshold: instant feedback while the plan is worked out
export function PlanProgress({ planning, optimising, hasResult, potCount, squeezeInfo, onStop }) {
  return (
    <div role="status" style={{ ...card, display: "flex", alignItems: "center", gap: 12, background: "var(--ink)", color: "var(--bisque)", borderColor: "var(--ink)" }}>
      <span aria-hidden="true" className="kl-spin" style={{ width: 18, height: 18, borderRadius: "50%", border: "2.5px solid rgba(246,239,230,0.3)", borderTopColor: "var(--ember)", flex: "none" }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 14.5, fontWeight: 600 }}>
          {planning ? (hasResult ? "Updating the plan…" : `Arranging ${plural(potCount, "pot")} on the shelves…`) : "Tightening the layout…"}
        </span>
        {optimising && (
          <span style={{ display: "block", fontSize: 12.5, opacity: 0.8, marginTop: 2 }}>
            Shelf {squeezeInfo?.shelf ?? 1}{squeezeInfo?.spacing
              ? " · giving spare room to the edge, for an even firing"
              : squeezeInfo?.gained ? ` · room found for ${plural(squeezeInfo.gained, "more pot")}` : " · nudging pots to make room for more"}
          </span>
        )}
      </span>
      {optimising && (
        <button onClick={onStop}
          style={{ flex: "none", background: "transparent", color: "var(--bisque)", border: "1.5px solid rgba(246,239,230,0.5)", borderRadius: 10, padding: "7px 10px", fontFamily: "inherit", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
          Use this plan
        </button>
      )}
    </div>
  );
}
