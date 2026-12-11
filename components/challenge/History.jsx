import { card } from "@/components/ui/styles";

const secs = (ms) => (ms < 10000 ? `${(ms / 1000).toFixed(2)} s` : ms < 120000 ? `${(ms / 1000).toFixed(0)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);
export { secs };

// Every game played on this device: person against algorithm.
export function History({ history }) {
  if (!history.length) return null;
  const wins = history.filter((g) => g.human.fired > g.algo.fired || (g.human.fired === g.algo.fired && g.human.shelves < g.algo.shelves)).length;
  const th = { textAlign: "left", padding: "6px 8px", fontSize: 11, letterSpacing: "0.05em", textTransform: "uppercase", color: "var(--muted)", fontWeight: 600, whiteSpace: "nowrap" };
  const td = { padding: "6px 8px", fontSize: 13, borderTop: "1px solid var(--line)", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
  return (
    <div style={card}>
      <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700 }}>Games on this device</div>
      <div style={{ fontSize: 13, color: "var(--muted)", margin: "2px 0 8px" }}>People beat the algorithm in {wins} of {history.length} games (more pots fired, or as many on fewer shelves).</div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead><tr><th style={th}>Date</th><th style={th}>Player</th><th style={th}>Kiln · pots</th><th style={th}>Fired (person / algo)</th><th style={th}>Shelves</th><th style={th}>Time (person / algo)</th></tr></thead>
          <tbody>
            {history.slice(0, 30).map((g) => (
              <tr key={g.id}>
                <td style={td}>{g.date}</td>
                <td style={td}>{g.player}</td>
                <td style={td}>{g.kiln} · {g.count}</td>
                <td style={{ ...td, fontWeight: 700, color: g.human.fired > g.algo.fired ? "var(--glaze)" : g.human.fired < g.algo.fired ? "var(--clay)" : "var(--ink)" }}>{g.human.fired} / {g.algo.fired}</td>
                <td style={td}>{g.human.shelves} / {g.algo.shelves}</td>
                <td style={td}>{secs(g.human.ms)} / {secs(g.algo.ms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
