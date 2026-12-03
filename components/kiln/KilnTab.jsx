"use client";

import { useEffect, useState } from "react";
import { CustomKilnForm } from "@/components/kiln/CustomKilnForm";
import { KilnFacts } from "@/components/kiln/KilnFacts";
import { KilnLibrary } from "@/components/kiln/KilnLibrary";
import { KilnOption } from "@/components/kiln/KilnOption";
import { ShelfInventory } from "@/components/kiln/ShelfInventory";
import { btnGhost, btnPrimary, card } from "@/components/ui/styles";

const PencilIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" />
  </svg>
);

/* The Kiln tab: only the kilns this user owns. The first visit opens the kiln library; after
   that the ✎ button adds (from the library, or by size) and removes kilns. The chosen kiln shows
   what is known about how it heats, and the shelves the user has for it. */
export function KilnTab({ my, newKiln, onNewKilnChange, onSaveNewKiln, onRemoved }) {
  const { ready, onboarded, kilns, selected } = my;
  const [library, setLibrary] = useState(false);
  const [editing, setEditing] = useState(false);
  const [addingCustom, setAddingCustom] = useState(false);

  // first visit: open the library straight away
  useEffect(() => { if (ready && !onboarded) setLibrary(true); }, [ready, onboarded]);

  const closeLibrary = () => { setLibrary(false); if (!onboarded) my.finishOnboarding(); };
  const owned = new Set(kilns.map((k) => k.libId).filter(Boolean));

  if (!ready) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ fontFamily: "var(--display)", fontSize: 21, fontWeight: 700, flex: 1 }}>My kilns</div>
        {kilns.length > 0 && (
          <button style={{ ...btnGhost, display: "flex", alignItems: "center", gap: 6, minHeight: 38, background: editing ? "var(--ink)" : "transparent", color: editing ? "var(--bisque)" : "var(--ink)" }}
            aria-pressed={editing} aria-label={editing ? "Done editing kilns" : "Edit my kilns"}
            onClick={() => { setEditing(!editing); setAddingCustom(false); }}>
            {editing ? "Done" : <><PencilIcon /> Edit</>}
          </button>
        )}
      </div>

      {kilns.length === 0 && !addingCustom && (
        <div style={{ ...card, textAlign: "center", display: "flex", flexDirection: "column", gap: 10, alignItems: "center" }}>
          <div style={{ fontSize: 14, color: "var(--muted)", lineHeight: 1.5 }}>No kilns yet. Pick yours from the library of common kilns, or add it by its size.</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            <button style={btnPrimary} onClick={() => setLibrary(true)}>Open the kiln library</button>
            <button style={btnGhost} onClick={() => setAddingCustom(true)}>Add by size</button>
          </div>
        </div>
      )}

      {kilns.map((k) => (
        <div key={k.id} style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <KilnOption kiln={k} selected={!editing && selected?.id === k.id} onSelect={() => !editing && my.selectKiln(k.id)} />
          </div>
          {editing && (
            <button onClick={() => onRemoved(k)} aria-label={`Remove ${k.name}`}
              style={{ ...btnGhost, width: 52, flexShrink: 0, display: "grid", placeItems: "center", color: "var(--clay)", borderColor: "var(--clay)", fontSize: 13, fontWeight: 700 }}>
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
            </button>
          )}
        </div>
      ))}

      {editing && !addingCustom && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button style={btnPrimary} onClick={() => setLibrary(true)}>+ Add from the library</button>
          <button style={btnGhost} onClick={() => setAddingCustom(true)}>+ Add by size</button>
        </div>
      )}
      {addingCustom && (
        <CustomKilnForm value={newKiln} onChange={onNewKilnChange}
          onSave={() => { onSaveNewKiln(); setAddingCustom(false); setEditing(false); }}
          onCancel={() => setAddingCustom(false)} />
      )}

      {selected && !editing && (
        <>
          <div style={{ ...card, padding: "12px 16px" }}>
            <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase" }}>About the {selected.name}</div>
            <KilnFacts kiln={selected} />
            {!selected.custom && <p style={{ fontSize: 12, color: "var(--muted)", margin: "8px 0 0" }}>Sizes and details are from the maker’s specs and may differ for your model year: check your manual.</p>}
          </div>
          <ShelfInventory key={selected.id} kiln={selected} shelves={selected.shelves} onChange={(shelves) => my.setShelves(selected.id, shelves)} />
        </>
      )}

      {library && (
        <KilnLibrary owned={owned} firstTime={!onboarded}
          onClose={closeLibrary}
          onAdd={(ids) => { my.addFromLibrary(ids); setLibrary(false); setEditing(false); }}
          onCustom={() => { closeLibrary(); setAddingCustom(true); }} />
      )}
    </div>
  );
}
