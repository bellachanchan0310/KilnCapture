"use client";

/* ============================================================
   HUMAN vs ALGORITHM
   A separate page (/challenge): random pots, a person arranges them on the kiln's shelves by
   hand, and the result and time are compared with the app's own planner, which works on the
   same pots at the same time in a background worker.
   ============================================================ */

import { useEffect, useMemo, useRef, useState } from "react";
import { Board } from "@/components/challenge/Board";
import { Results } from "@/components/challenge/Results";
import { Setup } from "@/components/challenge/Setup";
import { FootprintThumb } from "@/components/footprint/FootprintThumb";
import { btnGhost, btnGlaze, card } from "@/components/ui/styles";
import { randomPots } from "@/lib/challenge/randomPots";
import { scoreLayout } from "@/lib/challenge/score";
import { kilnGeom } from "@/lib/kilnGeometry";
import { libraryKiln } from "@/lib/kilnLibrary";

export const SETTINGS = { gap: 0.6, headroom: 1, halfShelves: false, shelves: null };
const HISTORY_KEY = "kiln-loader:challenge:v1";

const clock = (ms) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const describe = (pot) => {
  const fp = pot.footprint;
  const size = fp.type === "circle" ? `⌀ ${fp.dia}` : fp.type === "rect" ? `${fp.w} × ${fp.d}` : "oval";
  return `${size} · ${pot.h} cm tall`;
};

