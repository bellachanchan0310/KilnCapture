import { card } from "@/components/ui/styles";
import { plural } from "@/lib/format";

const TONE = {
  warn: { bg: "var(--warn-bg)", border: "var(--clay)", bar: "var(--clay)" },
  nudge: { bg: "#FFF6E0", border: "#C9932B", bar: "#C9932B" },
  good: { bg: "#F0F5F3", border: "var(--glaze)", bar: "var(--glaze)" },
};

// "Your kiln is only 40% full": firing a half-empty kiln uses nearly a full firing's electricity.
export function FullnessWarning({ info }) {
  if (!info) return null;
  const t = TONE[info.level], p = Math.round(info.fullness * 100);
  return (
    <div role={info.level === "warn" ? "alert" : "status"} style={{ ...card, background: t.bg, borderColor: t.border, borderWidth: info.level === "good" ? 1.5 : 2 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
        <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700 }}>
          {info.level === "warn" ? `⚠ This kiln would only be ${p}% full` : info.level === "nudge" ? `Room for more: ${p}% full` : `Well loaded: ${p}% full`}
        </div>
      </div>
      <div style={{ height: 10, borderRadius: 5, background: "rgba(43,34,28,0.1)", overflow: "hidden", margin: "8px 0" }}
        role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} aria-label="Kiln fullness">
        <div style={{ width: `${p}%`, height: "100%", background: t.bar }} />
      </div>
      {info.level !== "good" ? (
        <div style={{ fontSize: 13, lineHeight: 1.55 }}>
          A kiln uses nearly the same electricity firing a half-empty load as a full one.
          {info.morePots > 0 && <> Roughly <b>{plural(info.morePots, "more pot")}</b> this size would still fit.</>}
          {" "}{info.level === "warn" ? "If you can, wait until you have more pots, or share the firing with someone else’s work." : "Worth filling the gaps before you fire."}
        </div>
      ) : (
        <div style={{ fontSize: 13, color: "var(--muted)" }}>Good use of the firing’s energy.</div>
      )}
    </div>
  );
}
