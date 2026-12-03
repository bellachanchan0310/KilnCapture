export const btnPrimary = {
  background: "var(--clay)", color: "#fff", border: "none", padding: "11px 20px",
  borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
  boxShadow: "0 4px 0 #8f3a1c",
};
export const btnGlaze = { ...btnPrimary, background: "var(--glaze)", boxShadow: "0 4px 0 #2c4d46" };
export const btnGhost = {
  background: "transparent", color: "var(--ink)", border: "1.5px solid var(--line)",
  padding: "8px 14px", borderRadius: 10, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit",
};
export const card = { background: "#fff", border: "1.5px solid var(--line)", borderRadius: 16, padding: 16 };
export const labelStyle = { display: "flex", flexDirection: "column", gap: 4, fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted)" };
export const inputStyle = { padding: "8px 10px", border: "1.5px solid var(--line)", borderRadius: 10, background: "#fff", fontFamily: "inherit", fontSize: 15, color: "var(--ink)" };

export const stepBtn = {
  width: 40, height: 40, borderRadius: 12, border: "1.5px solid var(--line)", background: "#fff",
  fontSize: 20, lineHeight: 1, cursor: "pointer", color: "var(--ink)", fontFamily: "inherit",
};
