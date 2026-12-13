"use client";

import { useEffect, useRef, useState } from "react";
import { ShelfSVG } from "@/components/plan/ShelfSVG";
import { DecimalField } from "@/components/ui/DecimalField";
import { btnGhost, btnPrimary, card } from "@/components/ui/styles";
import { describeFp } from "@/lib/geometry/footprint";
import { plural } from "@/lib/format";
import { currentLayout, potsFromPhoto, rearranged } from "@/lib/shelfCheck";
import { insideOutline, makeOutline } from "@/lib/vision/kilnOutline";
import { detectPots, fitKilnOutline, inPoly, loadWorkCanvas, potAt, ringPoints, snapToWall } from "@/lib/vision/shelfPhoto";

/* ---------------- Check a loaded shelf from a photo ----------------
   Photo straight down into the kiln -> find the wall -> find the pots -> how the shelf is
   used now, and how much more would fit rearranged. Runs on the phone; nothing is uploaded. */

const sidesOf = (kiln) => (kiln.shape === "poly" ? kiln.sides : 0);
const pct = (f) => `${Math.round(f * 100)}%`;
const ptsAttr = (pts) => pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

export function ShelfPhotoModal({ kiln, gap, onClose, onAddPots }) {
  const sides = sidesOf(kiln);
  const fileRef = useRef(null);
  const svgRef = useRef(null);
  const work = useRef(null); // { canvas, w, h }
  const [photo, setPhoto] = useState(null); // { url, w, h } in work pixels
  const [stage, setStage] = useState("pick"); // pick | wall | finding | pots | working | result
  const [outline, setOutline] = useState(null); // the wall: a kiln outline in perspective
  const [fit, setFit] = useState(null); // { rings, index, strength }: the walls the finder saw
  const [regions, setRegions] = useState([]);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [height, setHeight] = useState("10");
  const [realSize, setRealSize] = useState(""); // the real width of pot #1, to correct photo sizes
  const drag = useRef(null);

  // the photo: scale it to the working size, then find the kiln wall
  const onFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setError(null); setBusy(true);
    try {
      const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
      const wc = await loadWorkCanvas(url);
      work.current = wc;
      setPhoto({ url: wc.canvas.toDataURL("image/jpeg", 0.9), w: wc.w, h: wc.h });
      setRegions([]); setResult(null); setOutline(null);
      setStage("seeking");
      await new Promise((r) => setTimeout(r, 30)); // show the photo before the fit runs
      const wall = await fitKilnOutline(wc.canvas, sides);
      if (wall) { setFit({ rings: wall.rings, index: wall.index, strength: wall.strength }); setOutline(wall.outline); }
      else { // nothing like a wall: start from a middle-sized outline to drag into place
        const R = 0.35 * Math.min(wc.w, wc.h);
        setFit(null);
        setOutline(makeOutline([{ x: wc.w / 2 + R, y: wc.h / 2 }, { x: wc.w / 2, y: wc.h / 2 + R }, { x: wc.w / 2 - R, y: wc.h / 2 }, { x: wc.w / 2, y: wc.h / 2 - R }], sides));
      }
      setStage("wall");
    } catch {
      setError("That photo could not be opened. Try another one.");
      setStage("pick");
    } finally { setBusy(false); }
  };

  const findPots = async () => {
    setStage("finding"); setProgress(0); setError(null);
    try {
      const found = await detectPots(work.current.canvas, outline, { onProgress: (d, t) => setProgress(d / t) });
      // numbered in reading order: row by row, left to right
      const row = outline.R * 0.4; // R: the outline's average size, in photo pixels
      setRegions([...found].sort((a, b) => Math.round(a.cy / row) - Math.round(b.cy / row) || a.cx - b.cx));
      setStage("pots");
    } catch {
      setError("The pot finder could not start on this device. You can still tap each pot to add it.");
      setRegions([]);
      setStage("pots");
    }
  };

  // photo-pixel position of a pointer event
  const toPhoto = (e) => {
    const svg = svgRef.current, pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  };

  // wall stage: four handles, one on each side of the wall (right, front, left, back), each
  // dragged on its own so the outline follows the perspective; the middle dot moves it all
  const onDown = (what) => (e) => {
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { what, start: toPhoto(e), o: outline };
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const p = toPhoto(e), dx = p.x - d.start.x, dy = p.y - d.start.y;
    const q = d.o.q.map((h, i) => (d.what === "move" || d.what === i ? { x: h.x + dx, y: h.y + dy } : h));
    const o = makeOutline(q, sides);
    if (o) setOutline(o); // handles dragged across each other have no outline: keep the last one
  };
  const onUp = () => { drag.current = null; };
  const snap = () => {
    setBusy(true);
    setTimeout(() => { try { setOutline(snapToWall(work.current.canvas, outline)); } finally { setBusy(false); } }, 20);
  };
  const otherRing = (step) => {
    const index = fit.index + step;
    setFit({ ...fit, index });
    setOutline(fit.rings[index]);
  };

  // pots stage: tap a pot to take it away, tap an empty spot to look for a pot there
  const onTapPhoto = async (e) => {
    if (stage !== "pots" || busy) return;
    const p = toPhoto(e);
    const hit = regions.findIndex((r) => inPoly(r.pts, p.x, p.y));
    if (hit >= 0) { setRegions((rs) => rs.filter((_, i) => i !== hit)); return; }
    if (!insideOutline(outline, p)) return;
    setBusy(true); setError(null);
    try {
      const r = await potAt(work.current.canvas, p, outline);
      if (r) setRegions((rs) => [...rs, r]);
      else setError("No pot found there. Tap the middle of the pot.");
    } catch { setError("The pot finder could not start on this device."); }
    finally { setBusy(false); }
  };

  const check = (sizeScale = 1) => {
    setStage("working");
    setTimeout(() => {
      const pots = potsFromPhoto(regions, kiln, outline, sizeScale);
      setResult({ pots, sizeScale, now: currentLayout(pots, kiln, gap), better: rearranged(pots, kiln, gap) });
      setStage("result");
    }, 30);
  };

  useEffect(() => { // close on Escape
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const ring = outline && ringPoints(outline);
  const photoView = photo && (
    <svg ref={svgRef} viewBox={`0 0 ${photo.w} ${photo.h}`} aria-label="Your shelf photo"
      style={{ width: "100%", maxHeight: "58vh", display: "block", borderRadius: 14, background: "#2b221c", touchAction: stage === "wall" ? "none" : "manipulation" }}
      onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onClick={onTapPhoto}>
      <image href={photo.url} x={0} y={0} width={photo.w} height={photo.h} />
      {ring && <polygon points={ptsAttr(ring)} fill="none" stroke="#ff5a36" strokeWidth={3} strokeLinejoin="round" strokeDasharray={stage === "wall" ? "0" : "10 6"} />}
      {stage === "wall" && outline && (
        <>
          <polygon points={ptsAttr(ring)} fill="rgba(255,90,54,0.08)" onPointerDown={onDown("move")} style={{ cursor: "move" }} />
          <circle cx={outline.cx} cy={outline.cy} r={16} fill="#ff5a36" stroke="#fff" strokeWidth={3} onPointerDown={onDown("move")} style={{ cursor: "move" }} aria-label="Move the outline" />
          {outline.q.map((h, i) => (
            <circle key={i} cx={h.x} cy={h.y} r={18} fill="#fff" stroke="#ff5a36" strokeWidth={5} onPointerDown={onDown(i)}
              style={{ cursor: "grab" }} aria-label={`Wall handle ${["right", "front", "left", "back"][i]}`} />
          ))}
        </>
      )}
      {(stage === "pots" || stage === "working" || stage === "result") && regions.map((r, i) => (
        <g key={i}>
          <polygon points={ptsAttr(r.pts)} fill="rgba(80,220,120,0.18)" stroke="#3ddc84" strokeWidth={3} strokeLinejoin="round" />
          <circle cx={r.cx} cy={r.cy} r={15} fill="#1f6f43" />
          <text x={r.cx} y={r.cy} textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize={16} fontWeight={700} style={{ fontFamily: "var(--body)" }}>{i + 1}</text>
        </g>
      ))}
    </svg>
  );

  const better = result?.better, now = result?.now;
  const biggest = result && result.pots.reduce((a, b) => (b.across > a.across ? b : a));
  return (
    <div role="dialog" aria-label="Check a loaded shelf" style={{ position: "fixed", inset: 0, background: "rgba(30,22,16,0.55)", zIndex: 50, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "3vh 12px 12px", backdropFilter: "blur(3px)" }}>
      <div style={{ background: "var(--bisque)", borderRadius: 22, width: "min(620px, 100%)", maxHeight: "94vh", overflowY: "auto", padding: 18, border: "1.5px solid var(--line)", boxShadow: "0 30px 60px rgba(43,34,28,0.35)", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
          <h2 style={{ fontFamily: "var(--display)", fontSize: 22, margin: 0 }}>Check a loaded shelf</h2>
          <button onClick={onClose} style={btnGhost}>Close</button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" onChange={onFile} style={{ display: "none" }} aria-label="Shelf photo" />

        {stage === "pick" && (
          <>
            <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.55 }}>
              Take a photo looking <b>straight down</b> into your {kiln.name}, with the whole wall around the shelf in view.
              The app finds the wall and the pots, then shows how much more would fit if the shelf were rearranged.
            </p>
            <button style={{ ...btnPrimary, padding: "15px 20px", fontSize: 16 }} disabled={busy} onClick={() => fileRef.current.click()}>
              {busy ? "Opening…" : "📷 Take or choose a photo"}
            </button>
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--muted)" }}>Everything runs on this phone; the photo isn’t uploaded.</p>
          </>
        )}

        {photoView}

        {stage === "seeking" && <div aria-live="polite" style={{ fontSize: 14 }}>Finding the kiln wall…</div>}

        {stage === "wall" && (
          <>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
              The red outline should sit on the kiln wall <b>just above the shelf</b>, all the way round. If it doesn’t,
              drag the four white dots onto the wall (each one moves its own side, so the outline can lean with the camera),
              or the red dot to move it all, then tap <b>Snap to wall</b> to fit it to the edge exactly.
              {(!fit || fit.strength < 0.6) && <span style={{ color: "#8f3a1c" }}> The wall was hard to see in this photo, so check it carefully.</span>}
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button style={btnGhost} disabled={busy} onClick={snap}>{busy ? "Snapping…" : "✨ Snap to wall"}</button>
              {fit && fit.rings.length > 1 && (
                <>
                  <button style={btnGhost} disabled={busy || fit.index === 0} onClick={() => otherRing(-1)} aria-label="Smaller ring">− Smaller ring</button>
                  <button style={btnGhost} disabled={busy || fit.index === fit.rings.length - 1} onClick={() => otherRing(1)} aria-label="Bigger ring">+ Bigger ring</button>
                </>
              )}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button style={btnPrimary} onClick={findPots}>Wall looks right → find the pots</button>
              <button style={btnGhost} onClick={() => fileRef.current.click()}>Use another photo</button>
            </div>
          </>
        )}

        {stage === "finding" && (
          <div aria-live="polite">
            <div style={{ fontSize: 14, marginBottom: 6 }}>Finding the pots… {Math.round(progress * 100)}%</div>
            <div style={{ height: 8, background: "var(--line)", borderRadius: 4, overflow: "hidden" }}>
              <div style={{ width: `${progress * 100}%`, height: "100%", background: "var(--clay)", transition: "width 0.2s" }} />
            </div>
          </div>
        )}

        {stage === "pots" && (
          <>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
              Found <b>{plural(regions.length, "pot")}</b>. Tap a green outline to remove it (a post, say), or tap a pot that was missed to add it.
              {busy && <span> Looking…</span>}
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button style={{ ...btnPrimary, opacity: regions.length ? 1 : 0.5 }} disabled={!regions.length || busy} onClick={() => { setRealSize(""); check(1); }}>Check this shelf</button>
              <button style={btnGhost} onClick={() => setStage("wall")}>← Adjust the wall</button>
            </div>
          </>
        )}

        {stage === "working" && <div aria-live="polite" style={{ fontSize: 14 }}>Working out a better layout…</div>}
        {error && <div role="alert" style={{ fontSize: 13.5, color: "#8f3a1c" }}>{error}</div>}

        {stage === "result" && result && (
          <>
            <div style={{ ...card, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontFamily: "var(--display)", fontSize: 19, fontWeight: 700 }}>
                {better.extra > 0
                  ? `Room for about ${plural(better.extra, "more pot")} on this shelf`
                  : better.placedOwn < result.pots.length ? "Packed tighter than the app’s rules" : "This shelf is already well packed"}
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.5 }}>
                {better.extra > 0 && <>Rearranged, the same {plural(result.pots.length, "pot")} leave space for {better.extra} more the size of {better.like.label} ({describeFp(better.like.footprint)}). </>}
                {better.placedOwn < result.pots.length && <>By the app’s rules (1″ from the wall, {gap} cm between pots, room for posts) only {better.placedOwn} of these {result.pots.length} pots fit one shelf. </>}
                Now the pots cover {pct(now.coverage)} of the usable shelf{better.extra > 0 ? `; rearranged and filled, ${pct(better.coverage)}` : ""}.
              </div>
              {now.bad.size > 0 && (
                <div style={{ fontSize: 13.5, color: "#8f3a1c" }}>
                  ⚠ {[...now.bad.entries()].map(([id, why]) => `${result.pots.find((p) => p.id === id).label} ${why}`).join(" · ")}
                </div>
              )}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 10 }}>
              <div style={{ ...card, padding: 10, textAlign: "center" }}>
                <div style={{ fontSize: 12, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 4 }}>As loaded</div>
                <ShelfSVG layer={{ ...now.layer, pots: now.layer.pots.map((p) => (now.bad.has(p.id) ? { ...p, color: "#B3261E" } : p)) }} kiln={kiln} index="photo-now" gap={gap} />
              </div>
              <div style={{ ...card, padding: 10, textAlign: "center" }}>
                <div style={{ fontSize: 12, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 4 }}>Rearranged{better.extra > 0 ? ` · dashed = ${better.extra} more` : ""}</div>
                <ShelfSVG layer={better.layer} kiln={kiln} index="photo-better" gap={gap} />
              </div>
            </div>
            <div style={{ ...card, display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ fontSize: 13.5, flex: "1 1 200px", lineHeight: 1.45 }}>
                Pot {biggest.label}, the biggest, reads <b>{biggest.across.toFixed(1)} cm</b> across. If you know its real width, enter it and every size is corrected.
              </div>
              <DecimalField value={realSize} onChange={setRealSize} placeholder="cm" aria-label="Real width of the biggest pot in cm" style={{ width: 80 }} />
              <button style={btnGhost} disabled={!(parseFloat(realSize) > 0)}
                onClick={() => check(result.sizeScale * (parseFloat(realSize) / biggest.across))}>Recalculate</button>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>
              Sizes from a photo are approximate: rims stand above the shelf, nearer the camera, so pots look a little larger than they are. Posts aren’t read from the photo; the rearranged shelf uses the app’s four posts.
            </p>
            <div style={{ ...card, display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted)" }}>
                About how tall (cm)
                <DecimalField value={height} onChange={setHeight} aria-label="Pot height in cm" style={{ width: 80 }} />
              </label>
              <button style={btnGhost} disabled={!(parseFloat(height) > 0)}
                onClick={() => { onAddPots(result.pots.map((p) => ({ footprint: p.footprint, h: parseFloat(height) }))); onClose(); }}>
                Add these {result.pots.length} pots to “To fire”
              </button>
            </div>
            <button style={btnGhost} onClick={() => { setStage("pick"); setPhoto(null); setOutline(null); setRegions([]); setResult(null); }}>Check another photo</button>
          </>
        )}
      </div>
    </div>
  );
}
