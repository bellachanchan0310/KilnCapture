"use client";

import { useState } from "react";
import { MonthlyFirings } from "@/components/insights/MonthlyFirings";
import { Stat } from "@/components/insights/Stat";
import { UsageTrend } from "@/components/insights/UsageTrend";
import { num, tdStyle, thStyle } from "@/components/insights/styles";
import { btnGhost, btnPrimary, card, inputStyle } from "@/components/ui/styles";
import { FIRING_TYPES, TYPE_COLOR, localDay, mean, monthKey, monthLabel, parseDay, pct, quantile } from "@/lib/firings";
import { plural } from "@/lib/format";

export function InsightsView({ firings, onLoadSample, onClearSample, onDelete, onGoPlan }) {
  const [period, setPeriod] = useState("90");
  const [typeF, setTypeF] = useState("All");
  const [kilnF, setKilnF] = useState("All");
  const [showAll, setShowAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const hasSample = firings.some((f) => f.sample);

  if (!firings.length) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ ...card, padding: 20 }}>
          <div style={{ fontFamily: "var(--display)", fontSize: 22, fontWeight: 700 }}>No firings logged yet</div>
          <p style={{ fontSize: 14.5, lineHeight: 1.55, margin: "8px 0 14px", maxWidth: 520 }}>
            Each time you press <b>Log firing</b> on the load plan, the firing is recorded here: how many shelves and pots went in,
            how much of each shelf was used, and whose pots they were. After a few firings this page shows how full your kilns go in,
            which shelves are under-used and how many firings fuller loads would save.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={btnPrimary} onClick={onLoadSample}>Explore with sample data</button>
            <button style={btnGhost} onClick={onGoPlan}>Go to the load plan</button>
          </div>
        </div>
      </div>
    );
  }

  const kilnNames = [...new Set(firings.map((f) => f.kiln))];
  const now = new Date();
  const days = period === "all" ? Infinity : Number(period);
  const since = new Date(now); since.setDate(since.getDate() - (days === Infinity ? 0 : days));
  const prevSince = new Date(since); prevSince.setDate(prevSince.getDate() - (days === Infinity ? 0 : days));
  const match = (f) => (typeF === "All" || f.type === typeF) && (kilnF === "All" || f.kiln === kilnF);
  const inRange = (f, a, b) => { const t = parseDay(f.date); return t >= a && t <= b; };
  const cur = firings.filter((f) => match(f) && (days === Infinity || inRange(f, since, now)));
  const prev = days === Infinity ? [] : firings.filter((f) => match(f) && inRange(f, prevSince, since) && parseDay(f.date) < since);

  const potsFired = cur.reduce((t, f) => t + f.pots, 0);
  const avgUsage = mean(cur.map((f) => f.usage)), prevUsage = mean(prev.map((f) => f.usage));
  const avgShelves = mean(cur.map((f) => f.shelves));
  const avgPots = mean(cur.map((f) => f.pots));
  const avgHeight = mean(cur.map((f) => f.heightUsage));
  const leftOut = cur.reduce((t, f) => t + (f.leftOut || 0), 0);
  const change = prev.length >= 2 && cur.length >= 2 ? Math.round((avgUsage - prevUsage) * 100) : null;

  // months (with empty months filled in so gaps show)
  const monthMap = new Map();
  for (const f of cur) {
    const k = monthKey(f.date);
    if (!monthMap.has(k)) monthMap.set(k, { key: k, total: 0, pots: 0, byType: {}, us: [] });
    const m = monthMap.get(k); m.total++; m.pots += f.pots; m.byType[f.type] = (m.byType[f.type] || 0) + 1; m.us.push(f.usage);
  }
  const months = [];
  if (cur.length) {
    const ks = [...monthMap.keys()].sort(), d = parseDay(ks[0] + "-01"), end = parseDay(ks[ks.length - 1] + "-01");
    while (d <= end) { const k = localDay(d).slice(0, 7); const m = monthMap.get(k) || { key: k, total: 0, pots: 0, byType: {}, us: [] }; months.push({ ...m, usage: mean(m.us) }); d.setMonth(d.getMonth() + 1); }
  }
  const busiest = months.reduce((b, m) => (!b || m.total > b.total ? m : b), null);

  // shelf position: bottom, middle shelves, top
  const pos = { Bottom: [], Middle: [], Top: [] };
  for (const f of cur) f.shelfUsage.forEach((u, i) => { const n = f.shelfUsage.length; (i === 0 ? pos.Bottom : i === n - 1 ? pos.Top : pos.Middle).push(u); });
  const posRows = Object.entries(pos).filter(([, v]) => v.length).map(([k, v]) => ({ k, v: mean(v), n: v.length }));

  // fuller loads: if every firing were as full as your fullest quarter of firings, per kiln
  let saved = 0;
  for (const k of kilnNames) {
    const fs = cur.filter((f) => f.kiln === k);
    if (fs.length < 4) continue;
    const goal = quantile(fs.map((f) => f.usage), 0.75);
    const capacity = mean(fs.map((f) => f.shelves)); // shelves per firing
    const shelfLoads = fs.reduce((t, f) => t + f.usage * f.shelves, 0); // total area fired, in "full shelves"
    saved += Math.max(0, fs.length - Math.ceil(shelfLoads / (goal * capacity)));
  }

  const byKiln = kilnNames.map((k) => {
    const fs = cur.filter((f) => f.kiln === k);
    return { k, n: fs.length, pots: mean(fs.map((f) => f.pots)), shelves: mean(fs.map((f) => f.shelves)), usage: mean(fs.map((f) => f.usage)), last: fs.length ? fs.map((f) => f.date).sort().pop() : null };
  }).filter((r) => r.n);

  const makers = {};
  for (const f of cur) for (const [n, c] of Object.entries(f.owners || {})) { if (!makers[n]) makers[n] = { pots: 0, firings: 0 }; makers[n].pots += c; makers[n].firings++; }
  const makerRows = Object.entries(makers).sort((a, b) => b[1].pots - a[1].pots);

  // plain-language findings
  const findings = [];
  if (change != null && Math.abs(change) >= 3) findings.push(`Loads are ${change > 0 ? "fuller" : "emptier"} than the previous ${period === "365" ? "year" : `${period} days`}: ${pct(avgUsage)} of shelf space used, ${change > 0 ? "up" : "down"} ${Math.abs(change)} points.`);
  const pb = posRows.find((r) => r.k === "Bottom"), pt = posRows.find((r) => r.k === "Top");
  if (pb && pt && pb.v - pt.v >= 0.08) findings.push(`The top shelf is the emptiest: ${pct(pt.v)} used on average, against ${pct(pb.v)} on the bottom shelf. Holding a few small pieces back for the top shelf, or using half shelves, would even this out.`);
  if (saved > 0) findings.push(`If every firing had been as full as your fullest quarter, ${plural(saved, "firing")} could have been skipped in this period, saving the electricity and kiln wear.`);
  if (leftOut > 0) findings.push(`${plural(leftOut, "pot")} had to wait for a later firing because they did not fit.`);
  if (busiest && busiest.total >= 3 && months.length >= 3) findings.push(`Busiest month: ${monthLabel(busiest.key, true)} with ${plural(busiest.total, "firing")}.`);

  const shown = showAll ? cur : cur.slice(0, 8);
  const copyCsv = async () => {
    const head = "date,type,kiln,shelves,pots,space_used_pct,height_used_pct,left_out";
    const rows = cur.map((f) => [f.date, f.type, `"${f.kiln.replace(/"/g, '""')}"`, f.shelves, f.pots, Math.round(f.usage * 100), Math.round(f.heightUsage * 100), f.leftOut || 0].join(","));
    try { await navigator.clipboard.writeText([head, ...rows].join("\n")); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  };
  const seg = (value, set, options) => (
    <div role="group" style={{ display: "flex", background: "#EDE1CE", borderRadius: 10, padding: 3, border: "1.5px solid var(--line)" }}>
      {options.map(([v, l]) => (
        <button key={v} onClick={() => set(v)} aria-pressed={value === v} style={{ border: "none", borderRadius: 8, padding: "7px 10px", fontFamily: "inherit", fontSize: 13, fontWeight: 600, cursor: "pointer", background: value === v ? "var(--ink)" : "transparent", color: value === v ? "var(--bisque)" : "var(--ink)", minHeight: 34 }}>{l}</button>
      ))}
    </div>
  );
  const h2 = (t, sub) => (
    <div style={{ marginBottom: 8 }}>
      <div style={{ fontFamily: "var(--display)", fontSize: 17, fontWeight: 700 }}>{t}</div>
      {sub && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{sub}</div>}
    </div>
  );
  const legend = (types) => (
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12.5, color: "var(--ink)", marginBottom: 6 }}>
      {types.map((t) => <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: TYPE_COLOR[t] }} />{t}</span>)}
    </div>
  );
  const typesPresent = FIRING_TYPES.filter((t) => cur.some((f) => f.type === t));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {hasSample && (
        <div style={{ ...card, background: "var(--warn-bg)", borderColor: "#EBC3AC", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 14px" }}>
          <span style={{ flex: 1, minWidth: 200, fontSize: 13.5 }}>Showing <b>sample firings</b> so you can explore. Your own logged firings appear alongside them.</span>
          <button style={btnGhost} onClick={onClearSample}>Remove sample data</button>
        </div>
      )}

      {/* filters, one row */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {seg(period, setPeriod, [["30", "30 days"], ["90", "90 days"], ["365", "12 months"], ["all", "All"]])}
        <select aria-label="Firing type" value={typeF} onChange={(e) => setTypeF(e.target.value)} style={{ ...inputStyle, fontSize: 14, minHeight: 40 }}>
          <option value="All">All firings</option>
          {FIRING_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        {kilnNames.length > 1 && (
          <select aria-label="Kiln" value={kilnF} onChange={(e) => setKilnF(e.target.value)} style={{ ...inputStyle, fontSize: 14, minHeight: 40 }}>
            <option value="All">All kilns</option>
            {kilnNames.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        )}
      </div>

      {!cur.length ? (
        <div style={{ ...card, fontSize: 14.5 }}>No firings match these filters. Try a longer period.</div>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
            <Stat label="Firings" value={cur.length} note={prev.length ? `${prev.length} the period before` : null} />
            <Stat label="Pots fired" value={potsFired.toLocaleString()} note={`${avgPots.toFixed(0)} per firing on average`} />
            <Stat label="Shelf space used" value={pct(avgUsage)} note={change != null ? `${change >= 0 ? "▲" : "▼"} ${Math.abs(change)} pts vs the period before` : "average across shelves"} />
            <Stat label="Shelves per firing" value={avgShelves.toFixed(1)} note={`kiln height ${pct(avgHeight)} used`} />
          </div>

          {findings.length > 0 && (
            <div style={card}>
              {h2("What stands out")}
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14.5, lineHeight: 1.55 }}>
                {findings.map((t, i) => <li key={i} style={{ marginBottom: 4 }}>{t}</li>)}
              </ul>
            </div>
          )}

          <div style={card}>
            {h2("How full each firing went in", "Shelf space covered by pots, per firing. Tap a dot for details.")}
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
              {legend(typesPresent)}
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, marginBottom: 6 }}><span style={{ width: 16, height: 2, background: "var(--ink)" }} />last 5 firings</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, marginBottom: 6 }}><span style={{ width: 16, borderTop: "1.5px dashed var(--ink)", opacity: 0.6 }} />average {pct(avgUsage)}</span>
            </div>
            <UsageTrend firings={cur} />
          </div>

          <div style={card}>
            {h2("Firings per month", "Tap a bar for the month's pots and space used.")}
            {legend(typesPresent)}
            <MonthlyFirings months={months} />
          </div>

          <div style={card}>
            {h2("Space used by shelf", "Bottom, middle and top shelves, averaged over the period.")}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {posRows.map((r) => (
                <div key={r.k} style={{ display: "grid", gridTemplateColumns: "64px minmax(0, 1fr) 44px", alignItems: "center", gap: 10, fontSize: 13.5 }}>
                  <span>{r.k}</span>
                  <div style={{ background: "#F1E8DA", borderRadius: 6, height: 14, overflow: "hidden" }} title={`${r.k}: ${pct(r.v)} over ${plural(r.n, "shelf", "shelves")}`}>
                    <div style={{ width: `${Math.round(r.v * 100)}%`, height: "100%", background: "var(--clay)", borderRadius: "0 4px 4px 0" }} />
                  </div>
                  <span style={{ ...num }}>{pct(r.v)}</span>
                </div>
              ))}
            </div>
          </div>

          {byKiln.length > 0 && (
            <div style={card}>
              {h2("By kiln")}
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr><th style={thStyle}>Kiln</th><th style={{ ...thStyle, ...num }}>Firings</th><th style={{ ...thStyle, ...num }}>Pots each</th><th style={{ ...thStyle, ...num }}>Space</th><th style={{ ...thStyle, ...num }}>Last</th></tr></thead>
                  <tbody>
                    {byKiln.map((r) => (
                      <tr key={r.k}><td style={tdStyle}>{r.k}<div style={{ fontSize: 12, color: "var(--muted)" }}>{r.shelves.toFixed(1)} shelves a firing</div></td><td style={{ ...tdStyle, ...num }}>{r.n}</td><td style={{ ...tdStyle, ...num }}>{r.pots.toFixed(0)}</td><td style={{ ...tdStyle, ...num }}>{pct(r.usage)}</td><td style={{ ...tdStyle, ...num }}>{r.last ? parseDay(r.last).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "–"}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {makerRows.length > 0 && (
            <div style={card}>
              {h2("Pots by maker", "From the owner name on each pot. Useful for firing fees.")}
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr><th style={thStyle}>Maker</th><th style={{ ...thStyle, ...num }}>Pots</th><th style={{ ...thStyle, ...num }}>Firings</th><th style={{ ...thStyle, ...num }}>Share</th></tr></thead>
                  <tbody>
                    {makerRows.slice(0, 10).map(([n, m]) => (
                      <tr key={n}><td style={tdStyle}>{n}</td><td style={{ ...tdStyle, ...num }}>{m.pots}</td><td style={{ ...tdStyle, ...num }}>{m.firings}</td><td style={{ ...tdStyle, ...num }}>{pct(m.pots / potsFired)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
              {h2("Firing log", `${plural(cur.length, "firing")} in this view`)}
              <button style={btnGhost} onClick={copyCsv}>{copied ? "✓ Copied" : "Copy as CSV"}</button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={thStyle}>Date</th><th style={thStyle}>Firing</th><th style={{ ...thStyle, ...num }}>Shelves</th><th style={{ ...thStyle, ...num }}>Pots</th><th style={{ ...thStyle, ...num }}>Space</th><th style={thStyle}><span style={{ position: "absolute", left: -9999 }}>Delete</span></th></tr></thead>
                <tbody>
                  {shown.map((f) => (
                    <tr key={f.id}>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{parseDay(f.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "2-digit" })}</td>
                      <td style={tdStyle}><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: TYPE_COLOR[f.type], marginRight: 6 }} />{f.type}<div style={{ fontSize: 12, color: "var(--muted)" }}>{f.kiln}</div></td>
                      <td style={{ ...tdStyle, ...num }}>{f.shelves}</td>
                      <td style={{ ...tdStyle, ...num }}>{f.pots}</td>
                      <td style={{ ...tdStyle, ...num }}>{pct(f.usage)}</td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <button aria-label={`Delete firing on ${f.date}`} data-haptic="warning" onClick={() => onDelete(f.id)} style={{ ...btnGhost, padding: "2px 8px", fontSize: 13, border: "none", color: "var(--muted)" }}>✕</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {cur.length > 8 && <button style={{ ...btnGhost, marginTop: 10 }} onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${cur.length}`}</button>}
          </div>
        </>
      )}
    </div>
  );
}
