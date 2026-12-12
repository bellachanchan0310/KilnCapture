"use client";

/* ============================================================
   KILN LOADING PLANNER
   App shell: owns the app's state and switches between the four tabs.
   - Pots: scan or type in pots (components/pots, components/scan)
   - Kiln: the user's own kilns and shelves (components/kiln)
   - Plan: the shelf-by-shelf load plan (components/plan, lib/packing)
   - Insights: trends from logged firings (components/insights)
   ============================================================ */

import { useEffect, useMemo, useRef, useState } from "react";
import { InsightsView } from "@/components/insights/InsightsView";
import { DEFAULT_CUSTOM_KILN } from "@/components/kiln/CustomKilnForm";
import { KilnTab } from "@/components/kiln/KilnTab";
import { BottomNav } from "@/components/layout/BottomNav";
import { KilnLogo } from "@/components/layout/KilnLogo";
import { LogFiringBar } from "@/components/plan/LogFiringBar";
import { PlanTab } from "@/components/plan/PlanTab";
import { InfoModal } from "@/components/pots/InfoModal";
import { EMPTY_MANUAL_POT } from "@/components/pots/ManualPotForm";
import { PotsTab } from "@/components/pots/PotsTab";
import { ScanModal } from "@/components/scan/ScanModal";
import { FloatingAction } from "@/components/ui/FloatingAction";
import { Toast } from "@/components/ui/Toast";
import { btnGlaze } from "@/components/ui/styles";
import { useButtonHaptics } from "@/hooks/useButtonHaptics";
import { useFiringLog } from "@/hooks/useFiringLog";
import { useHapticsSetting } from "@/hooks/useHapticsSetting";
import { useLoadPlan } from "@/hooks/useLoadPlan";
import { useMyKilns } from "@/hooks/useMyKilns";
import { usePots } from "@/hooks/usePots";
import { useToast } from "@/hooks/useToast";
import { firingRecord, newestFirst, sampleFirings } from "@/lib/firings";
import { WARN_BELOW, kilnFullness } from "@/lib/fullness";
import { plural, today } from "@/lib/format";
import { layerAllPots } from "@/lib/packing/planLoad";
import { planningKiln, shelfSettings } from "@/lib/shelves";

