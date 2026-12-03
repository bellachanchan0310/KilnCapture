"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ShapePreview } from "@/components/footprint/ShapePreview";
import { MeasureSurface } from "@/components/scan/MeasureSurface";
import { Num } from "@/components/ui/Num";
import { btnGhost, btnPrimary, card, inputStyle, labelStyle } from "@/components/ui/styles";
import { plural } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { describeFp, fpLongSideCm, longSide, widestSpan } from "@/lib/geometry/footprint";
import { recognizeShape } from "@/lib/geometry/shapeRecognition";
import { aiOutline, getSegmenter } from "@/lib/vision/aiOutline";

export function ScanModal({ onClose, onSave, onDiscard, potCount = 0, lastHeight = null, lastScale, onScale, batchMode, onBatchMode, initialPhoto, sizeLock, onSizeLock }) {
  // loading | mode | live | traceReady | trace | size | height | heightPhoto
  // Once a batch has a mode (set by the first saved pot), skip the mode screen entirely.
  const [stage, setStage] = useState(
    initialPhoto ? "loading" : "traceReady");
  const [photo, setPhoto] = useState(null);
  // all outline and scale maths happen in the photo's own pixels, independent of screen size
  const [photoInfo, setPhotoInfo] = useState(null); // { w, h, src: "live" | "photo" }
  const [contourNorm, setContourNorm] = useState(null); // live detector output, normalised 0-1
  const [ink, setInk] = useState(null); // { stroke (photo px), rec: recognizeShape result, source }
  // AI outlining: null = loading, true = ready, false = unavailable here (colour + drawing still work)
  const [aiReady, setAiReady] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStep, setAiStep] = useState(0); // spots checked so far, for the progress note
  const [aiNote, setAiNote] = useState(null);
  const [outlines, setOutlines] = useState({}); // alternative outlines by source: { colour, ai }
  const aiRun = useRef(0); // drops stale AI results when the user moves on
  const [choice, setChoice] = useState(null); // circle | oval | rect | smooth | raw
  const [inkToShape, setInkToShape] = useState(true); // like OneNote's "Ink to Shape" toggle
  // sizing: a photo has no absolute scale, so one piece of size information is needed
  const [sizeMethod, setSizeMethod] = useState(sizeLock || "type"); // type | card | last
  // card / same-as-last carry over to the next pots; this reopens the full choice for one pot
  const [showAllSizing, setShowAllSizing] = useState(false);
  const [saved, setSaved] = useState(false); // this pot has been saved (window stays open)
  const [typedCm, setTypedCm] = useState("");
  const [refLen, setRefLen] = useState(8.56); // credit card long edge
  const [cardScale, setCardScale] = useState(null); // cm per photo px, from the card line
  // No made-up default height: empty and required for the first pot, then the last pot's
  // height carried over in a batch, labelled so it isn't saved by accident.
  const [hVal, setHVal] = useState(lastHeight ?? "");
  const [hFromLast, setHFromLast] = useState(lastHeight != null);
  const [hLines, setHLines] = useState([]);
  const [hPhoto, setHPhoto] = useState(null);
  const [hRef, setHRef] = useState("pot"); // first line in the side photo: pot width or card
  const [sens, setSens] = useState(55); // higher = picks up fainter objects
  const [maskView, setMaskView] = useState(false); // show what the detector "sees"
  const [camError, setCamError] = useState(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const fileRef = useRef(null);
  const hFileRef = useRef(null);
  const videoRef = useRef(null);
  const workRef = useRef(null);
  const maskRef = useRef(null);
  const streamRef = useRef(null);
  const liveContour = useRef(null);
  // refs so moving the slider or toggling the mask view doesn't restart the camera
  const sensRef = useRef(sens);
  const maskViewRef = useRef(maskView);
  useEffect(() => { sensRef.current = sens; }, [sens]);
  useEffect(() => { maskViewRef.current = maskView; }, [maskView]);

  // Run ink-to-shape on an outline (photo px) and preselect the best guess
  const refine = (stroke, source = "drawn") => {
    const rec = recognizeShape(stroke);
    setInk({ stroke, rec, source });
    setOutlines((o) => ({ ...o, [source]: stroke }));
    setChoice(inkToShape ? rec.recommended : "raw");
  };

  // start loading the AI as soon as the scan window opens (cached after the first time)
  useEffect(() => {
    let alive = true;
    getSegmenter().then(() => alive && setAiReady(true)).catch(() => alive && setAiReady(false));
    return () => { alive = false; };
  }, []);

  /* Outline the pot with AI at a point (normalised 0-1) on a photo.
     auto: a guess (centre of the photo or of the colour outline); a result that
     looks like the table rather than a pot is quietly dropped. */
  const runAi = async (dataUrl, info, point, { auto = false } = {}) => {
    const run = ++aiRun.current;
    setAiBusy(true); setAiNote(null); setAiStep(0);
    await new Promise((r) => setTimeout(r, 30)); // let "Finding the pot…" paint first
    try {
      const r = await aiOutline(dataUrl, info.w, info.h, { point }, { onProgress: (n) => run === aiRun.current && setAiStep(n) });
      if (run !== aiRun.current) return;
      if (auto && (r.areaFrac > 0.6 || r.areaFrac < 0.01)) return; // looks like the table, not a pot
      refine(r.stroke, "ai");
    } catch (e) {
      if (run !== aiRun.current) return;
      if (!auto) setAiNote(aiReady === false ? "AI outlining isn't available here. Draw around the pot instead." : "Couldn't find a pot there. Tap the middle of the pot, or draw around it.");
    } finally {
      if (run === aiRun.current) setAiBusy(false);
    }
  };

  // load a top-down photo and go straight to tracing
  const loadPhoto = (dataUrl) => {
    const img = new Image();
    img.onload = () => {
      const info = { w: img.naturalWidth, h: img.naturalHeight, src: "photo" };
      setPhoto(dataUrl);
      setPhotoInfo(info);
      setInk(null); setChoice(null); setCardScale(null); setOutlines({}); setAiNote(null);
      setStage("trace"); // the photo opens clean: an outline appears only after the user taps the pot
    };
    img.src = dataUrl;
  };

  // a photo taken from the "next pot" button on the pots page arrives ready to trace
  useEffect(() => { if (initialPhoto) loadPhoto(initialPhoto); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Picker cancelled while waiting for the next pot: close the window and return to
  // the pots list, whose button opens the camera directly. (React doesn't attach the
  // "cancel" event to file inputs, so it is added by hand. Browsers without it keep
  // the "Next pot" screen as a fallback.)
  const stageRef = useRef(stage);
  useEffect(() => { stageRef.current = stage; }, [stage]);
  useEffect(() => {
    const input = fileRef.current;
    if (!input) return;
    const onCancel = () => { if (stageRef.current === "traceReady") onClose(); };
    input.addEventListener("cancel", onCancel);
    return () => input.removeEventListener("cancel", onCancel);
  }, [onClose]);

  const handleFile = (e, forHeight) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (forHeight) { setHPhoto(reader.result); setHLines([]); return; }
      loadPhoto(reader.result);
    };
    reader.readAsDataURL(f);
    e.target.value = "";
  };

  // screen px on the displayed photo -> the photo's own px
  const toPhotoPx = (box) => photoInfo.w / box.w;

  const onTapPhoto = (pt, box) => {
    if (!photo || !photoInfo) return;
    if (aiReady === false) { setAiNote("AI outlining isn't available here. Draw around the pot instead."); return; }
    runAi(photo, photoInfo, { x: pt.x / box.w, y: pt.y / box.h });
  };

  const onTraceDone = (pts, box) => {
    aiRun.current++; setAiBusy(false); setAiNote(null); // a hand drawing wins over any pending AI result
    const f = toPhotoPx(box);
    refine(pts.map((p) => ({ x: p.x * f, y: p.y * f })));
  };

  const onCardLine = (line, box) => {
    const len = Math.hypot(line.x2 - line.x1, line.y2 - line.y1) * toPhotoPx(box);
    setCardScale(refLen / len);
  };

  const toggleInkToShape = () => {
    const next = !inkToShape;
    setInkToShape(next);
    if (ink) setChoice(next ? ink.rec.recommended : "raw");
  };

  const chosen = ink && choice ? ink.rec.options.find((o) => o.kind === choice) : null;
  // a remembered scale only transfers to an image from the same camera mode and resolution
  const lastUsable = lastScale && photoInfo && lastScale.src === photoInfo.src && lastScale.w === photoInfo.w ? lastScale.value : null;
  const scale = useMemo(() => {
    if (!chosen) return null;
    if (sizeMethod === "type") { const t = parseFloat(typedCm); return t > 0 ? t / longSide(chosen.outline) : null; }
    if (sizeMethod === "card") return cardScale;
    if (sizeMethod === "last") return lastUsable;
    return null;
  }, [chosen, sizeMethod, typedCm, cardScale, lastUsable]);
  const chosenFp = useMemo(() => (chosen && scale ? chosen.toFp(scale) : null), [chosen, scale]);
  const norm = (pts) => pts.map((p) => ({ x: p.x / photoInfo.w, y: p.y / photoInfo.h }));
  const clearInk = () => { aiRun.current++; setAiBusy(false); setInk(null); setChoice(null); setOutlines({}); };
  // the line to measure for "type its widest measurement": exactly the span the scale is set from
  const measureLine = useMemo(() => {
    if (!chosen || !photoInfo) return null;
    const span = widestSpan(chosen.outline);
    const n = (p) => ({ x: p.x / photoInfo.w, y: p.y / photoInfo.h });
    return { a: n(span.a), b: n(span.b), ticks: span.ticks.map(([p, q]) => [n(p), n(q)]) };
  }, [chosen, photoInfo]);

  const goSize = () => {
    // "same as last pot" carries on without asking (when the scale transfers to this photo)
    if (sizeLock === "last" && lastUsable && !showAllSizing) { setSizeMethod("last"); setStage("height"); return; }
    // "card" carries on: go straight to marking the card on the new photo
    if (sizeLock === "card" && !showAllSizing) setSizeMethod("card");
    else if (sizeMethod === "last" && !lastUsable) setSizeMethod("type");
    setStage("size");
  };
  const changeSizing = () => { setShowAllSizing(true); setStage("size"); };

  const potWidthCm = chosenFp ? fpLongSideCm(chosenFp) : null;
  const hRefCm = hRef === "pot" && potWidthCm ? potWidthCm : refLen;
  const onHeightLine = (line) => {
    const next = [...hLines, line];
    setHLines(next);
    if (next.length === 2) {
      const px = (l) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
      setHVal(+((px(next[1]) / px(next[0])) * hRefCm).toFixed(1)); setHFromLast(false);
      setStage("height");
    }
  };

  const resetPot = () => {
    aiRun.current++; setAiBusy(false); setAiNote(null); setOutlines({});
    setPhoto(null); setPhotoInfo(null); setContourNorm(null); setInk(null); setChoice(null);
    setTypedCm(""); setCardScale(null);
    setHLines([]); setHPhoto(null);
    setShowAllSizing(false); setSaved(false);
  };

  // Start capturing the next pot in the given mode. Called from a tap, so the
  // photo picker is allowed to open straight away.
  const startCapture = (mode) => {
    resetPot();
    setStage("traceReady"); fileRef.current?.click();
  };

  // the batch's capture mode: fixed by the first saved pot
  const currentMode = () => "trace";

  // Save this pot once. The first saved pot fixes the batch mode; card and
  // same-as-last sizing carry over to the next pots, typed sizing asks again.
  const heightOk = parseFloat(hVal) > 0;
  const commit = () => {
    if (saved || !heightOk) return;
    onSave({ footprint: chosenFp, h: parseFloat(hVal), photo, heightPhoto: hPhoto });
    // remember this photo's scale for "same as last pot" (useful with the phone on a stand)
    onScale({ value: scale, src: photoInfo.src, w: photoInfo.w });
    onBatchMode(currentMode());
    onSizeLock(sizeMethod === "type" ? null : sizeMethod);
    setSaved(true);
  };

  // Scan next: save if needed, then straight back to the camera
  const scanNext = () => {
    if (!heightOk) return;
    const mode = currentMode();
    commit();
    startCapture(mode);
    setHFromLast(true); // the next pot starts from this height, labelled as such
    setSavedFlash(true); setTimeout(() => setSavedFlash(false), 1800);
  };

  const closeWindow = () => {
    if (stage === "height" && !saved && chosenFp && heightOk)
      onDiscard?.({ footprint: chosenFp, h: parseFloat(hVal), photo, heightPhoto: hPhoto });
    onClose();
  };

  // where this pot is in the capture: Shape -> Size -> Height
  const stepIndex = { live: 0, traceReady: 0, trace: 0, size: 1, height: 2, heightPhoto: 2 }[stage];

  const banner = (title, tip) => (
    <div style={{ background: "var(--ink)", color: "#F6EFE6", borderRadius: 12, padding: "10px 14px", marginBottom: 10, minHeight: 86, boxSizing: "border-box" }}>
      <div style={{ fontFamily: "var(--display)", fontSize: 16 }}>{title}</div>
      {tip && <div style={{ fontSize: 12.5, opacity: 0.85 }}>{tip}</div>}
    </div>
  );

  const sizeOption = (id, icon, title, sub, body) => {
    const on = sizeMethod === id;
    return (
      <div style={{ ...card, padding: 12, borderColor: on ? "var(--glaze)" : "var(--line)", borderWidth: on ? 2 : 1.5, background: on ? "#F0F5F3" : "#fff" }}>
        <button onClick={() => setSizeMethod(id)} style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", color: "var(--ink)" }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{icon} {title}</div>
          <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.45 }}>{sub}</div>
        </button>
        {on && body && <div style={{ marginTop: 10 }}>{body}</div>}
      </div>
    );
  };

  return (
    // anchored to the top (not centred) so the photo stays put while content below it changes
    <div style={{ position: "fixed", inset: 0, background: "rgba(30,22,16,0.55)", zIndex: 50, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "3vh 14px 14px", backdropFilter: "blur(3px)" }}>
      <div style={{ background: "var(--bisque)", borderRadius: 22, width: "min(560px, 100%)", maxHeight: "94vh", overflowY: "auto", padding: 22, border: "1.5px solid var(--line)", boxShadow: "0 30px 60px rgba(43,34,28,0.35)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 12 }}>
          <h2 style={{ fontFamily: "var(--display)", fontSize: 26, margin: 0 }}>
            Scan a pot {savedFlash && <span role="status" style={{ fontSize: 14, color: "var(--glaze)", fontFamily: "var(--body)" }}>✓ {plural(potCount, "pot")} so far</span>}
          </h2>
          {/* the height screen has its own Close beside Save, so one close control per screen */}
          {stage !== "height" && <button onClick={closeWindow} style={btnGhost}>✕ close</button>}
        </div>

        <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={(e) => handleFile(e, false)} style={{ display: "none" }} />
        <input ref={hFileRef} type="file" accept="image/*" capture="environment" onChange={(e) => handleFile(e, true)} style={{ display: "none" }} />
        <canvas ref={workRef} style={{ display: "none" }} />

        {/* progress through this pot (goal gradient) + discreet mode switch */}
        {stepIndex !== undefined && (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, margin: "-4px 0 8px", fontSize: 11.5, color: "var(--muted)", flexWrap: "wrap" }}>
            <ol aria-label="Steps for this pot" style={{ display: "flex", gap: 4, listStyle: "none", margin: 0, padding: 0, alignItems: "center" }}>
              {["Shape", "Size", "Height"].map((label, i) => (
                <li key={label} aria-current={i === stepIndex ? "step" : undefined} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 18, height: 18, borderRadius: 9, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, fontWeight: 700,
                    background: i < stepIndex ? "var(--glaze)" : i === stepIndex ? "var(--ink)" : "transparent",
                    color: i <= stepIndex ? "#fff" : "var(--muted)", border: i > stepIndex ? "1px solid var(--line)" : "none" }}>{i < stepIndex ? "✓" : i + 1}</span>
                  <span style={{ fontWeight: i === stepIndex ? 700 : 400, color: i === stepIndex ? "var(--ink)" : "var(--muted)" }}>{label}</span>
                  {i < 2 && <span aria-hidden="true" style={{ color: "var(--line)", margin: "0 2px" }}>—</span>}
                </li>
              ))}
            </ol>
          </div>
        )}

        {stage === "traceReady" && (
          <>
            {banner(potCount > 0 ? "Next pot" : "Photograph a pot", "Take a top-down photo of the pot, then trace around it.")}
            <button style={{ ...btnPrimary, width: "100%", padding: "16px 20px", fontSize: 16 }} onClick={() => fileRef.current.click()}>
              📷 Take a photo
            </button>
            <button style={{ ...btnGhost, marginTop: 10 }} onClick={onClose}>done for now</button>
          </>
        )}



        {stage === "trace" && photo && photoInfo && (
          <>
            {aiBusy
              ? banner("✨ Finding the pot…", aiStep > 0 ? `Checking a few spots around it (${Math.min(aiStep, 9)} of 9)` : "The AI is outlining it on your phone.")
              : !ink
                ? (aiReady === false
                    ? banner("Trace the pot", aiNote || "Draw around the widest outline in one stroke. Wobbles get tidied up.")
                    : banner("Tap the pot", aiNote || "The AI outlines it for you. Or draw around it by hand."))
                : banner(
                    choice === ink.rec.recommended && choice !== "raw" && choice !== "smooth"
                      ? `✨ Recognised: ${chosen.label(null)}`
                      : chosen.label(null),
                    aiNote || (ink.source === "ai"
                      ? "Outlined by AI. Not right? Double-tap the photo to redo it."
                      : "Wrong shape? Tap another option. To redo the outline, double-tap the photo."))}

            {/* once there is an outline the photo is locked: a stray tap or swipe can't lose it, a double-tap clears it */}
            <MeasureSurface img={photo} mode="trace" onTrace={onTraceDone} onTap={onTapPhoto} busy={aiBusy}
              locked={!!ink} onDoubleTap={() => { clearInk(); setAiNote(null); haptic("medium"); }}
              overlay={ink && chosen ? { raw: choice === "raw" ? null : norm(ink.stroke), shape: norm(chosen.outline) } : null} />

            {/* which outline is in use, with a quiet way back to the other one */}
            {ink && !aiBusy && (ink.source === "ai" || ink.source === "colour") && (outlines.ai && outlines.colour) && (
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, fontSize: 12.5, color: "var(--muted)", flexWrap: "wrap" }}>
                <span>Outline from</span>
                {[["ai", "✨ AI"], ["colour", "Colour detection"]].map(([src, label]) => {
                  const on = ink.source === src;
                  return (
                    <button key={src} aria-pressed={on} onClick={() => !on && refine(outlines[src], src)} style={{
                      padding: "4px 10px", borderRadius: 14, fontSize: 12.5, fontFamily: "inherit", cursor: on ? "default" : "pointer",
                      border: `1px solid ${on ? "var(--ink)" : "var(--line)"}`, background: on ? "var(--ink)" : "#fff", color: on ? "var(--bisque)" : "var(--ink)",
                    }}>{label}</button>
                  );
                })}
              </div>
            )}

            {/* Ink-to-shape toggle */}
            <button onClick={toggleInkToShape} style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", color: "var(--ink)" }}>
              <span style={{ width: 40, height: 22, borderRadius: 11, position: "relative", flexShrink: 0, background: inkToShape ? "var(--glaze)" : "#D8C9B2", transition: "background 0.15s" }}>
                <span style={{ position: "absolute", top: 3, left: inkToShape ? 21 : 3, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left 0.15s", boxShadow: "0 1px 3px rgba(0,0,0,0.3)" }} />
              </span>
              <span style={{ fontSize: 14, fontWeight: 700 }}>✨ Ink to shape</span>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{inkToShape ? "snaps drawings to clean shapes" : "keeps drawings as drawn"}</span>
            </button>

            {/* Shape options */}
            {ink && (
              <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                {ink.rec.options.map((o) => {
                  const on = o.kind === choice;
                  const rec = inkToShape && o.kind === ink.rec.recommended;
                  const name = { circle: "Circle", oval: "Oval", rect: "Rectangle", smooth: "Smoothed", raw: "As drawn" }[o.kind];
                  return (
                    <button key={o.kind} onClick={() => setChoice(o.kind)} style={{
                      padding: "7px 12px", borderRadius: 20, cursor: "pointer", fontFamily: "inherit", fontSize: 13.5, fontWeight: 700,
                      border: `1.5px solid ${on ? "var(--glaze)" : "var(--line)"}`,
                      background: on ? "var(--glaze)" : "#fff", color: on ? "#fff" : "var(--ink)",
                    }}>{rec ? "✨ " : ""}{name}</button>
                  );
                })}
              </div>
            )}

            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              {ink && <button style={btnPrimary} onClick={goSize}>Use this shape →</button>}
              {ink && <button style={btnGhost} onClick={clearInk}>clear</button>}
              <button style={btnGhost} onClick={() => startCapture("trace")}>retake</button>
            </div>
          </>
        )}

        {stage === "size" && photo && chosen && (
          <>
            {banner(chosenFp ? chosen.label(scale) : "How big is it?",
              chosenFp ? "Looks right? Continue to the height." : "A photo alone can't tell size — a small cup up close looks like a big bowl far away. Pick one way to set it.")}

            {sizeMethod === "card" ? (
              <MeasureSurface img={photo} mode="line" onLine={onCardLine}
                overlay={{ raw: null, shape: norm(chosen.outline) }} />
            ) : (
              // show exactly what to measure: a ruler line across the widest part of this pot
              <MeasureSurface img={photo} mode="view"
                overlay={{ raw: null, shape: norm(chosen.outline), measure: measureLine && {
                  ...measureLine,
                  label: chosenFp ? `${fpLongSideCm(chosenFp).toFixed(1)} cm` : "? cm",
                } }} />
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
              {!(sizeLock === "card" && !showAllSizing) && sizeOption("type", "📏", "Measure the red line", "Quickest. Hold a ruler across the pot where the red line is drawn on the photo, end to end, and type the length.",
                <label style={labelStyle}>
                  Length of the red line
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input type="number" inputMode="decimal" step={0.1} min={0} value={typedCm} placeholder="e.g. 12.5" autoFocus
                      onChange={(e) => setTypedCm(e.target.value)} style={{ ...inputStyle, width: 110 }} />
                    <span style={{ fontSize: 12, textTransform: "none", letterSpacing: 0 }}>cm</span>
                  </span>
                </label>)}
              {sizeOption("card", "💳", "Use a card in the photo", "Most precise, especially for odd shapes. Drag a line along the card's long edge on the photo above.",
                <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
                  <Num label="Card length" value={refLen} onChange={(v) => { setRefLen(v); setCardScale(null); }} step={0.01} />
                  <span style={{ fontSize: 12, color: "var(--muted)", paddingBottom: 9 }}>{cardScale ? "✓ line marked — drag again to redo" : "credit card = 8.56 cm"}</span>
                </div>)}
              {sizeLock === "card" && !showAllSizing && (
                <button onClick={() => setShowAllSizing(true)} style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, color: "var(--glaze)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 12.5 }}>
                  Using the card for this batch · use a different method
                </button>
              )}
              {lastUsable && !(sizeLock === "card" && !showAllSizing) && sizeOption("last", "↻", "Same as last pot", "For batches with the phone on a stand at a fixed height. Only accurate if the camera was the same distance from the shelf.", null)}
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              <button style={{ ...btnPrimary, opacity: chosenFp ? 1 : 0.5 }} disabled={!chosenFp} onClick={() => setStage("height")}>Continue →</button>
              <button style={btnGhost} onClick={() => setStage("trace")}>← shape</button>
            </div>
          </>
        )}

        {stage === "height" && chosenFp && (
          <>
            {banner("Set the height", "A top-down scan can't see height — add it by photo or type it in.")}
            <div style={{ display: "flex", justifyContent: "center", padding: 8, background: "#fff", borderRadius: 14, border: "1.5px solid var(--line)", marginBottom: 12 }}>
              <ShapePreview fp={chosenFp} />
            </div>
            {/* once saved, the pot is edited from its info panel instead */}
            <fieldset disabled={saved} style={{ border: "none", padding: 0, margin: 0, display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap", opacity: saved ? 0.6 : 1 }}>
              <label style={labelStyle}>
                Height
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <input type="number" inputMode="decimal" step={0.1} min={0} value={hVal} placeholder="e.g. 10"
                    autoFocus={!heightOk} aria-invalid={!heightOk}
                    onChange={(e) => { setHVal(e.target.value); setHFromLast(false); }}
                    style={{ ...inputStyle, width: 100, borderColor: heightOk ? "var(--line)" : "var(--ember)" }} />
                  <span style={{ fontSize: 12, textTransform: "none", letterSpacing: 0 }}>cm</span>
                </span>
              </label>
              <button style={btnGhost} onClick={() => { setHLines([]); hFileRef.current.click(); setStage("heightPhoto"); }}>📷 measure from a side photo</button>
            </fieldset>
            {!saved && (heightOk && hFromLast
              ? <p style={{ fontSize: 12.5, color: "var(--glaze)", fontWeight: 700, margin: "8px 0 0" }}>Same height as the last pot. Change it if this one differs.</p>
              : !heightOk && <p style={{ fontSize: 12.5, color: "var(--clay)", margin: "8px 0 0" }}>Enter the height to save this pot.</p>)}
            <p style={{ fontSize: 12, color: "var(--muted)", margin: "10px 0 0" }}>
              Footprint: {describeFp(chosenFp)}
              {sizeMethod === "last" ? ", sized the same as the last pot" : sizeMethod === "card" ? ", sized from the card" : ""}.{" "}
              {saved ? "Edit it any time from the pot's info panel." : (
                <button onClick={changeSizing} style={{ background: "none", border: "none", padding: 0, color: "var(--glaze)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 12 }}>change size</button>
              )}
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
              <button style={btnGhost} onClick={closeWindow}>Close</button>
              <button style={{ ...btnGhost, ...(saved ? { background: "var(--glaze)", color: "#fff", borderColor: "var(--glaze)", cursor: "default" } : { borderColor: "var(--glaze)", color: "var(--glaze)", fontWeight: 700, opacity: heightOk ? 1 : 0.5 }) }}
                disabled={saved || !heightOk} onClick={commit}>{saved ? "✓ Saved" : "Save"}</button>
              <button style={{ ...btnPrimary, flex: 1, minWidth: 150, opacity: heightOk ? 1 : 0.5 }} disabled={!heightOk} onClick={scanNext}>Scan next →</button>
            </div>
          </>
        )}

        {stage === "heightPhoto" && (
          <>
            {banner(
              hPhoto ? (hLines.length === 0 ? "1 · Mark something of known size" : "2 · Mark the height") : "Take a side-on photo",
              hPhoto
                ? (hLines.length === 0
                    ? (hRef === "pot" ? `Drag across the pot's widest point, side to side (${potWidthCm.toFixed(1)} cm).` : `Drag along the card's long edge (${refLen} cm), in the pot's plane.`)
                    : "Drag from the pot's base to its top.")
                : "Photograph the pot from the side, at the pot's mid-height, square on.")}
            {hPhoto ? (
              <>
                {hLines.length === 0 && (
                  <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                    {[["pot", `Pot's width (${potWidthCm.toFixed(1)} cm)`], ["card", `Card (${refLen} cm)`]].map(([id, label]) => (
                      <button key={id} onClick={() => setHRef(id)} style={{
                        padding: "6px 11px", borderRadius: 20, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700,
                        border: `1.5px solid ${hRef === id ? "var(--glaze)" : "var(--line)"}`,
                        background: hRef === id ? "var(--glaze)" : "#fff", color: hRef === id ? "#fff" : "var(--ink)",
                      }}>{label}</button>
                    ))}
                  </div>
                )}
                <MeasureSurface img={hPhoto} mode="line" lines={hLines} onLine={onHeightLine} />
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <button style={btnGhost} onClick={() => setHLines(hLines.slice(0, -1))}>↩ undo line</button>
                  <button style={btnGhost} onClick={() => { setHPhoto(null); hFileRef.current.click(); }}>retake</button>
                  <button style={btnGhost} onClick={() => setStage("height")}>type it instead</button>
                </div>
              </>
            ) : (
              <button style={btnPrimary} onClick={() => hFileRef.current.click()}>📷 Open camera</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
