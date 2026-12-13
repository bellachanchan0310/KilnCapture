import { StackSVG } from "@/components/plan/StackSVG";
import { card } from "@/components/ui/styles";
import { plural } from "@/lib/format";

// summary; with loadedCount it also shows loading progress (goal gradient, on the Load tab)
export function PlanSummary({ result, kiln, potCount, placedCount, loadedCount, allLoaded }) {
  const splitCount = result.layers.filter((l) => l.kind === "split").length;
  return (
    <div style={{ ...card, background: "var(--ink)", color: "var(--bisque)", display: "flex", gap: 20, flexWrap: "wrap", alignItems: "center" }}>
      <StackSVG result={result} kiln={kiln} />
      <div style={{ flex: 1, minWidth: 190 }}>
        <div style={{ fontFamily: "var(--display)", fontSize: 22, fontWeight: 700 }}>{kiln.name}</div>
        <div style={{ fontSize: 14, opacity: 0.9, lineHeight: 1.7, fontVariantNumeric: "tabular-nums" }}>
          <b>{placedCount}</b> of {plural(potCount, "pot")} placed on <b>{plural(result.layers.length, "shelf", "shelves")}</b>
          {splitCount > 0 && <> ({splitCount} split)</>}<br />
          Height used: <b>{result.usedHeight.toFixed(1)}</b> of {kiln.height} cm
        </div>
        {loadedCount != null && <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12.5, opacity: 0.85, marginBottom: 5 }}>
            {allLoaded ? "All shelves loaded" : `Loading: ${loadedCount} of ${plural(result.layers.length, "shelf", "shelves")} done`}
          </div>
          <div style={{ height: 8, borderRadius: 4, background: "rgba(246,239,230,0.2)", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${(loadedCount / result.layers.length) * 100}%`, background: "var(--ember)", transition: "width 0.3s" }} />
          </div>
        </div>}
      </div>
    </div>
  );
}
