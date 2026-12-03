import { card } from "@/components/ui/styles";

export function Stat({ label, value, note }) {
  return (
    <div style={{ ...card, padding: "12px 14px" }}>
      <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{label}</div>
      <div style={{ fontFamily: "var(--display)", fontSize: "clamp(24px, 6vw, 30px)", fontWeight: 700, lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      {note && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>{note}</div>}
    </div>
  );
}
