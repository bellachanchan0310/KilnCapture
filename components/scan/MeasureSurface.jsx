"use client";

import { useRef, useState } from "react";

/* ---------------- Measure surface (image + line drag / freehand trace) ---------------- */

// mode: "line" (drag a measuring line), "trace" (draw around the pot, or tap it for the AI) or
// "view" (look only). `locked` (trace mode): an outline is already there, so taps and strokes do
// nothing and only a double-tap (onDoubleTap) counts — an accidental touch can't lose the shape.
// `overlay.measure`: a dimension line { a, b, label } in 0-1 coordinates, drawn ruler-style.
export function MeasureSurface({ img, mode, lines = [], onLine, onTrace, onTap, onDoubleTap, locked = false, busy, contourNorm, overlay, lineColors = ["#3E6B62", "#C4552D", "#8A5A83"] }) {
  const boxRef = useRef(null);
  const [drag, setDrag] = useState(null);
  const [trace, setTrace] = useState([]);
  const lockedTouch = useRef(null); // { x, y, moved } for the current touch while locked
  const lastTap = useRef(null); // { x, y, t } of the previous tap while locked
  const rel = (e) => {
    const r = boxRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, bw: r.width, bh: r.height };
  };
  const down = (e) => {
    if (mode === "view") return;
    const p = rel(e);
    // locked: just note the touch (no capture, so a swipe scrolls the page as usual)
    if (mode === "trace" && locked) { lockedTouch.current = { x: p.x, y: p.y, moved: false }; return; }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (mode === "line") setDrag({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
    else setTrace([{ x: p.x, y: p.y }]);
  };
  const move = (e) => {
    if (mode === "trace" && locked) {
      const p = rel(e), s = lockedTouch.current;
      if (s && Math.hypot(p.x - s.x, p.y - s.y) > 10) s.moved = true;
      return;
    }
    if (mode === "line" && drag) { const p = rel(e); setDrag((d) => ({ ...d, x2: p.x, y2: p.y })); }
    else if (mode === "trace" && trace.length) {
      const p = rel(e);
      const last = trace[trace.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 4) setTrace((t) => [...t, { x: p.x, y: p.y }]);
    }
  };
  const up = (e) => {
    if (mode === "view") return;
    const p = rel(e);
    if (mode === "trace" && locked) {
      const s = lockedTouch.current;
      lockedTouch.current = null;
      if (!s || s.moved) { lastTap.current = null; return; }
      const now = performance.now(), prev = lastTap.current;
      if (prev && now - prev.t < 400 && Math.hypot(p.x - prev.x, p.y - prev.y) < 40) {
        lastTap.current = null;
        onDoubleTap?.();
      } else lastTap.current = { x: p.x, y: p.y, t: now };
      return;
    }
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
      onPointerCancel={() => { lockedTouch.current = null; lastTap.current = null; setDrag(null); setTrace([]); }}
      // drawing needs every touch; a locked outline or a picture only to look at lets the page
      // scroll under the finger (double-tap still works: "pan-y" leaves taps to the page)
      style={{ position: "relative", touchAction: mode === "view" || (mode === "trace" && locked) ? "pan-y" : "none", cursor: mode === "view" ? "default" : locked ? "pointer" : "crosshair", userSelect: "none", WebkitUserSelect: "none", borderRadius: 14, overflow: "hidden", border: "1.5px solid var(--line)" }}>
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
          {overlay.measure && <DimensionLine {...overlay.measure} />}
        </svg>
      )}
      {overlay?.measure?.label && trace.length === 0 && (
        <div style={{
          position: "absolute", left: `${((overlay.measure.a.x + overlay.measure.b.x) / 2) * 100}%`, top: `${((overlay.measure.a.y + overlay.measure.b.y) / 2) * 100}%`,
          transform: "translate(-50%, -50%)", background: "#fff", color: "var(--ink)", border: "2px solid #C4552D", borderRadius: 999,
          padding: "3px 10px", fontSize: 14, fontWeight: 800, whiteSpace: "nowrap", pointerEvents: "none", boxShadow: "0 2px 6px rgba(0,0,0,.25)",
        }}>{overlay.measure.label}</div>
      )}
    </div>
  );
}

// A ruler-style dimension line: a bold line with a short cross-bar at each end, so it reads as
// "measure from here to here". `a`, `b` and `ticks` are in 0-1 coordinates (see widestSpan).
function DimensionLine({ a, b, ticks }) {
  const seg = (p, q, w, color) => (
    <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={color} strokeWidth={w} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
  );
  return (
    <g pointerEvents="none">
      {seg(a, b, 7, "#fff")}
      {ticks.map(([p, q], i) => <g key={i}>{seg(p, q, 7, "#fff")}</g>)}
      {seg(a, b, 3.5, "#C4552D")}
      {ticks.map(([p, q], i) => <g key={i}>{seg(p, q, 3.5, "#C4552D")}</g>)}
    </g>
  );
}
