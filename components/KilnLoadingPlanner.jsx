"use client";

/* ============================================================
   KILN LOADING PLANNER
   App shell: owns the app's state and follows the order of the work.
   - Add (centre button): every way of getting pots in, ending on one review screen (components/add)
   - Pots: this firing's pots, with Drafts and Fired (components/pots)
   - Plan: the load plan (components/plan, lib/packing)
   - Load: loading the kiln shelf by shelf, then logging the firing (components/load)
   - History: past firings and trends (components/insights)
   The kiln is chosen from the chip in the header (components/kiln).
   ============================================================ */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddSheet } from "@/components/add/AddSheet";
import { ReviewSheet } from "@/components/add/ReviewSheet";
import { TypeSizesSheet } from "@/components/add/TypeSizesSheet";
import { LoadTab } from "@/components/load/LoadTab";
import { ShelfPhotoModal } from "@/components/shelfcheck/ShelfPhotoModal";
import { Sheet } from "@/components/ui/Sheet";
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
import { removeStaged, stage, stagedCount, updateStaged } from "@/lib/staging";
import { photoSupported } from "@/lib/shelfCheck";
import { WARN_BELOW, kilnFullness } from "@/lib/fullness";
import { plural, today } from "@/lib/format";
import { layerAllPots } from "@/lib/packing/planLoad";
import { planningKiln, shelfSettings } from "@/lib/shelves";

const METHOD_KEY = "kiln-loader:add-method";

