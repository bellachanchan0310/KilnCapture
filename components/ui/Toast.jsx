// toast with undo: mistakes are cheap to reverse
export function Toast({ toast, onDismiss }) {
  if (!toast) return null;
  return (
    <div role="status" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: "calc(176px + env(safe-area-inset-bottom, 0px))", zIndex: 70,
      display: "flex", alignItems: "center", gap: 14, background: "var(--ink)", color: "var(--bisque)", borderRadius: 12, padding: "10px 14px",
      boxShadow: "0 8px 24px rgba(43,34,28,0.35)", fontSize: 14, maxWidth: "calc(100% - 32px)" }}>
      <span>{toast.text}</span>
      {toast.action && (
        <button onClick={() => { toast.onAction(); onDismiss(); }} style={{ background: "none", border: "none", color: "var(--ember)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 2px" }}>
          {toast.action}
        </button>
      )}
    </div>
  );
}
