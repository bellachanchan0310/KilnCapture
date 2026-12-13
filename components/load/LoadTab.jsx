"use client";

import { PlanSummary } from "@/components/plan/PlanSummary";
import { ShelfStep } from "@/components/plan/ShelfStep";
import { TextLinkButton } from "@/components/ui/TextLinkButton";
import { card } from "@/components/ui/styles";
import { kilnGeom } from "@/lib/kilnGeometry";
import { layerAllPots } from "@/lib/packing/planLoad";

// Loading the kiln, shelf by shelf, bottom first.
export function LoadTab({ kiln, potCount, plan, gap, loaded, onToggleLoaded, allLoaded, onGoPlan }) {
  const { result, planning, optimising } = plan;
  if (!result || planning || !kiln) return (
    <div style={{ ...card, textAlign: "center", color: "var(--muted)", padding: "26px 18px", borderStyle: "dashed" }}>
      <div style={{ fontFamily: "var(--display)", fontSize: 19, color: "var(--ink)", marginBottom: 4 }}>Nothing to load yet</div>
      {planning || optimising ? "The plan is still being worked out." : "Make a plan first, then load the kiln here shelf by shelf."}{" "}
      <TextLinkButton onClick={onGoPlan}>Go to Plan →</TextLinkButton>
    </div>
  );
  const shelfArea = kilnGeom(kiln).shelfArea;
  const placedCount = result.layers.reduce((n, l) => n + layerAllPots(l).length, 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <PlanSummary result={result} kiln={kiln} potCount={potCount} placedCount={placedCount} loadedCount={loaded.size} allLoaded={allLoaded} />
      {result.layers.map((planned, i) => (
        <ShelfStep key={i} planned={planned} index={i} total={result.layers.length} kiln={kiln} gap={gap} headroom={result.headroom}
          shelfArea={shelfArea} isDone={loaded.has(i)} onToggle={() => onToggleLoaded(i)} />
      ))}
      <p style={{ fontSize: 12.5, color: "var(--muted)", textAlign: "center", lineHeight: 1.6, margin: 0 }}>
        Tap a pot to see its name. Turn each piece to match the drawing.
      </p>
      {allLoaded && (
        <div style={{ ...card, borderColor: "var(--glaze)", textAlign: "center" }}>
          <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700 }}>Kiln loaded 🎉</div>
          <div style={{ fontSize: 13, color: "var(--muted)" }}>Log the firing below to add today’s date to every pot’s history.</div>
        </div>
      )}
    </div>
  );
}
