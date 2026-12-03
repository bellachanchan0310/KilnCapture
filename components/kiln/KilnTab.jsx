import { CustomKilnForm } from "@/components/kiln/CustomKilnForm";
import { HalfShelvesToggle } from "@/components/kiln/HalfShelvesToggle";
import { KilnOption } from "@/components/kiln/KilnOption";
import { SelectedKilnCard } from "@/components/kiln/SelectedKilnCard";
import { btnGhost } from "@/components/ui/styles";

export function KilnTab({
  kiln, kilnId, allKilns, onSelectKiln,
  changingKiln, onChangingKiln, addingKiln, onAddingKiln, newKiln, onNewKilnChange, onSaveNewKiln,
  halfShelves, onToggleHalfShelves,
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {kiln && !changingKiln ? (
        <SelectedKilnCard kiln={kiln} onChange={() => onChangingKiln(true)} />
      ) : (
        <>
          <p style={{ color: "var(--muted)", fontSize: 13.5, margin: "2px 0 0" }}>
            Pick your kiln. Interior sizes for the listed models are approximate; check your manual or add your own.
          </p>
          {allKilns.map((k) => (
            <KilnOption key={k.id} kiln={k} selected={kilnId === k.id} onSelect={() => onSelectKiln(k.id)} />
          ))}

          {!addingKiln ? (
            <button style={btnGhost} onClick={() => onAddingKiln(true)}>+ Add my kiln model</button>
          ) : (
            <CustomKilnForm value={newKiln} onChange={onNewKilnChange} onSave={onSaveNewKiln} />
          )}
        </>
      )}

      {/* kiln furniture belongs with the kiln, not the pots */}
      <div style={{ fontSize: 12, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase", marginTop: 8 }}>Kiln furniture</div>
      <HalfShelvesToggle on={halfShelves} onToggle={onToggleHalfShelves} />
    </div>
  );
}
