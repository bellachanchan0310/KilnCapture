"use client";

import { useEffect, useState } from "react";
import { btnPrimary, inputStyle } from "@/components/ui/styles";
import { FIRING_TYPES } from "@/lib/firings";

// floating bar on the plan tab: pick firing type and date, then log it
// A nearly empty load asks once more before it is logged ("Fire it 40% full?").
export function LogFiringBar({ fireType, onFireTypeChange, fireDate, onFireDateChange, onLog, highlighted, fullness = null, warnBelow = 0.5 }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (!asking) return; const t = setTimeout(() => setAsking(false), 5000); return () => clearTimeout(t); }, [asking]);
  const low = fullness != null && fullness < warnBelow;
  const press = () => { if (low && !asking) { setAsking(true); return; } setAsking(false); onLog(); };
  return (
    <span style={{ display: "flex", gap: 8, alignItems: "center", background: "var(--bisque)", border: `1.5px solid ${highlighted ? "var(--clay)" : "var(--line)"}`, borderRadius: 14, padding: 6, boxShadow: "0 8px 24px rgba(43,34,28,0.25)" }}>
      <select aria-label="Firing type" value={fireType} onChange={(e) => onFireTypeChange(e.target.value)} style={{ ...inputStyle, padding: "8px 6px" }}>
        {FIRING_TYPES.map((t) => <option key={t}>{t}</option>)}
      </select>
      <input type="date" aria-label="Firing date" value={fireDate} onChange={(e) => onFireDateChange(e.target.value)} style={{ ...inputStyle, width: 140, padding: "8px" }} />
      <button style={asking ? { ...btnPrimary, background: "#8f3a1c" } : btnPrimary} onClick={press} data-haptic={asking || !low ? "success" : undefined}>
        {asking ? `Fire it ${Math.round(fullness * 100)}% full?` : "🔥 Log firing"}
      </button>
    </span>
  );
}
