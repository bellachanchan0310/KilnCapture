"use client";

import { useState } from "react";
import { History } from "@/components/challenge/History";
import { KilnShapeIcon } from "@/components/kiln/KilnShapeIcon";
import { kilnSize } from "@/components/kiln/kilnSize";
import { btnGhost, btnPrimary, card, inputStyle, labelStyle } from "@/components/ui/styles";
import { FRONT_LOADERS, TOP_LOADERS, libraryKiln } from "@/lib/kilnLibrary";

const nameOf = (k) => `${k.brand} ${k.model}`;

// Choose the kiln, how many pots, and the pots' code (the same code gives the same pots).
export function Setup({ config, onChange, onStart, history }) {
  const kiln = libraryKiln(config.kilnId);
  const [copied, setCopied] = useState(false);
  const set = (patch) => onChange({ ...config, ...patch });
  const link = () => {
    const url = `${window.location.origin}/challenge?kiln=${config.kilnId}&n=${config.count}&seed=${config.seed}`;
    navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => window.prompt("Challenge link", url));
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <p style={{ color: "var(--muted)", fontSize: 14.5, lineHeight: 1.55, margin: 0, maxWidth: 640 }}>
        You get a random set of pots and a kiln. Arrange them on as few shelves as you can, following the same rules the app’s planner uses. The planner works on the same pots at the same time, out of sight. When you press “I’m done”, you see who fired more pots, on how many shelves, and how long each took.
      </p>
      <div style={{ ...card, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label style={labelStyle}>
            Your name
            <input value={config.player} onChange={(e) => set({ player: e.target.value })} placeholder="For the score table" style={{ ...inputStyle, width: 190 }} />
          </label>
          <label style={labelStyle}>
            Kiln
            <select value={config.kilnId} onChange={(e) => set({ kilnId: e.target.value })} style={{ ...inputStyle, padding: "9px 10px", fontSize: 14, maxWidth: 260 }}>
              <optgroup label="Top loaders">{TOP_LOADERS.map((k) => <option key={k.id} value={k.id}>{nameOf(k)}</option>)}</optgroup>
              <optgroup label="Front loaders">{FRONT_LOADERS.map((k) => <option key={k.id} value={k.id}>{nameOf(k)}</option>)}</optgroup>
            </select>
          </label>
          <span style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, color: "var(--muted)" }}>
            <KilnShapeIcon kiln={kiln} size={40} />{kilnSize(kiln)}
          </span>
        </div>
        <label style={labelStyle}>
          Number of pots: <b style={{ color: "var(--ink)", fontSize: 16 }}>{config.count}</b>
          <input type="range" min={5} max={80} step={1} value={config.count} onChange={(e) => set({ count: Number(e.target.value) })} style={{ width: "min(420px, 100%)" }} />
        </label>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 13.5 }}>
          <span>Pots code <b style={{ fontVariantNumeric: "tabular-nums" }}>{config.seed}</b></span>
          <button style={btnGhost} onClick={() => set({ seed: Math.floor(Math.random() * 900000) + 100000 })}>New random pots</button>
          <button style={btnGhost} onClick={link}>{copied ? "Link copied" : "Copy challenge link"}</button>
          <span style={{ color: "var(--muted)", fontSize: 12.5 }}>Same kiln, number and code = the same pots, so people can be compared fairly.</span>
        </div>
        <button style={{ ...btnPrimary, alignSelf: "flex-start", fontSize: 17, padding: "13px 26px" }} onClick={onStart}>Start: the clock starts now</button>
      </div>
      <History history={history} />
    </div>
  );
}
