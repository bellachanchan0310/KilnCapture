"use client";

import { useState } from "react";
import { tipStyle } from "@/components/insights/styles";
import { useWidth } from "@/hooks/useWidth";
import { FIRING_TYPES, TYPE_COLOR, monthLabel, pct } from "@/lib/firings";
import { plural } from "@/lib/format";

// Firings per month, split by firing type (stacked bars with a 2px gap between parts).
export function MonthlyFirings({ months }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 200, pad = { l: 28, r: 8, t: 14, b: 26 };
  if (!months.length) return null;
  const iw = Math.max(10, W - pad.l - pad.r), ih = H - pad.t - pad.b;
  const max = Math.max(2, ...months.map((m) => m.total));
  const step = max <= 6 ? 1 : max <= 12 ? 2 : 5;
  const top = Math.ceil(max / step) * step;
  const slot = iw / months.length, bw = Math.max(6, Math.min(34, slot * 0.62));
  const y = (v) => pad.t + ih - (v / top) * ih;
  const every = Math.ceil(months.length / Math.max(1, Math.floor(iw / 44)));
  const h = hover != null ? months[hover] : null;
  return (
    <div ref={ref} style={{ position: "relative", height: H }}>
      {W > 0 && (
        <svg width={W} height={H} style={{ display: "block" }} role="img" aria-label="Firings per month by type" onPointerLeave={() => setHover(null)}>
          {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#EDE3D4" strokeWidth="1" />
              <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{t}</text>
            </g>
          ))}
          {months.map((m, i) => {
            const cx = pad.l + slot * (i + 0.5);
            let acc = 0;
            const parts = FIRING_TYPES.filter((t) => m.byType[t]).map((t) => {
              const y0 = y(acc), y1 = y(acc + m.byType[t]); acc += m.byType[t];
              return { t, y: y1, hgt: Math.max(0, y0 - y1 - (acc > m.byType[t] ? 2 : 0)) };
            });
            return (
              <g key={m.key} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} opacity={hover == null || hover === i ? 1 : 0.55}>
                <rect x={pad.l + slot * i} y={pad.t} width={slot} height={ih} fill="transparent" />
                {parts.map((p, k) => <rect key={p.t} x={cx - bw / 2} y={p.y} width={bw} height={p.hgt} rx={k === parts.length - 1 ? 4 : 0} fill={TYPE_COLOR[p.t]} />)}
                {i % every === 0 && <text x={cx} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{monthLabel(m.key)}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {h && (
        <div style={{ ...tipStyle, left: Math.min(Math.max(pad.l + slot * (hover + 0.5), 80), W - 80), top: y(h.total) }}>
          <b>{monthLabel(h.key, true)}</b><br />
          {FIRING_TYPES.filter((t) => h.byType[t]).map((t) => `${h.byType[t]} ${t.toLowerCase()}`).join(" · ")}<br />
          {plural(h.pots, "pot")} · {pct(h.usage)} space used
        </div>
      )}
    </div>
  );
}