export default function KilnLoadingPlanner() {
  const [tab, setTab] = useState("pots");
  const { toast, showToast, dismissToast } = useToast();
  useButtonHaptics();
  const [haptics, toggleHaptics] = useHapticsSetting();
  const [firingLog, setFiringLog] = useFiringLog();
  const potStore = usePots(showToast);
  const { pots, groups, labeledPots, addPot, addCopy, removeCopy, updateGroup, removeGroup } = potStore;
  const [potsPage, setPotsPage] = useState("current"); // "To fire" or "Drafts & fired"

  // scanning
  const [scanOpen, setScanOpen] = useState(false);
  const [lastScale, setLastScale] = useState(null); // for "same as last pot" sizing
  const [batchMode, setBatchMode] = useState("trace"); // photo + trace is the only capture mode
  const [pendingPhoto, setPendingPhoto] = useState(null); // photo taken from the pots page, handed to the scan window
  const [sizeLock, setSizeLock] = useState(null); // "card" | "last": sizing method carried over between pots
  const [lastHeight, setLastHeight] = useState(null); // prefill for the next pot in a batch
  const scanFileRef = useRef(null);
  const [infoGroup, setInfoGroup] = useState(null);
  // form drafts live here so they survive switching tabs
  const [showManual, setShowManual] = useState(false);
  const [manual, setManual] = useState(EMPTY_MANUAL_POT);

  // kiln: the user's own kilns (saved on this device), and the one being loaded
  const my = useMyKilns();
  const [newKiln, setNewKiln] = useState(DEFAULT_CUSTOM_KILN);
  const saveNewKiln = () => { my.addCustom({ ...newKiln, name: newKiln.name || "My kiln" }); setNewKiln(DEFAULT_CUSTOM_KILN); };
  const removeKiln = (k) => {
    const gone = my.removeKiln(k.id);
    if (gone) showToast(`Removed ${k.name}`, "Undo", () => my.restoreKiln(gone));
  };
  // the plan stands pots on the user's own shelves, when they have listed them
  const kiln = useMemo(() => (my.selected ? planningKiln(my.selected) : null), [my.selected]);
  const { shelves, halfShelves } = useMemo(() => (my.selected ? shelfSettings(my.selected) : { shelves: null, halfShelves: false }), [my.selected]);

  // plan
  const [gap, setGap] = useState(0.6);
  const [headroom, setHeadroom] = useState(1.0);
  const plan = useLoadPlan({ active: tab === "plan", labeledPots, kiln, gap, headroom, halfShelves, shelves });
  const { result, planResult, planning, optimising } = plan;
  const [loaded, setLoaded] = useState(() => new Set()); // shelves ticked off while loading
  useEffect(() => { setLoaded(new Set()); }, [planResult]); // a new plan starts loading from scratch
  const toggleLoaded = (i) => setLoaded((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; });
  const allLoaded = result && result.layers.length > 0 && loaded.size === result.layers.length;

  // firing log
  const [fireDate, setFireDate] = useState(today());
  const [fireType, setFireType] = useState("Bisque");
  const logFiring = () => {
    if (!result || !kiln) return;
    const ids = new Set(result.layers.flatMap((l) => layerAllPots(l).map((p) => p.id)));
    const record = firingRecord(result, kiln, fireDate, fireType);
    potStore.fire(ids, { id: record.id, date: fireDate, type: fireType, kiln: kiln.name });
    setFiringLog((log) => [record, ...log].sort(newestFirst));
    setPotsPage("current");
    showToast(`${fireType} firing logged: ${plural(ids.size, "pot")} moved to “Fired”`, "Undo", () => {
      potStore.unfire(record.id);
      setFiringLog((log) => log.filter((f) => f.id !== record.id));
    });
  };
  const deleteFiring = (id) => {
    const gone = firingLog.find((f) => f.id === id);
    setFiringLog((log) => log.filter((f) => f.id !== id));
    if (gone) showToast(`Deleted the firing on ${gone.date}`, "Undo", () => setFiringLog((log) => [...log, gone].sort(newestFirst)));
  };

  const infoG = groups.find((g) => g.groupId === infoGroup);

  // floating action for the current tab
  let fab = null;
  if (tab === "pots" && potsPage === "current" && pots.length > 0) fab = <button style={btnGlaze} onClick={() => setTab("kiln")}>{kiln ? "Next: check the kiln →" : "Done scanning → choose kiln"}</button>;
  else if (tab === "kiln" && kiln) fab = <button style={btnGlaze} onClick={() => setTab("plan")}>See the load plan →</button>;
  else if (tab === "plan" && result && result.layers.length > 0 && !planning && !optimising)
    fab = <LogFiringBar fireType={fireType} onFireTypeChange={setFireType} fireDate={fireDate} onFireDateChange={setFireDate} onLog={logFiring} highlighted={allLoaded} fullness={kilnFullness(result, kiln)?.fullness ?? null} warnBelow={WARN_BELOW} />;

  // the nav's Scan button: same behaviour as the big Scan button on the Pots tab
  const startScan = () => {
    setTab("pots");
    scanFileRef.current?.click();
  };

  return (
    <div style={{ minHeight: "100vh", background: "var(--bisque)", color: "var(--ink)", fontFamily: "var(--body)" }}>
      <header style={{ padding: "26px 18px 14px", maxWidth: 760, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <KilnLogo height={64} />
          <button onClick={toggleHaptics} aria-pressed={haptics} data-haptic="off" title={haptics ? "Vibration on taps: on" : "Vibration on taps: off"}
            style={{ marginLeft: "auto", alignSelf: "center", flexShrink: 0, minHeight: 36, padding: "6px 10px", borderRadius: 10, border: "1.5px solid var(--line)", background: haptics ? "#fff" : "transparent", color: haptics ? "var(--ink)" : "var(--muted)", fontFamily: "inherit", fontSize: 12.5, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
            {haptics ? "〰 Haptics on" : "Haptics off"}
          </button>
        </div>
      </header>

      <main style={{ maxWidth: 760, margin: "0 auto", padding: "6px 18px 210px" }}>
        {tab === "pots" && (
          <PotsTab
            page={potsPage} onPage={setPotsPage} archive={potStore}
            pots={pots} groups={groups}
            onScan={() => scanFileRef.current.click()}
            showManual={showManual} onToggleManual={() => setShowManual(!showManual)}
            manual={manual} onManualChange={setManual} onAddPot={addPot}
            onOpenGroup={setInfoGroup} onAddCopy={addCopy} onRemoveCopy={removeCopy}
          />
        )}
        {tab === "kiln" && (
          <KilnTab my={my} newKiln={newKiln} onNewKilnChange={setNewKiln} onSaveNewKiln={saveNewKiln} onRemoved={removeKiln} />
        )}
        {tab === "plan" && (
          <PlanTab
            kiln={kiln} potCount={pots.length} plan={plan}
            loaded={loaded} onToggleLoaded={toggleLoaded} allLoaded={allLoaded}
            gap={gap} onGapChange={setGap} headroom={headroom} onHeadroomChange={setHeadroom}
            halfShelves={halfShelves} firingLog={firingLog} onGoTab={setTab}
            onAddPots={(list) => { list.forEach(addPot); showToast(`${plural(list.length, "pot")} added to “To fire”`); setPotsPage("current"); }}
          />
        )}
        {tab === "insights" && (
          <InsightsView
            firings={firingLog}
            onLoadSample={() => setFiringLog((log) => [...log, ...sampleFirings()].sort(newestFirst))}
            onClearSample={() => setFiringLog((log) => log.filter((f) => !f.sample))}
            onDelete={deleteFiring}
            onGoPlan={() => setTab("plan")}
          />
        )}
      </main>

      {/* camera input for trace batches: lives here so the nav's Scan button works from every tab */}
      <input ref={scanFileRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => { setPendingPhoto(reader.result); setScanOpen(true); };
          reader.readAsDataURL(f);
        }} />

      <FloatingAction>{fab}</FloatingAction>
      <Toast toast={toast} onDismiss={dismissToast} />
      <BottomNav tab={tab} onTab={setTab} onScan={startScan} potCount={pots.length} />

      {scanOpen && <ScanModal
        onClose={() => { setScanOpen(false); setPendingPhoto(null); }}
        onSave={(pot) => { addPot(pot); setLastHeight(pot.h); }}
        onDiscard={(draft) => showToast("Unsaved pot discarded", "Keep it", () => { addPot(draft); setLastHeight(draft.h); })}
        potCount={pots.length} lastHeight={lastHeight}
        lastScale={lastScale} onScale={setLastScale} batchMode={batchMode} onBatchMode={setBatchMode} initialPhoto={pendingPhoto}
        sizeLock={sizeLock} onSizeLock={setSizeLock} />}
      {infoG && (
        <InfoModal
          pot={infoG.rep}
          count={infoG.members.length}
          label={infoG.base}
          onChange={(patch) => updateGroup(infoG.groupId, patch)}
          onClose={() => setInfoGroup(null)}
          onRemove={() => removeGroup(infoG)}
        />
      )}
    </div>
  );
}
