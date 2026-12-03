"use client";

import { useRef, useState } from "react";

/* ---------------- Measure surface (image + line drag / freehand trace) ---------------- */

export function MeasureSurface({ img, mode, lines = [], onLine, onTrace, onTap, busy, contourNorm, overlay, lineColors = ["#3E6B62", "#C4552D", "#8A5A83"] }) {
  const boxRef = useRef(null);
  const [drag, setDrag] = useState(null);
  const [trace, setTrace] = useState([]);
  const rel = (e) => {
    const r = boxRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, bw: r.width, bh: r.height };
  };
  const down = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = rel(e);
    if (mode === "line") setDrag({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
    else setTrace([{ x: p.x, y: p.y }]);
  };
  const move = (e) => {
    if (mode === "line" && drag) { const p = rel(e); setDrag((d) => ({ ...d, x2: p.x, y2: p.y })); }
    else if (mode === "trace" && trace.length) {
      const p = rel(e);
      const last = trace[trace.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 4) setTrace((t) => [...t, { x: p.x, y: p.y }]);
    }
  };
  const up = (e) => {
    const p = rel(e);
    if (mode === "line" && drag) {
      if (Math.hypot(drag.x2 - drag.x1, drag.y2 - drag.y1) > 8) onLine(drag, { w: p.bw, h: p.bh });
      setDrag(null);
    } else if (mode === "trace" && trace.length > 8) {
      onTrace(trace, { w: p.bw, h: p.bh });
      setTrace([]);
    } else {
      // a tap rather than a drawing: hand it to the AI outliner
      if (mode === "trace" && onTap && trace.length > 0 && trace.length <= 3) onTap(trace[0], { w: p.bw, h: p.bh });
      setTrace([]);
    }
  };
  const box = boxRef.current?.getBoundingClientRect();
  return (
    <div ref={boxRef} onPointerDown={down} onPointerMove={move} onPointerUp={up}
      style={{ position: "relative", touchAction: "none", cursor: "crosshair", borderRadius: 14, overflow: "hidden", border: "1.5px solid var(--line)" }}>
      <img src={img} alt="" style={{ width: "100%", display: "block", userSelect: "none", pointerEvents: "none", opacity: busy ? 0.75 : 1, transition: "opacity 0.2s" }} />
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
        {contourNorm && box && (
          <polygon points={contourNorm.map((p) => `${p.x * box.width},${p.y * box.height}`).join(" ")}
            fill="rgba(62,107,98,0.25)" stroke="#3E6B62" strokeWidth={2.5} />
        )}
        {[...lines, ...(drag ? [drag] : [])].map((l, i) => (
          <g key={i}>
            <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={lineColors[i % lineColors.length]} strokeWidth={4} strokeLinecap="round" />
            <circle cx={l.x1} cy={l.y1} r={5} fill={lineColors[i % lineColors.length]} />
            <circle cx={l.x2} cy={l.y2} r={5} fill={lineColors[i % lineColors.length]} />
          </g>
        ))}
        {trace.length > 1 && <polyline points={trace.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#C4552D" strokeWidth={3} />}
      </svg>
      {/* ink-to-shape result: faint original stroke under the refined shape (normalised 0-1 coords) */}
      {overlay && trace.length === 0 && (
        <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} viewBox="0 0 1 1" preserveAspectRatio="none">
          {overlay.raw && (
            <polygon points={overlay.raw.map((p) => `${p.x},${p.y}`).join(" ")} fill="none"
              stroke="#C4552D" strokeWidth={2} strokeDasharray="4 4" opacity={0.7} vectorEffect="non-scaling-stroke" />
          )}
          <polygon points={overlay.shape.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgba(62,107,98,0.28)"
            stroke="#3E6B62" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
    </div>
  );
}