export default function KilnLoadingPlanner() {
  const [tab, setTab] = useState("pots");
  const { toast, showToast, dismissToast } = useToast();
  useButtonHaptics();
  const [haptics, toggleHaptics] = useHapticsSetting();
  const [firingLog, setFiringLog] = useFiringLog();
  const potStore = usePots(showToast);
  const { pots, groups, labeledPots, addCopy, removeCopy, updateGroup, removeGroup } = potStore;
  const [potsPage, setPotsPage] = useState("current"); // "current" (To fire) | "drafts" | "fired"

  // adding pots: the Add sheet picks a method; every method puts pots on the review list first
  const [addOpen, setAddOpen] = useState(false);
  const [addNote, setAddNote] = useState(null); // a line at the top of the Add sheet, e.g. after setup
  const [flow, setFlow] = useState(null); // "shelf" | "type" while that method's screen is open
  const [staged, setStaged] = useState([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewNote, setReviewNote] = useState(null);
  const [lastMethod, setLastMethod] = useState(null);
  useEffect(() => { try { setLastMethod(localStorage.getItem(METHOD_KEY)); } catch { /* no storage */ } }, []);
  const rememberMethod = (m) => { setLastMethod(m); try { localStorage.setItem(METHOD_KEY, m); } catch { /* no storage */ } };
  const stagePots = useCallback((list, from) => setStaged((st) => stage(st, list, from)), []);
  const openAdd = (note = null) => { setAddNote(note); setAddOpen(true); };
  const openReview = (note = null) => { setReviewNote(note); setReviewOpen(true); };

  // scanning
  const [scanOpen, setScanOpen] = useState(false);
  const [lastScale, setLastScale] = useState(null); // for "same as last pot" sizing
  const [batchMode, setBatchMode] = useState("trace"); // photo + trace is the only capture mode
  const [pendingPhoto, setPendingPhoto] = useState(null); // photo taken from the pots page, handed to the scan window
  const [sizeLock, setSizeLock] = useState(null); // "card" | "last": sizing method carried over between pots
  const [lastHeight, setLastHeight] = useState(null); // prefill for the next pot in a batch
  const scanFileRef = useRef(null);
  const [infoGroup, setInfoGroup] = useState(null);
  // form draft lives here so it survives closing the sheet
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
  const plan = useLoadPlan({ active: tab === "plan" || tab === "load", labeledPots, kiln, gap, headroom, halfShelves, shelves });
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

  // adding the reviewed pots
  const addStaged = () => {
    const n = stagedCount(staged);
    potStore.addBatch(staged);
    setStaged([]); setReviewOpen(false);
    setTab("pots"); setPotsPage("current");
    showToast(`${plural(n, "pot")} added to “To fire”`);
  };
  const pickMethod = (m) => {
    rememberMethod(m); setAddOpen(false);
    if (m === "scan") scanFileRef.current?.click(); // straight to the camera
    else setFlow(m);
  };
  const [kilnOpen, setKilnOpen] = useState(false);

  // the floating button always points to the next step: Add pots, See plan, Start loading, log the firing
  let fab = null;
  const planReady = result && result.layers.length > 0 && !planning;
  if (tab === "pots" && potsPage === "current" && pots.length > 0)
    fab = kiln ? <button style={btnGlaze} onClick={() => setTab("plan")}>See plan →</button> : <button style={btnGlaze} onClick={() => setKilnOpen(true)}>Choose your kiln →</button>;
  else if (tab === "plan" && planReady) fab = <button style={btnGlaze} onClick={() => { if (optimising) plan.stopOptimising(); setTab("load"); }}>Start loading →</button>;
  else if (tab === "plan" && kiln && pots.length === 0) fab = <button style={btnGlaze} onClick={() => openAdd()}>+ Add pots</button>;
  else if (tab === "load" && planReady && !optimising)
    fab = <LogFiringBar fireType={fireType} onFireTypeChange={setFireType} fireDate={fireDate} onFireDateChange={setFireDate} onLog={logFiring} highlighted={allLoaded} fullness={kilnFullness(result, kiln)?.fullness ?? null} warnBelow={WARN_BELOW} />;


  return (
    <div style={{ minHeight: "100vh", background: "var(--bisque)", color: "var(--ink)", fontFamily: "var(--body)" }}>
      <header style={{ padding: "26px 18px 14px", maxWidth: 760, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <KilnLogo height={64} />
          <button onClick={() => setKilnOpen(true)} aria-label={kiln ? `Kiln: ${kiln.name}. Change kiln` : "Choose your kiln"}
            style={{ alignSelf: "center", minHeight: 44, maxWidth: 150, padding: "6px 12px", borderRadius: 22, border: `1.5px solid ${kiln ? "var(--line)" : "var(--clay)"}`, background: "#fff", color: "var(--ink)", fontFamily: "inherit", fontSize: 13.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {kiln ? `${my.selected.model || kiln.name} ▾` : "Choose kiln ▾"}
          </button>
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
            pots={pots} groups={groups} onAdd={() => openAdd()}
            onOpenGroup={setInfoGroup} onAddCopy={addCopy} onRemoveCopy={removeCopy}
          />
        )}
        {tab === "plan" && (
          <PlanTab
            kiln={kiln} potCount={pots.length} plan={plan}
            gap={gap} onGapChange={setGap} headroom={headroom} onHeadroomChange={setHeadroom}
            halfShelves={halfShelves} onOpenKiln={() => setKilnOpen(true)} onAdd={() => openAdd()}
          />
        )}
        {tab === "load" && (
          <LoadTab kiln={kiln} potCount={pots.length} plan={plan} gap={gap}
            loaded={loaded} onToggleLoaded={toggleLoaded} allLoaded={allLoaded} onGoPlan={() => setTab("plan")} />
        )}
        {tab === "history" && (
          <InsightsView
            firings={firingLog}
            onLoadSample={() => setFiringLog((log) => [...log, ...sampleFirings()].sort(newestFirst))}
            onClearSample={() => setFiringLog((log) => log.filter((f) => !f.sample))}
            onDelete={deleteFiring}
            onGoPlan={() => setTab("plan")}
            onChallenge={() => { window.location.href = "/challenge"; }}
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
      <BottomNav tab={tab} onTab={setTab} onAdd={() => openAdd()} potCount={pots.length} />

      {addOpen && <AddSheet onClose={() => setAddOpen(false)} onPick={pickMethod} lastUsed={lastMethod} note={addNote}
        waiting={stagedCount(staged)} onReview={() => { setAddOpen(false); openReview(); }}
        shelfNote={!kiln ? "Choose your kiln first: the shelf photo is matched to its shape." : !photoSupported(kiln) ? "Not yet for square or rectangular kilns." : null} />}
      {flow === "type" && <TypeSizesSheet value={manual} onChange={setManual} onStage={(list) => stagePots(list, "type")}
        waiting={stagedCount(staged)} onReview={() => { setFlow(null); openReview(); }} onClose={() => setFlow(null)} />}
      {flow === "shelf" && kiln && <ShelfPhotoModal kiln={kiln} gap={gap} onClose={() => setFlow(null)}
        onAddPots={(list) => { stagePots(list, "shelf"); setFlow(null); openReview(`We found ${plural(list.length, "pot")} on your shelf. Check them and add.`); }} />}
      {reviewOpen && <ReviewSheet staged={staged} headline={reviewNote}
        onChange={(id, patch) => setStaged((st) => updateStaged(st, id, patch))}
        onRemove={(id) => setStaged((st) => removeStaged(st, id))}
        onAdd={addStaged} onClose={() => setReviewOpen(false)}
        onAddMore={() => { setReviewOpen(false); openAdd(); }}
        onDiscard={() => { const gone = staged; setStaged([]); setReviewOpen(false); showToast(`Discarded ${plural(stagedCount(gone), "pot")}`, "Undo", () => { setStaged(gone); setReviewOpen(true); }); }} />}
      {kilnOpen && (
        <Sheet title="Your kiln" onClose={() => setKilnOpen(false)}>
          <KilnTab my={my} newKiln={newKiln} onNewKilnChange={setNewKiln} onSaveNewKiln={saveNewKiln} onRemoved={removeKiln} />
        </Sheet>
      )}

      {scanOpen && <ScanModal
        onClose={() => { setScanOpen(false); setPendingPhoto(null); if (staged.length) openReview(); }}
        onSave={(pot) => { stagePots([pot], "scan"); setLastHeight(pot.h); }}
        onDiscard={(draft) => showToast("Unsaved pot discarded", "Keep it", () => { stagePots([draft], "scan"); setLastHeight(draft.h); openReview(); })}
        potCount={stagedCount(staged)} lastHeight={lastHeight}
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
