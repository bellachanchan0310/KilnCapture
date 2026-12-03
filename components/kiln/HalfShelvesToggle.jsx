import { Toggle } from "@/components/ui/Toggle";
import { card } from "@/components/ui/styles";

export function HalfShelvesToggle({ on, onToggle }) {
  return (
    <button onClick={onToggle} aria-pressed={on} style={{
      ...card, cursor: "pointer", fontFamily: "inherit", textAlign: "left", color: "var(--ink)",
      display: "flex", alignItems: "center", gap: 12,
      borderColor: on ? "var(--glaze)" : "var(--line)", borderWidth: on ? 2 : 1.5,
      background: on ? "#F0F5F3" : "#fff",
    }}>
      <Toggle on={on} />
      <div>
        <div style={{ fontWeight: 700, fontSize: 15 }}>I have half shelves</div>
        <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5 }}>
          Lets one half of a shelf hold tall pots while the other half stacks two tiers of short pots.
        </div>
      </div>
    </button>
  );
}
