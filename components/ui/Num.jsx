"use client";

import { useState } from "react";
import { inputStyle, labelStyle } from "@/components/ui/styles";

// A number box that is easy to type into on a phone: it shows the number pad, and keeps what
// is typed (an empty box, "12.", "0,5") while editing, passing on only real numbers. The box
// shows the saved value again when it loses focus.
export function Num({ label, value, onChange, step = 0.5, min = 0, suffix = "cm", width = 88 }) {
  const [draft, setDraft] = useState(null); // the text while typing; null when not editing
  return (
    <label style={labelStyle}>
      {label}
      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input type="text" inputMode="decimal" enterKeyHint="done" autoComplete="off"
          aria-label={typeof label === "string" ? label : undefined} data-step={step} data-min={min}
          value={draft ?? (value ?? "")}
          onFocus={(e) => { setDraft(value == null ? "" : String(value)); e.target.select(); }}
          onChange={(e) => {
            const text = e.target.value.replace(",", ".");
            if (!/^\d*\.?\d*$/.test(text)) return; // digits and one point only
            setDraft(text);
            const n = parseFloat(text);
            if (Number.isFinite(n) && n >= min) onChange(n);
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          style={{ ...inputStyle, width }} />
        <span style={{ fontSize: 12, textTransform: "none", letterSpacing: 0 }}>{suffix}</span>
      </span>
    </label>
  );
}
