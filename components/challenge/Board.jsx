"use client";

import { useRef } from "react";
import { fpPath } from "@/components/footprint/fpPath";
import { regionPath } from "@/components/plan/regionPath";
import { POST_SIDE } from "@/lib/constants";
import { kilnGeom } from "@/lib/kilnGeometry";
import { postObstacles } from "@/lib/packing/shelfFurniture";

const outline = (fp, props) => {
  if (fp.type === "circle") return <circle r={fp.dia / 2} {...props} />;
  if (fp.type === "rect") return <rect x={-fp.w / 2} y={-fp.d / 2} width={fp.w} height={fp.d} rx={0.4} {...props} />;
  return <path d={fpPath(fp, 1)} {...props} />;
};

/* One shelf seen from above, drawn in cm. Pots can be dragged; a tap on an empty spot places the
   pot picked in the tray there. Pots that break a rule are outlined red and dashed. Pass
   `readOnly` to only draw it (the results page). */
export function Board({ kiln, items, potsById, bad, withPosts, gap, selectedId, onSelect, onTapEmpty, onMove, readOnly = false, maxHeight = "58vh" }) {
  const g = kilnGeom(kiln);
  const svgRef = useRef(null);
  const drag = useRef(null); // { id, dx, dy } while a pot is held
  const tap = useRef(null); // where a press on the empty shelf began

  const toCm = (e) => {
    const svg = svgRef.current, pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  };

  const down = (e) => {
    if (readOnly) return;
    tap.current = { ...toCm(e), cx: e.clientX, cy: e.clientY };
  };
  const potDown = (e, it) => {
    if (readOnly) return;
    e.stopPropagation();
    const p = toCm(e);
    drag.current = { id: it.id, dx: p.x - it.x, dy: p.y - it.y };
    svgRef.current.setPointerCapture?.(e.pointerId);
    onSelect(it.id);
  };
  const move = (e) => {
    if (!drag.current) return;
    const p = toCm(e);
    const x = Math.min(Math.max(p.x - drag.current.dx, 0), g.W), y = Math.min(Math.max(p.y - drag.current.dy, 0), g.D);
    onMove(drag.current.id, Math.round(x * 10) / 10, Math.round(y * 10) / 10);
  };
  const up = (e) => {
    if (drag.current) { drag.current = null; return; }
    const t = tap.current;
    tap.current = null;
    if (t && Math.hypot(e.clientX - t.cx, e.clientY - t.cy) < 10) onTapEmpty(t.x, t.y);
  };

  const posts = withPosts ? postObstacles(kiln, gap) : [];
  const stroke = 0.18;
  return (
    <svg ref={svgRef} viewBox={`-1 -1 ${g.W + 2} ${g.D + 2}`} role="img" aria-label="Shelf"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; tap.current = null; }}
      style={{ width: "100%", maxHeight, display: "block", touchAction: readOnly ? "auto" : "none", userSelect: "none", WebkitUserSelect: "none" }}>
      <path d={regionPath(g.chamber, 1)} fill="#DCCBB2" stroke="var(--ink)" strokeWidth={0.35} strokeLinejoin="round" />
      <path d={regionPath(g.shelf, 1)} fill="#E6D8C3" stroke="#B9A588" strokeWidth={0.12} />
      <path d={regionPath(g.usable, 1)} fill="#EFE4D3" stroke="#B9A588" strokeWidth={0.12} strokeDasharray="0.6 0.6" />
      {posts.map((p, i) => (
        <rect key={i} x={-POST_SIDE / 2} y={-POST_SIDE / 2} width={POST_SIDE} height={POST_SIDE} rx={0.2} fill="var(--ink)" opacity={0.85}
          transform={`translate(${p.x} ${p.y}) rotate(${p.angle ?? 0})`} />
      ))}
      {items.map((it) => {
        const pot = potsById[it.id], wrong = bad?.has(it.id), sel = it.id === selectedId;
        return (
          <g key={it.id} transform={`translate(${it.x} ${it.y})`} onPointerDown={(e) => potDown(e, it)}
            style={{ cursor: readOnly ? "default" : "grab" }} aria-label={`${pot.label} ${pot.kind}${wrong ? `: ${bad.get(it.id)}` : ""}`}>
            <g transform={`rotate(${it.rot})`}>
              {outline(pot.footprint, { fill: pot.color, stroke: pot.color, strokeWidth: gap, strokeLinejoin: "round", opacity: 0.18 })}
              {outline(pot.footprint, {
                fill: pot.color, opacity: wrong ? 0.55 : 0.88,
                stroke: wrong ? "#D21F1F" : sel ? "var(--ink)" : "#fff", strokeWidth: wrong || sel ? 0.45 : stroke,
                strokeDasharray: wrong ? "0.8 0.5" : "0",
              })}
            </g>
            <text textAnchor="middle" dominantBaseline="central" fontSize={2} fontWeight={700} fill="#fff" pointerEvents="none"
              style={{ fontFamily: "var(--body)" }}>{pot.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
