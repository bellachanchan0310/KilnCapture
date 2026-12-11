"use client";

import { Board } from "@/components/challenge/Board";
import { History, secs } from "@/components/challenge/History";
import { ShelfSVG } from "@/components/plan/ShelfSVG";
import { btnGhost, btnPrimary, card } from "@/components/ui/styles";
import { layerAllPots } from "@/lib/packing/planLoad";

const ROW = { display: "grid", gridTemplateColumns: "minmax(110px, 1.2fr) 1fr 1fr", gap: 8, padding: "8px 0", borderTop: "1px solid var(--line)", alignItems: "baseline", fontVariantNumeric: "tabular-nums" };

// more pots fired wins, then fewer shelves, then less height (the planner's own ranking)
function verdict(h, a) {
  if (h.fired !== a.fired) return h.fired > a.fired ? 1 : -1;
  if (h.shelves !== a.shelves) return h.shelves < a.shelves ? 1 : -1;
  if (Math.abs(h.height - a.height) > 0.05) return h.height < a.height ? 1 : -1;
  return 0;
}

export function Results({ kiln, pots, potsById, shelves, score, humanMs, algo, player, history, gap, onAgain, onNew }) {
  const done = algo?.status === "done";
  const human = { fired: score.fired, shelves: score.shelvesUsed, height: score.usedHeight };
  const plan = done ? algo.plan : null;
  const a = plan ? { fired: plan.layers.reduce((n, l) => n + layerAllPots(l).length, 0), shelves: plan.layers.length, height: plan.usedHeight } : null;
  const v = a ? verdict(human, a) : null;
  const who = player || "You";
  const cell = (better, text) => <span style={{ fontWeight: 800, fontSize: 16, color: better ? "var(--glaze)" : "var(--ink)" }}>{text}{better ? " ✓" : ""}</span>;
  const used = shelves.map((s, i) => ({ s, i, info: score.perShelf[i] })).filter((x) => x.s.items.length);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ ...card, borderWidth: 2, borderColor: v === 1 ? "var(--glaze)" : v === -1 ? "var(--clay)" : "var(--line)", background: v === 1 ? "#F0F5F3" : v === -1 ? "#FCF3E8" : "#fff" }}>
        <div style={{ fontFamily: "var(--display)", fontSize: 26, fontWeight: 900 }}>
          {!done ? "The algorithm is still working…" : v === 1 ? `${who} beat the algorithm!` : v === -1 ? "The algorithm wins this one" : "It’s a draw"}
        </div>
        <div style={{ fontSize: 13.5, color: "var(--muted)", marginTop: 4, lineHeight: 1.5 }}>
          {!done
            ? <>Its quick plan took {secs(algo?.quickMs ?? 0)}; it is now trying to squeeze more pots in{algo?.ms ? ` (${secs(algo.ms)} so far)` : ""}. The comparison appears when it finishes.</>
            : <>Ranked like the planner ranks its own plans: more pots fired first, then fewer shelves, then less height.
              {" "}{humanMs > algo.ms ? `The algorithm was ${Math.max(1, Math.round(humanMs / algo.ms))}× faster.` : `${who} finished ${Math.round(algo.ms / Math.max(humanMs, 1))}× sooner than the algorithm.`}</>}
        </div>

        <div style={{ marginTop: 12 }}>
          <div style={{ ...ROW, borderTop: "none", fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted)" }}>
            <span /> <span>{who}</span> <span>Algorithm</span>
          </div>
          <div style={ROW}><span>Pots fired</span>{cell(a && human.fired > a.fired, `${human.fired} of ${pots.length}`)}{a ? cell(a.fired > human.fired, `${a.fired} of ${pots.length}`) : <span>…</span>}</div>
          <div style={ROW}><span>Shelves</span>{cell(a && human.fired === a.fired && human.shelves < a.shelves, human.shelves)}{a ? cell(a.fired === human.fired && a.shelves < human.shelves, a.shelves) : <span>…</span>}</div>
          <div style={ROW}><span>Kiln height used</span><span>{human.height.toFixed(1)} of {kiln.height} cm</span><span>{a ? `${a.height.toFixed(1)} of ${kiln.height} cm` : "…"}</span></div>
          <div style={ROW}><span>Time</span>{cell(done && humanMs < algo.ms, secs(humanMs))}{done ? cell(algo.ms <= humanMs, `${secs(algo.ms)} (quick plan ${secs(algo.quickMs)})`) : <span>…</span>}</div>
          {score.problems > 0 && <div style={{ ...ROW, color: "#B3261E" }}><span>Rule breaks</span><span>{score.problems} pot{score.problems > 1 ? "s" : ""} not counted</span><span>0</span></div>}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={btnPrimary} onClick={onAgain}>Try the same pots again</button>
        <button style={btnGhost} onClick={onNew}>New game</button>
      </div>

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ ...card, flex: "1 1 340px", minWidth: 0 }}>
          <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{who === "You" ? "Your" : `${who}’s`} shelves</div>
          {used.length === 0 && <span style={{ color: "var(--muted)", fontSize: 13 }}>No pots placed.</span>}
          {used.map(({ s, i, info }) => (
            <div key={i} style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: info.fits ? "var(--ink)" : "#B3261E" }}>
                Shelf {i + 1} · {s.items.length - info.bad.size} of {s.items.length} pots count · posts {info.band.toFixed(1)} cm{!info.fits && " · over the kiln’s height"}
              </div>
              <Board kiln={kiln} items={s.items} potsById={potsById} bad={info.bad} withPosts={info.withPosts} gap={gap} readOnly maxHeight="none" />
            </div>
          ))}
        </div>
        <div style={{ ...card, flex: "1 1 340px", minWidth: 0 }}>
          <div style={{ fontFamily: "var(--display)", fontSize: 18, fontWeight: 700, marginBottom: 8 }}>The algorithm’s shelves</div>
          {!plan && <span style={{ color: "var(--muted)", fontSize: 13 }}>Still working…</span>}
          {plan && plan.layers.map((l, i) => {
            const last = i === plan.layers.length - 1;
            const layer = last ? { ...l, posts: [] } : l;
            return (
              <div key={i} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Shelf {i + 1} · {layerAllPots(l).length} pots · posts {(l.band ?? 0).toFixed(1)} cm · {l.method}</div>
                <ShelfSVG layer={layer} kiln={kiln} index={i} gap={gap} />
              </div>
            );
          })}
          {plan && plan.overflow.length > 0 && <div style={{ fontSize: 13, color: "var(--clay)" }}>{plan.overflow.flatMap(layerAllPots).length} pots didn’t fit in one firing.</div>}
        </div>
      </div>

      <History history={history} />
    </div>
  );
}