export default function ChallengePage() {
  const [phase, setPhase] = useState("setup"); // setup | play | results
  const [config, setConfig] = useState({ kilnId: "km818", count: 20, seed: 123456, player: "" });
  const [pots, setPots] = useState([]);
  const [shelves, setShelves] = useState([{ items: [] }]);
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState(null); // tray pot waiting to be placed
  const [selected, setSelected] = useState(null); // placed pot being adjusted
  const [startedAt, setStartedAt] = useState(0);
  const [finishedAt, setFinishedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [algo, setAlgo] = useState(null); // { status, quickMs, ms, plan, quick }
  const [history, setHistory] = useState([]);
  const worker = useRef(null);

  const kiln = libraryKiln(config.kilnId);
  const potsById = useMemo(() => Object.fromEntries(pots.map((p) => [p.id, p])), [pots]);

  // a shared challenge link (?kiln=…&n=…&seed=…) sets up the same pots
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const k = q.get("kiln"), n = Number(q.get("n")), seed = Number(q.get("seed"));
    setConfig((c) => ({ ...c, ...(libraryKiln(k) ? { kilnId: k } : {}), ...(n > 0 && n <= 120 ? { count: n } : {}), ...(seed > 0 ? { seed } : { seed: Math.floor(Math.random() * 900000) + 100000 }) }));
    try { setHistory(JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]")); } catch { /* no saved games */ }
  }, []);
  useEffect(() => () => worker.current?.terminate(), []);

  // the running clock
  useEffect(() => {
    if (phase !== "play") return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [phase]);

  const start = () => {
    const ps = randomPots(config.count, kiln, config.seed, SETTINGS);
    setPots(ps); setShelves([{ items: [] }]); setActive(0); setPicked(ps[0]?.id ?? null); setSelected(null);
    setAlgo({ status: "running" });
    worker.current?.terminate();
    const w = new Worker(new URL("../../lib/challenge/planWorker.js", import.meta.url));
    worker.current = w;
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === "quick") setAlgo((a) => ({ ...a, quickMs: m.ms, quick: { placed: m.placed, shelves: m.shelves } }));
      else if (m.type === "progress") setAlgo((a) => ({ ...a, ms: m.ms, shelf: m.shelf }));
      else if (m.type === "done") { setAlgo((a) => ({ ...a, status: "done", ms: m.ms, plan: m.plan })); w.terminate(); }
    };
    w.postMessage({ pots: ps, kiln, settings: SETTINGS });
    const t = Date.now();
    setStartedAt(t); setNow(t); setFinishedAt(0);
    setPhase("play");
    window.scrollTo(0, 0);
  };

  const score = useMemo(() => (phase === "setup" ? null : scoreLayout(shelves, potsById, kiln, SETTINGS)), [phase, shelves, potsById, kiln]);
  const placedIds = new Set(shelves.flatMap((s) => s.items.map((it) => it.id)));
  const tray = pots.filter((p) => !placedIds.has(p.id)).sort((a, b) => b.h - a.h);

  const editShelf = (i, fn) => setShelves((ss) => ss.map((s, k) => (k === i ? { ...s, items: fn(s.items) } : s)));
  const place = (x, y) => {
    if (!picked) { setSelected(null); return; }
    editShelf(active, (items) => [...items, { id: picked, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, rot: 0 }]);
    setSelected(picked);
    const next = tray.find((p) => p.id !== picked);
    setPicked(next ? next.id : null);
  };
  const moveTo = (id, x, y) => editShelf(active, (items) => items.map((it) => (it.id === id ? { ...it, x, y } : it)));
  const rotate = (id, by) => editShelf(active, (items) => items.map((it) => (it.id === id ? { ...it, rot: (((it.rot + by) % 360) + 360) % 360 } : it)));
  const backToTray = (id) => { editShelf(active, (items) => items.filter((it) => it.id !== id)); setSelected(null); setPicked(id); };

  const finish = () => {
    const t = Date.now();
    setFinishedAt(t);
    setPhase("results");
    window.scrollTo(0, 0);
  };
  // save the game once the algorithm's answer is in
  const saved = useRef(false);
  useEffect(() => {
    if (phase !== "results" || algo?.status !== "done" || saved.current) return;
    saved.current = true;
    const placed = algo.plan.layers.reduce((n, l) => n + (l.kind === "split" ? l.tall.pots.length + l.tier1.pots.length + l.tier2.pots.length : l.pots.length), 0);
    const rec = {
      id: Date.now(), date: new Date().toISOString().slice(0, 10), player: config.player || "Anonymous", kiln: kiln.name, count: pots.length, seed: config.seed,
      human: { fired: score.fired, shelves: score.shelvesUsed, height: score.usedHeight, ms: finishedAt - startedAt },
      algo: { fired: placed, shelves: algo.plan.layers.length, height: algo.plan.usedHeight, ms: algo.ms },
    };
    setHistory((h) => { const n = [rec, ...h].slice(0, 100); try { localStorage.setItem(HISTORY_KEY, JSON.stringify(n)); } catch { /* full */ } return n; });
  }, [phase, algo, score, config, kiln, pots.length, finishedAt, startedAt]);

  const sel = selected && shelves[active].items.find((it) => it.id === selected);
  const selPot = sel && potsById[sel.id];
  const shelfInfo = score?.perShelf[active];
  const geom = kilnGeom(kiln);

  return (
    <div style={{ minHeight: "100vh", background: "var(--bisque)", color: "var(--ink)", fontFamily: "var(--body)" }}>
      <header style={{ padding: "22px 18px 10px", maxWidth: 980, margin: "0 auto", display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ fontFamily: "var(--display)", fontSize: 28, margin: 0, flex: 1 }}>Human vs algorithm</h1>
        <a href="/" style={{ color: "var(--muted)", fontSize: 14 }}>← Kiln Capture</a>
      </header>

      <main style={{ maxWidth: 980, margin: "0 auto", padding: "6px 18px 60px" }}>
        {phase === "setup" && <Setup config={config} onChange={setConfig} onStart={start} history={history} />}

        {phase === "play" && score && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* status bar */}
            <div style={{ ...card, position: "sticky", top: 8, zIndex: 5, display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", padding: "10px 14px" }}>
              <Stat k="Time" v={clock(now - startedAt)} big />
              <Stat k="Fired" v={`${score.fired} / ${pots.length}`} />
              <Stat k="Shelves" v={score.shelvesUsed} />
              <Stat k="Height" v={`${score.usedHeight.toFixed(1)} / ${kiln.height} cm`} />
              {score.problems > 0 && <span style={{ color: "#B3261E", fontWeight: 700, fontSize: 13 }}>{score.problems} pot{score.problems > 1 ? "s" : ""} break a rule</span>}
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{algo?.status === "done" ? "The algorithm has finished" : "The algorithm is working…"}</span>
              <button style={{ ...btnGlaze, marginLeft: "auto" }} onClick={finish}>I’m done</button>
            </div>

            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
              {/* the shelf */}
              <div style={{ ...card, flex: "1 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  {shelves.map((s, i) => {
                    const info = score.perShelf[i];
                    return (
                      <button key={i} onClick={() => { setActive(i); setSelected(null); }} aria-pressed={i === active}
                        style={{ ...btnGhost, padding: "6px 10px", fontWeight: 700, background: i === active ? "var(--ink)" : "#fff", color: i === active ? "var(--bisque)" : info.fits ? "var(--ink)" : "#B3261E",
                          borderColor: info.bad.size || !info.fits ? "#D21F1F" : "var(--line)" }}>
                        Shelf {i + 1} · {s.items.length}
                      </button>
                    );
                  })}
                  <button style={{ ...btnGhost, padding: "6px 10px" }} onClick={() => { setShelves((ss) => [...ss, { items: [] }]); setActive(shelves.length); setSelected(null); }}>+ Shelf</button>
                  {shelves.length > 1 && !shelves[active].items.length && (
                    <button style={{ ...btnGhost, padding: "6px 10px", color: "var(--muted)" }} onClick={() => { setShelves((ss) => ss.filter((_, k) => k !== active)); setActive(Math.max(0, active - 1)); }}>Remove empty shelf</button>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: shelfInfo && !shelfInfo.fits ? "#B3261E" : "var(--muted)", lineHeight: 1.5 }}>
                  {active === 0 ? "Bottom shelf" : `Shelf ${active + 1}`}
                  {shelfInfo && !shelfInfo.empty && <> · posts above it {shelfInfo.band.toFixed(1)} cm{!shelfInfo.fits && " · doesn’t fit under the lid: these pots won’t be fired"}</>}
                  {shelfInfo?.withPosts ? " · black squares are the posts holding the shelf above" : ""}
                </div>
                <Board kiln={kiln} items={shelves[active].items} potsById={potsById} bad={shelfInfo?.bad} withPosts={shelfInfo?.withPosts}
                  gap={SETTINGS.gap} selectedId={selected} onSelect={(id) => { setSelected(id); }} onTapEmpty={place} onMove={moveTo} />
                <div style={{ fontSize: 12.5, color: "var(--muted)" }}>
                  {picked ? <>Tap the shelf to place <b style={{ color: "var(--ink)" }}>{potsById[picked].label}</b>. Drag pots to move them.</> : tray.length ? "Pick a pot below, then tap the shelf." : "Every pot is on a shelf."}
                  {" "}Rules: stay inside the dashed line (1″ from the wall), and keep {SETTINGS.gap} cm between pots and from posts (the soft halos must not overlap the other pot).
                </div>
                {selPot && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", background: "#FCF3E8", borderRadius: 12, padding: 10 }}>
                    <b>{selPot.label} {selPot.kind}</b>
                    <span style={{ fontSize: 12.5, color: score.perShelf[active].bad.has(sel.id) ? "#B3261E" : "var(--muted)" }}>
                      {score.perShelf[active].bad.get(sel.id) ?? describe(selPot)}
                    </span>
                    {selPot.footprint.type !== "circle" && <>
                      <button style={btnGhost} onClick={() => rotate(sel.id, -15)}>⟲ 15°</button>
                      <button style={btnGhost} onClick={() => rotate(sel.id, 15)}>⟳ 15°</button>
                      <button style={btnGhost} onClick={() => rotate(sel.id, 90)}>90°</button>
                    </>}
                    <button style={btnGhost} onClick={() => backToTray(sel.id)}>Back to tray</button>
                  </div>
                )}
              </div>

              {/* the tray: pots still to place, tallest first */}
              <div style={{ ...card, flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontFamily: "var(--display)", fontSize: 17, fontWeight: 700 }}>To place · {tray.length}</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: "60vh", overflowY: "auto" }}>
                  {tray.map((p) => (
                    <button key={p.id} onClick={() => setPicked(p.id === picked ? null : p.id)} aria-pressed={p.id === picked}
                      style={{ display: "flex", gap: 10, alignItems: "center", textAlign: "left", fontFamily: "inherit", color: "var(--ink)", cursor: "pointer", padding: 6, borderRadius: 12,
                        border: `${p.id === picked ? 2 : 1.5}px solid ${p.id === picked ? "var(--clay)" : "var(--line)"}`, background: p.id === picked ? "#FCF3E8" : "#fff" }}>
                      <FootprintThumb fp={p.footprint} color={p.color} size={40} />
                      <span style={{ fontSize: 13.5 }}><b>{p.label} {p.kind}</b><br /><span style={{ color: "var(--muted)" }}>{describe(p)}</span></span>
                    </button>
                  ))}
                  {!tray.length && <span style={{ fontSize: 13, color: "var(--muted)" }}>Nothing left. Check the red pots, then press “I’m done”.</span>}
                </div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>Shelf {geom.makerShelf ? "is the maker’s" : "fills the chamber"} · kiln {kiln.height} cm tall inside</div>
              </div>
            </div>
          </div>
        )}

        {phase === "results" && score && (
          <Results kiln={kiln} pots={pots} potsById={potsById} shelves={shelves} score={score} humanMs={finishedAt - startedAt} algo={algo}
            player={config.player} history={history} gap={SETTINGS.gap}
            onAgain={() => { saved.current = false; start(); }}
            onNew={() => { saved.current = false; setConfig((c) => ({ ...c, seed: Math.floor(Math.random() * 900000) + 100000 })); setPhase("setup"); }} />
        )}
      </main>
    </div>
  );
}

function Stat({ k, v, big }) {
  return (
    <span style={{ display: "flex", flexDirection: "column" }}>
      <span style={{ fontSize: 10.5, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted)" }}>{k}</span>
      <span style={{ fontWeight: 800, fontSize: big ? 20 : 15, fontVariantNumeric: "tabular-nums" }}>{v}</span>
    </span>
  );
}

