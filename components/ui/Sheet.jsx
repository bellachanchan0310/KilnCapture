"use client";

import { useEffect } from "react";
import { btnGhost } from "@/components/ui/styles";

// A sheet that rises from the bottom of the screen, above the nav. Escape or the backdrop closes it.
export function Sheet({ title, onClose, children, footer, label }) {
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={label || title}
      style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", alignItems: "flex-end", justifyContent: "center", background: "rgba(30,22,16,0.5)", backdropFilter: "blur(2px)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ background: "var(--bisque)", width: "min(620px, 100%)", maxHeight: "92vh", display: "flex", flexDirection: "column", borderRadius: "22px 22px 0 0", border: "1.5px solid var(--line)", borderBottom: "none", boxShadow: "0 -20px 50px rgba(43,34,28,0.3)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px 8px" }}>
          <h2 style={{ fontFamily: "var(--display)", fontSize: 22, margin: 0, flex: 1 }}>{title}</h2>
          <button onClick={onClose} style={{ ...btnGhost, minHeight: 44 }}>Close</button>
        </div>
        <div style={{ overflowY: "auto", padding: "4px 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>{children}</div>
        {footer && <div style={{ padding: "10px 18px calc(14px + env(safe-area-inset-bottom, 0px))", borderTop: "1.5px solid var(--line)", background: "var(--bisque)" }}>{footer}</div>}
        {!footer && <div style={{ height: "env(safe-area-inset-bottom, 0px)" }} />}
      </div>
    </div>
  );
}
