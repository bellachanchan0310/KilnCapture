"use client";

import { useState } from "react";
import { tipStyle } from "@/components/insights/styles";
import { useWidth } from "@/hooks/useWidth";
import { TYPE_COLOR, mean, parseDay, pct } from "@/lib/firings";
import { plural } from "@/lib/format";

// Space used per firing: one dot per firing, a rolling average line, and the period average.
export function UsageTrend({ firings }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 220, pad = { l: 38, r: 14, t: 16, b: 26 };
  const data = [...firings].sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!data.length) return null;
  const t0 = parseDay(data[0].date).getTime(), t1 = Math.max(t0 + 864e5, parseDay(data[data.length - 1].date).getTime());
  const iw = Math.max(10, W - pad.l - pad.r), ih = H - pad.t - pad.b;
  const top = Math.min(1, Math.max(0.6, Math.ceil(Math.max(...data.map((f) => f.usage)) * 10 + 1) / 10));
  const x = (f) => pad.l + ((parseDay(f.date).getTime() - t0) / (t1 - t0)) * iw;
  const y = (u) => pad.t + ih - (u / top) * ih;
  const avg = mean(data.map((f) => f.usage));
  // rolling average of the last 5 firings
  const roll = data.map((f, i) => ({ f, v: mean(data.slice(Math.max(0, i - 4), i + 1).map((g) => g.usage)) }));
  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1].filter((t) => t <= top + 1e-9);
  const months = [];
  {
    const span = Math.max(1, Math.round((t1 - t0) / (30.4 * 864e5)));
    const every = Math.max(1, Math.ceil(span / Math.max(1, Math.floor(iw / 46))));
    const d = parseDay(data[0].date); d.setDate(1); d.setMonth(d.getMonth() + 1);
    while (d.getTime() <= t1) { months.push(new Date(d)); d.setMonth(d.getMonth() + every); }
  }
  const nearest = (px) => { let best = 0, bd = Infinity; data.forEach((f, i) => { const d = Math.abs(x(f) - px); if (d < bd) { bd = d; best = i; } }); return best; };
  const onMove = (e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(nearest(e.clientX - r.left)); };
  const h = hover != null ? data[hover] : null;
  return (
    <div ref={ref} style={{ position: "relative", height: H }}>
      {W > 0 && (
        <svg width={W} height={H} style={{ display: "block", touchAction: "pan-y" }} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} role="img"
          aria-label={`Space used per firing, average ${pct(avg)}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#EDE3D4" strokeWidth="1" />
              <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{Math.round(t * 100)}%</text>
            </g>
          ))}
          {months.map((m) => {
            const px = pad.l + ((m.getTime() - t0) / (t1 - t0)) * iw;
            return <text key={m.getTime()} x={px} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{m.toLocaleDateString(undefined, { month: "short" })}</text>;
          })}
          <line x1={pad.l} x2={W - pad.r} y1={y(avg)} y2={y(avg)} stroke="var(--ink)" strokeWidth="1" strokeDasharray="4 4" opacity="0.5" />
          {data.map((f, i) => (
            <circle key={f.id} cx={x(f)} cy={y(f.usage)} r={hover === i ? 6 : 4} fill={TYPE_COLOR[f.type] || TYPE_COLOR.Other} stroke="#fff" strokeWidth="2" opacity={hover == null || hover === i ? 0.9 : 0.45} />
          ))}
          <path d={roll.map((p, i) => `${i ? "L" : "M"}${x(p.f).toFixed(1)},${y(p.v).toFixed(1)}`).join("")} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {h && <line x1={x(h)} x2={x(h)} y1={pad.t} y2={pad.t + ih} stroke="var(--ink)" strokeWidth="1" opacity="0.25" />}
        </svg>
      )}
      {h && (
        <div style={{ ...tipStyle, left: Math.min(Math.max(x(h), 80), W - 80), top: y(h.usage) }}>
          <b>{parseDay(h.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</b> · {h.type}<br />
          {h.kiln} · {plural(h.shelves, "shelf", "shelves")} · {plural(h.pots, "pot")}<br />
          {pct(h.usage)} of shelf space used
        </div>
      )}
    </div>
  );
}
