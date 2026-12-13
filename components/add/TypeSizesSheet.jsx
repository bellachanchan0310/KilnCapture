"use client";

import { ManualPotForm } from "@/components/pots/ManualPotForm";
import { Sheet } from "@/components/ui/Sheet";
import { btnPrimary } from "@/components/ui/styles";
import { plural } from "@/lib/format";

// Add pots by typing their size. Each pot goes to the review list; nothing is added yet.
export function TypeSizesSheet({ value, onChange, onStage, waiting, onReview, onClose }) {
  return (
    <Sheet title="Type sizes" onClose={onClose}
      footer={<button style={{ ...btnPrimary, width: "100%", minHeight: 50, fontSize: 16, opacity: waiting ? 1 : 0.5 }} disabled={!waiting} onClick={onReview}>
        {waiting ? `Check ${plural(waiting, "pot")} →` : "Type a size to add a pot"}
      </button>}>
      <p style={{ margin: 0, fontSize: 14, color: "var(--muted)", lineHeight: 1.5 }}>Measure across the widest part and the height, in cm.</p>
      <ManualPotForm value={value} onChange={onChange} onAdd={(p) => onStage([p])} />
    </Sheet>
  );
}
