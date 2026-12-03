"use client";

import { useState } from "react";
import { FootprintShape } from "@/components/footprint/FootprintShape";
import { POST_SIDE, WALL_CLEAR } from "@/lib/constants";

/* ---------------- Shelf + stack drawings ---------------- */

// The 1" wall keep-out is drawn as a shaded band and each pot gets a halo of half the gap, so
// the drawing shows which space is really usable: where halos meet, pots are at the minimum gap.
export function ShelfSVG({ layer, kiln, index, gap = 0 }) {
  const W = kiln.shape === "round" ? kiln.dia : kiln.w;
  const D = kiln.shape === "round" ? kiln.dia : kiln.d;
  const s = 300 / Math.max(W, D);
  const clipId = `lowerHalf${index}`;
  // names are hidden until a pot is tapped; tapping it again or the empty shelf hides it again
  const [selected, setSelected] = useState(null);
  let picked = null;
  const drawPost = (p, i, half) => (
    <g key={(half ? "hp" : "p") + i} transform={`translate(${p.x * s} ${p.y * s}) rotate(${p.angle ?? 0})`}>
      <rect x={(-POST_SIDE / 2) * s} y={(-POST_SIDE / 2) * s} width={POST_SIDE * s} height={POST_SIDE * s}
        fill={half ? "var(--glaze)" : "var(--ink)"} opacity={0.85} rx={1.5} />
    </g>
  );
  const grp = (g, faded, pref) => g.pots.map((p, i) => {
    const key = pref + p.id;
    if (key === selected) picked = { pot: p, plc: g.placements[i] };
    return (
      <FootprintShape key={key} fp={p.footprint} plc={g.placements[i]} s={s} color={p.color} faded={faded} label={p.label} halo={gap / 2}
        selected={key === selected} onSelect={() => setSelected((cur) => (cur === key ? null : key))} />
    );
  });
  const pots = layer.kind === "split" ? (
    <>
      {grp(layer.tier1, true, "t1")}
      {grp(layer.tall, false, "tall")}
      {grp(layer.tier2, false, "t2")}
    </>
  ) : (
    grp({ pots: layer.pots, placements: layer.placements }, false, "")
  );
  return (
    <svg viewBox={`-6 -6 ${W * s + 12} ${D * s + 12}`} style={{ width: "100%", maxWidth: 340, touchAction: "manipulation" }}
      onClick={() => setSelected(null)}>
      <defs>
        <clipPath id={clipId}><rect x={-6} y={(D / 2) * s} width={W * s + 12} height={(D / 2) * s + 6} /></clipPath>
      </defs>
      {kiln.shape === "round" ? (
        <>
          <circle cx={(W * s) / 2} cy={(D * s) / 2} r={(W * s) / 2} fill="#DCCBB2" stroke="var(--ink)" strokeWidth={2.5} />
          <circle cx={(W * s) / 2} cy={(D * s) / 2} r={(W / 2 - WALL_CLEAR) * s} fill="#EFE4D3" stroke="#B9A588" strokeWidth={1} strokeDasharray="4 4" />
        </>
      ) : (
        <>
          <rect x={0} y={0} width={W * s} height={D * s} rx={6} fill="#DCCBB2" stroke="var(--ink)" strokeWidth={2.5} />
          <rect x={WALL_CLEAR * s} y={WALL_CLEAR * s} width={(W - 2 * WALL_CLEAR) * s} height={(D - 2 * WALL_CLEAR) * s} fill="#EFE4D3" stroke="#B9A588" strokeWidth={1} strokeDasharray="4 4" />
        </>
      )}
      {layer.kind === "split" && (
        <>
          {kiln.shape === "round" ? (
            <circle cx={(W * s) / 2} cy={(D * s) / 2} r={(W * s) / 2} fill="var(--glaze)" opacity={0.13} clipPath={`url(#${clipId})`} />
          ) : (
            <rect x={0} y={(D / 2) * s} width={W * s} height={(D / 2) * s} fill="var(--glaze)" opacity={0.13} />
          )}
          <line x1={0} y1={(D / 2) * s} x2={W * s} y2={(D / 2) * s} stroke="var(--glaze)" strokeWidth={2} strokeDasharray="7 5" />
          <text x={6} y={(D / 2) * s + 14} fill="var(--glaze)" fontSize={11} fontWeight={700} style={{ fontFamily: "var(--body)" }}>½ shelf — two tiers</text>
        </>
      )}
      {layer.posts.map((p, i) => drawPost(p, i, false))}
      {layer.kind === "split" && layer.halfPosts.map((p, i) => drawPost(p, i, true))}
      {pots}
      {picked && <NameCallout pot={picked.pot} x={picked.plc.x * s} y={picked.plc.y * s} maxX={W * s} maxY={D * s} />}
    </svg>
  );
}

// The tapped pot's name, in a chip just above it, kept inside the drawing.
function NameCallout({ pot, x, y, maxX, maxY }) {
  const fs = 12;
  const text = pot.h ? `${pot.label} · ${Math.round(pot.h * 10) / 10} cm tall` : pot.label;
  const w = text.length * fs * 0.58 + 16;
  const h = fs + 12;
  const cx = Math.min(Math.max(x, w / 2 - 4), maxX - w / 2 + 4);
  let top = y - h - 12;
  if (top < -4) top = y + 12;
  top = Math.min(top, maxY - h + 4);
  return (
    <g pointerEvents="none" aria-live="polite">
      <line x1={x} y1={y} x2={cx} y2={top + h / 2} stroke="var(--ink)" strokeWidth={1.5} />
      <circle cx={x} cy={y} r={3} fill="var(--ink)" />
      <rect x={cx - w / 2} y={top} width={w} height={h} rx={h / 2} fill="var(--ink)" />
      <text x={cx} y={top + h / 2} textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize={fs} fontWeight={700}
        style={{ fontFamily: "var(--body)" }}>{text}</text>
    </g>
  );
}
