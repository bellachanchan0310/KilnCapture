import { ManualPotForm } from "@/components/pots/ManualPotForm";
import { PotGroupRow } from "@/components/pots/PotGroupRow";
import { PotsArchive } from "@/components/pots/PotsArchive";
import { Segmented } from "@/components/ui/Segmented";
import { btnGhost, btnPrimary, card } from "@/components/ui/styles";
import { plural } from "@/lib/format";

// Two pages: "To fire" records the pots for the next firing; "Drafts & fired" keeps sets put
// aside and what went into each firing.
export function PotsTab({ page, onPage, pots, groups, onScan, showManual, onToggleManual, manual, onManualChange, onAddPot, onOpenGroup, onAddCopy, onRemoveCopy, archive }) {
  const tabs = (
    <Segmented label="Pots pages" value={page} onChange={onPage}
      options={[["current", `To fire · ${pots.length}`], ["archive", `Drafts & fired · ${archive.drafts.length + archive.fired.length}`]]} />
  );
  if (page === "archive") return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {tabs}
      <PotsArchive drafts={archive.drafts} fired={archive.fired} hasCurrent={pots.length > 0}
        onOpenDraft={(id) => { archive.openDraft(id); onPage("current"); }} onDeleteDraft={archive.deleteDraft}
        onRefire={(id) => { archive.refire(id); onPage("current"); }} onForget={archive.forgetFiring} />
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {tabs}
      <div>
        <button style={{ ...btnPrimary, width: "100%", padding: "15px 20px", fontSize: 16 }} onClick={onScan}>
          {pots.length > 0 ? "📷 Photograph the next pot" : "📷 Scan a pot"}
        </button>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 7, fontSize: 12, color: "var(--muted)", flexWrap: "wrap" }}>
          <button onClick={onToggleManual} aria-expanded={showManual}
            style={{ background: "none", border: "none", padding: "6px 0", color: "var(--glaze)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 13 }}>
            {showManual ? "− Hide size form" : "+ Add by size instead"}
          </button>
        </div>
      </div>

      {/* manual add: collapsed by default, most pots come from scanning */}
      {showManual && <ManualPotForm value={manual} onChange={onManualChange} onAdd={onAddPot} />}

      {/* pot list */}
      {pots.length === 0 ? (
        <div style={{ ...card, textAlign: "center", padding: "26px 18px", color: "var(--muted)", borderStyle: "dashed" }}>
          <div style={{ fontFamily: "var(--display)", fontSize: 18, color: "var(--ink)", marginBottom: 4 }}>No pots yet</div>
          Scan your first piece. Each pot keeps its real top-down shape, so figure-8s and slab boxes pack as themselves.
        </div>
      ) : (
        <>
          <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase", marginTop: 4 }}>
            {plural(pots.length, "pot")}{groups.length !== pots.length ? ` · ${plural(groups.length, "design")}` : ""}
          </div>
          {groups.map((g) => (
            <PotGroupRow key={g.groupId} group={g} onOpen={() => onOpenGroup(g.groupId)} onAddCopy={() => onAddCopy(g)} onRemoveCopy={() => onRemoveCopy(g)} />
          ))}
          <div style={{ fontSize: 12, color: "var(--muted)", textAlign: "center" }}>Tap a pot for its details · + adds an identical piece</div>
          <button style={{ ...btnGhost, alignSelf: "center" }} onClick={() => { archive.saveDraft(); onPage("archive"); }}>Save as draft and start a new set</button>
        </>
      )}
    </div>
  );
}
