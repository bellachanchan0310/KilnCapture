import { SectionTitle } from "@/components/ui/SectionTitle";
import { btnGhost, card } from "@/components/ui/styles";
import { plural } from "@/lib/format";

// The last few real (non-sample) firings, with a way into Insights.
export function RecentFirings({ firings, onSeeAll }) {
  return (
    <div style={card}>
      <SectionTitle>Recent firings</SectionTitle>
      {firings.slice(0, 5).map((f, i, arr) => (
        <div key={f.id || i} style={{ fontSize: 13.5, padding: "6px 0", borderBottom: i < arr.length - 1 ? "1px solid var(--line)" : "none" }}>
          🔥 <b>{f.date}</b> · {f.type || "Firing"} · {f.kiln} · {plural(f.pots ?? f.count ?? 0, "pot")}
        </div>
      ))}
      <button style={{ ...btnGhost, marginTop: 10 }} onClick={onSeeAll}>See all in Insights →</button>
    </div>
  );
}
