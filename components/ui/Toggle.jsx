export function Toggle({ on }) {
  return (
    <span style={{ width: 46, height: 26, borderRadius: 13, flexShrink: 0, position: "relative", background: on ? "var(--glaze)" : "#D8C9B2", transition: "background 0.15s", display: "inline-block" }}>
      <span style={{ position: "absolute", top: 3, left: on ? 23 : 3, width: 20, height: 20, borderRadius: "50%", background: "#fff", transition: "left 0.15s", boxShadow: "0 1px 3px rgba(0,0,0,0.3)" }} />
    </span>
  );
}
