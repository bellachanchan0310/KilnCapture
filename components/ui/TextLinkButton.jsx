// an inline button that reads like a link, e.g. "Go to Kiln →"
export function TextLinkButton({ onClick, children }) {
  return (
    <button onClick={onClick} style={{ background: "none", border: "none", color: "var(--glaze)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: "inherit" }}>
      {children}
    </button>
  );
}
