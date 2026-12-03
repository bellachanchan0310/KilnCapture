// floating action bar: sits just above the bottom nav
export function FloatingAction({ children }) {
  if (!children) return null;
  return (
    <div style={{ position: "fixed", bottom: "calc(98px + env(safe-area-inset-bottom, 0px))", left: 0, right: 0, display: "flex", justifyContent: "center", padding: "0 16px", pointerEvents: "none", zIndex: 40 }}>
      <div style={{ pointerEvents: "auto" }}>{children}</div>
    </div>
  );
}
