"use client";

import { useState } from "react";
import { FullnessWarning } from "@/components/plan/FullnessWarning";
import { KilnViewer3D } from "@/components/plan/KilnViewer3D";
import { LeftOutNotice } from "@/components/plan/LeftOutNotice";
import { LoadingRules } from "@/components/plan/LoadingRules";
import { PlanProgress } from "@/components/plan/PlanProgress";
import { PlanSummary } from "@/components/plan/PlanSummary";
import { RecentFirings } from "@/components/plan/RecentFirings";
import { ShelfPhotoModal } from "@/components/shelfcheck/ShelfPhotoModal";
import { ShelfStep } from "@/components/plan/ShelfStep";
import { Segmented } from "@/components/ui/Segmented";
import { TextLinkButton } from "@/components/ui/TextLinkButton";
import { card } from "@/components/ui/styles";
import { kilnFullness } from "@/lib/fullness";
import { kilnGeom } from "@/lib/kilnGeometry";
import { photoSupported } from "@/lib/shelfCheck";
import { layerAllPots } from "@/lib/packing/planLoad";

export function PlanTab({
  kiln, potCount, plan, loaded, onToggleLoaded, allLoaded,
  gap, onGapChange, headroom, onHeadroomChange, halfShelves, firingLog, onGoTab, onAddPots,
}) {
  const { result, planning, optimising, squeezeInfo, stopOptimising } = plan;
  const shelfArea = kiln ? (kilnGeom(kiln).shelfArea) : 1;
  const placedCount = result ? result.layers.reduce((n, l) => n + layerAllPots(l).length, 0) : 0;
  const leftOut = result ? [...result.overflow.flatMap((l) => layerAllPots(l)), ...result.unplaceable] : [];
  const realFirings = firingLog.filter((f) => !f.sample);
  const [view, setView] = useState("2d");
  const [photoCheck, setPhotoCheck] = useState(false);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {!kiln && (
        <div style={{ ...card, textAlign: "center", color: "var(--muted)" }}>
          Choose a kiln first. <TextLinkButton onClick={() => onGoTab("kiln")}>Go to Kiln →</TextLinkButton>
        </div>
      )}
      {photoCheck && <ShelfPhotoModal kiln={kiln} gap={gap} onClose={() => setPhotoCheck(false)} onAddPots={onAddPots} />}
      {photoSupported(kiln) && (
        <button style={{ ...card, display: "flex", gap: 12, alignItems: "center", textAlign: "left", cursor: "pointer", font: "inherit", color: "inherit", padding: "12px 14px" }}
          onClick={() => setPhotoCheck(true)}>
          <span style={{ fontSize: 26 }} aria-hidden>📷</span>
          <span>
            <span style={{ display: "block", fontWeight: 700, fontSize: 15 }}>Check a loaded shelf</span>
            <span style={{ display: "block", fontSize: 13, color: "var(--muted)" }}>Photograph a shelf you’ve loaded and see how much more would fit</span>
          </span>
        </button>
      )}
      {kiln && potCount === 0 && (
        <div style={{ ...card, textAlign: "center", color: "var(--muted)" }}>
          Add some pots first. <TextLinkButton onClick={() => onGoTab("pots")}>Go to Pots →</TextLinkButton>
        </div>
      )}

      {(planning || optimising) && (
        <PlanProgress planning={planning} optimising={optimising} hasResult={!!result} potCount={potCount} squeezeInfo={squeezeInfo} onStop={stopOptimising} />
      )}
      {result && (
        <div aria-busy={planning || optimising} style={{ display: "flex", flexDirection: "column", gap: 14, opacity: planning ? 0.4 : optimising ? 0.7 : 1, transition: "opacity 0.2s", pointerEvents: planning || optimising ? "none" : undefined }}>
          {leftOut.length > 0 && <LeftOutNotice leftOut={leftOut} result={result} halfShelves={halfShelves} />}

          {!planning && <FullnessWarning info={kilnFullness(result, kiln)} />}

          <PlanSummary result={result} kiln={kiln} potCount={potCount} placedCount={placedCount} loadedCount={loaded.size} allLoaded={allLoaded} />

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700 }}>Shelves</div>
            <Segmented label="Plan view" value={view} onChange={setView} options={[["2d", "2D"], ["3d", "3D"]]} />
          </div>

          {view === "3d" ? (
            <div style={card}>
              <KilnViewer3D result={result} kiln={kiln} headroom={result.headroom} />
            </div>
          ) : (
            <>
              {/* shelves as loading steps, bottom first */}
              {result.layers.map((planned, i) => (
                <ShelfStep key={i} planned={planned} index={i} total={result.layers.length} kiln={kiln} gap={gap} headroom={result.headroom}
                  shelfArea={shelfArea} isDone={loaded.has(i)} onToggle={() => onToggleLoaded(i)} />
              ))}

              {allLoaded && (
                <div style={{ ...card, borderColor: "var(--glaze)", textAlign: "center" }}>
                  <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700 }}>Kiln loaded 🎉</div>
                  <div style={{ fontSize: 13, color: "var(--muted)" }}>Log the firing below to add today&apos;s date to every pot&apos;s history.</div>
                </div>
              )}

              <p style={{ fontSize: 12, color: "var(--muted)", textAlign: "center", lineHeight: 1.6, margin: 0 }}>
                ▪ black squares are 1″ × 1″ posts · the outline is your kiln’s own shape; inside it, the dashed line is as far as pots may go (on the shelf, 1″ from the wall) · the soft edge round each pot is half the {gap} cm gap, so pots whose edges touch are as close as allowed{halfShelves && <> · <span style={{ color: "var(--glaze)" }}>▪ teal squares hold the ½ shelf</span></>}
                {halfShelves && <><br />Split shelves: load the dashed pots first, then the ½ shelf and the pots on it.</>}
                <br />Tap a pot to see its name. Turn each piece to match the drawing.
              </p>
            </>
          )}

          <LoadingRules gap={gap} onGapChange={onGapChange} headroom={headroom} onHeadroomChange={onHeadroomChange} />

          {realFirings.length > 0 && <RecentFirings firings={realFirings} onSeeAll={() => onGoTab("insights")} />}
        </div>
      )}
    </div>
  );
}
