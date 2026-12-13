/* ---------------- floating bottom navigation ---------------- */
const NAV_REST = "#8A7B6C";
function NavIcon({ id, size = 24, sw = 1.25 }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: sw, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: "false" };
  if (id === "pots") return <svg {...common}><path d="M9 4.2h6c.2 1 .9 1.4 1.8 1.8 2.3 1.1 3.7 3.5 3.7 6.4 0 3.7-2.7 6.2-6 6.9v1.1h-5v-1.1c-3.3-.7-6-3.2-6-6.9 0-2.9 1.4-5.3 3.7-6.4.9-.4 1.6-.8 1.8-1.8z"/></svg>;
  if (id === "load") return <svg {...common}><path d="M3 20.5h18M3 13.5h18M3 6.5h18"/><path d="M5.5 13.5v7M18.5 13.5v7M5.5 6.5v7M18.5 6.5v7"/><path d="M9 20.5v-3.2c0-1 .8-1.8 1.8-1.8h.4c1 0 1.8.8 1.8 1.8v3.2M13.8 13.5v-2.6c0-.9.7-1.6 1.6-1.6h0c.9 0 1.6.7 1.6 1.6v2.6"/></svg>;
  if (id === "add") return <svg {...common}><path d="M12 5v14M5 12h14"/></svg>;
  if (id === "kiln") return <svg {...common}><path d="M2.5 2.5V20M2.5 2.5H20"/><path d="M2.5 5.0 h1.5M2.5 7.5 h.8M2.5 10.0 h1.5M2.5 12.5 h.8M2.5 15.0 h1.5M2.5 17.5 h.8M2.5 20.0 h1.5M5.0 2.5 v1.5M7.5 2.5 v.8M10.0 2.5 v1.5M12.5 2.5 v.8M15.0 2.5 v1.5M17.5 2.5 v.8M20.0 2.5 v1.5"/><path d="M21.04 16.43L17.03 20.44L11.37 20.44L7.36 16.43L7.36 10.77L11.37 6.76L17.03 6.76L21.04 10.77Z"/></svg>;
  if (id === "plan") return <svg {...common}><path d="M20.78 15.64L15.64 20.78L8.36 20.78L3.22 15.64L3.22 8.36L8.36 3.22L15.64 3.22L20.78 8.36Z"/><circle cx="11.53" cy="12.94" r="2.25" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.50"/><circle cx="13.35" cy="7.30" r="1.89" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.42"/><circle cx="17.01" cy="13.95" r="1.60" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.40"/><circle cx="6.66" cy="10.89" r="1.34" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.40"/><circle cx="8.79" cy="7.41" r="1.16" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.40"/><circle cx="6.37" cy="14.99" r="0.95" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.40"/><circle cx="12.73" cy="18.24" r="0.80" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.40"/><circle cx="9.63" cy="17.38" r="0.65" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.40"/><circle cx="16.47" cy="9.77" r="0.55" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.40"/><circle cx="15.47" cy="17.56" r="0.45" fill="currentColor" fillOpacity=".16" stroke="currentColor" strokeOpacity=".5" strokeWidth="0.40"/></svg>;
  if (id === "history" || id === "insights") return <svg {...common}><path d="M4 20h16"/><rect x="5.5" y="13" width="3" height="7" rx="1"/><rect x="10.5" y="9" width="3" height="11" rx="1"/><rect x="15.5" y="4.5" width="3" height="15.5" rx="1"/></svg>;
  return (
    <svg {...common}><path d="M4 8.5a2 2 0 0 1 2-2h2l1.5-2h5l1.5 2h2a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /><circle cx="12" cy="12.75" r="3.25" /></svg>
  );
}

/* Five tabs in the order of the work (Pots, Plan, Add, Load, History); the middle one is the
   raised Add button, which opens the Add sheet rather than a page. Every tab is as tall as the bar
   (68 px) and the icon + label stack sits dead centre, 12 px clear above and below. */
export function BottomNav({ tab, onTab, onAdd, potCount, firing }) {
  const tabs = [["pots", "Pots"], ["plan", "Plan"], ["add", "Add"], ["load", "Load"], ["history", "History"]];
  const btn = { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, padding: 0, background: "transparent", border: "none", cursor: "pointer", fontFamily: "var(--body)", WebkitTapHighlightColor: "transparent" };
  return (
    <nav aria-label="Main" style={{ position: "fixed", left: "max(12px, env(safe-area-inset-left, 0px))", right: "max(12px, env(safe-area-inset-right, 0px))", bottom: "calc(18px + env(safe-area-inset-bottom, 0px))", maxWidth: 520, margin: "0 auto", height: 68, display: "flex", alignItems: "stretch", padding: "0 4px", background: "#FFFFFF", borderRadius: 24, boxShadow: "0 10px 28px rgba(43,34,28,0.18), 0 0 0 1px rgba(43,34,28,0.06)", zIndex: 45 }}>
      {tabs.map(([id, label]) => {
        if (id === "add") {
          return (
            <button key={id} aria-label="Add pots" onClick={onAdd} style={{ ...btn, color: "#2B221C" }}>
              <span style={{ display: "flex", width: 60, height: 60, marginTop: -32, alignItems: "center", justifyContent: "center", borderRadius: 30, background: "#B54A24", color: "#fff", boxShadow: "0 6px 16px rgba(181,74,36,0.45), 0 0 0 4px #FFFFFF" }}>
                <NavIcon id="add" size={30} sw={2} />
              </span>
              <span style={{ fontSize: 12, lineHeight: "12px", fontWeight: 700 }}>{label}</span>
            </button>
          );
        }
        const on = tab === id;
        return (
          <button key={id} onClick={() => onTab(id)} aria-current={on ? "page" : undefined} style={{ ...btn, position: "relative", color: on ? "#2B221C" : NAV_REST }}>
            {/* the colour shape sits behind the whole icon + label; the button itself stays full bar height for tapping */}
            <span aria-hidden="true" style={{ position: "absolute", top: 6, bottom: 6, left: 2, right: 2, borderRadius: 18, background: on ? "#F1DED3" : "transparent", transition: "background 120ms" }} />
            <span style={{ position: "relative", display: "flex", width: 40, height: 28, alignItems: "center", justifyContent: "center" }}>
              <NavIcon id={id} sw={on ? 1.5 : 1.25} />
              {id === "history" && firing && <span aria-label="A firing is running" style={{ position: "absolute", top: -1, right: 4, width: 9, height: 9, borderRadius: 5, background: "#E07A2E", boxShadow: "0 0 0 2px #fff" }} />}
              {id === "pots" && potCount > 0 && (
                <span aria-label={`${potCount} pots`} style={{ position: "absolute", top: -4, right: -2, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 8, background: "#B54A24", color: "#fff", fontSize: 10, lineHeight: "16px", fontWeight: 700, textAlign: "center" }}>{potCount > 99 ? "99+" : potCount}</span>
              )}
            </span>
            <span style={{ position: "relative", fontSize: 12, lineHeight: "12px", fontWeight: on ? 700 : 500 }}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
