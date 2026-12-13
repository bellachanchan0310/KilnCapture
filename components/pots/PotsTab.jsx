import { PotGroupRow } from "@/components/pots/PotGroupRow";
import { PotsArchive } from "@/components/pots/PotsArchive";
import { Segmented } from "@/components/ui/Segmented";
import { btnGhost, btnPrimary, card } from "@/components/ui/styles";
import { plural } from "@/lib/format";

// This firing's pots, with the pots set aside (Drafts) and those already fired one tap away.
// Adding pots happens in the Add sheet (the centre button), not here.
export function PotsTab({ page, onPage, pots, groups, onAdd, onOpenGroup, onAddCopy, onRemoveCopy, archive }) {
  const tabs = (
    <Segmented label="Which pots" value={page} onChange={onPage}
      options={[["current", `To fire · ${pots.length}`], ["drafts", `Drafts · ${archive.drafts.length}`], ["fired", `Fired · ${archive.fired.length}`]]} />
  );
  if (page !== "current") return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {tabs}
      <PotsArchive show={page} drafts={archive.drafts} fired={archive.fired} hasCurrent={pots.length > 0}
        onOpenDraft={(id) => { archive.openDraft(id); onPage("current"); }} onDeleteDraft={archive.deleteDraft}
        onRefire={(id) => { archive.refire(id); onPage("current"); }} onForget={archive.forgetFiring} />
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {tabs}
      {pots.length === 0 ? (
        <div style={{ ...card, textAlign: "center", padding: "26px 18px", color: "var(--muted)", borderStyle: "dashed" }}>
          <div style={{ fontFamily: "var(--display)", fontSize: 19, color: "var(--ink)", marginBottom: 4 }}>No pots yet</div>
          <div style={{ marginBottom: 14 }}>Add the pots you want to fire: photograph a loaded shelf, scan one pot, or type sizes.</div>
          <button style={{ ...btnPrimary, minHeight: 48, padding: "12px 24px", fontSize: 16 }} onClick={onAdd}>+ Add pots</button>
        </div>
      ) : (
        <>
          <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase", marginTop: 4 }}>
            {plural(pots.length, "pot")}{groups.length !== pots.length ? ` · ${plural(groups.length, "design")}` : ""}
          </div>
          {groups.map((g) => (
            <PotGroupRow key={g.groupId} group={g} onOpen={() => onOpenGroup(g.groupId)} onAddCopy={() => onAddCopy(g)} onRemoveCopy={() => onRemoveCopy(g)} />
          ))}
          <div style={{ fontSize: 12.5, color: "var(--muted)", textAlign: "center" }}>Tap a pot for its details · + adds one more of the same</div>
          <button style={{ ...btnGhost, alignSelf: "center", minHeight: 44 }} onClick={() => { archive.saveDraft(); onPage("drafts"); }}>Set aside for later</button>
        </>
      )}
    </div>
  );
}
