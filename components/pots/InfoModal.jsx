import { FootprintThumb } from "@/components/footprint/FootprintThumb";
import { Num } from "@/components/ui/Num";
import { Txt } from "@/components/ui/Txt";
import { btnGhost, card, inputStyle, labelStyle } from "@/components/ui/styles";
import { describeFp } from "@/lib/geometry/footprint";
import { scalePoly } from "@/lib/geometry/polygon";

/* ---------------- Pot info panel ---------------- */

export function InfoModal({ pot, count, label, onChange, onClose, onRemove }) {
  const fp = pot.footprint;
  const setFp = (patch) => onChange({ footprint: { ...fp, ...patch } });
  const setOwner = (patch) => onChange({ owner: { ...pot.owner, ...patch } });
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(30,22,16,0.55)", zIndex: 50, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "3vh 14px 14px", backdropFilter: "blur(3px)" }}>
      <div style={{ background: "var(--bisque)", borderRadius: 22, width: "min(560px, 100%)", maxHeight: "94vh", overflowY: "auto", padding: 22, border: "1.5px solid var(--line)", boxShadow: "0 30px 60px rgba(43,34,28,0.35)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14 }}>
          <h2 style={{ fontFamily: "var(--display)", fontSize: 26, margin: 0 }}>{pot.name || label}{count > 1 ? ` × ${count}` : ""}</h2>
          <button onClick={onClose} style={btnGhost}>Done</button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {/* identity */}
          <div style={card}>
            <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
              <FootprintThumb fp={fp} color={pot.color} size={64} />
              <Txt label="Name" value={pot.name || ""} placeholder={label} onChange={(v) => onChange({ name: v || null })} />
            </div>
            {count > 1 && (
              <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "10px 0 0" }}>
                {count} identical pieces. Changes here apply to all of them.
              </p>
            )}
          </div>

          {/* dimensions */}
          <div style={card}>
            <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 10 }}>Dimensions</div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
              {fp.type === "circle" && <Num label="Widest Ø" value={fp.dia} onChange={(v) => setFp({ dia: v })} step={0.1} min={0.1} />}
              {fp.type === "rect" && (
                <>
                  <Num label="Width" value={fp.w} onChange={(v) => setFp({ w: v })} step={0.1} min={0.1} />
                  <Num label="Depth" value={fp.d} onChange={(v) => setFp({ d: v })} step={0.1} min={0.1} />
                </>
              )}
              {fp.type === "poly" && (
                <label style={labelStyle}>
                  Resize traced shape
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input type="number" step={1} min={10} value={fp.scale ?? 100}
                      onChange={(e) => {
                        const pct = parseFloat(e.target.value) || 100;
                        setFp({ scale: pct, pts: scalePoly(fp.basePts || fp.pts, pct / 100) });
                      }} style={{ ...inputStyle, width: 80 }} />
                    <span style={{ fontSize: 12, textTransform: "none" }}>%</span>
                  </span>
                </label>
              )}
              <Num label="Height" value={pot.h} onChange={(v) => onChange({ h: v })} step={0.1} min={0.1} />
            </div>
            <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "10px 0 0" }}>
              Footprint: {describeFp(fp)} · {pot.h} cm tall
            </p>
          </div>

          {/* photos */}
          {(pot.photo || pot.heightPhoto) && (
            <div style={card}>
              <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 10 }}>Original capture</div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {pot.photo && (
                  <figure style={{ margin: 0 }}>
                    <img src={pot.photo} alt="top-down" style={{ width: 150, borderRadius: 12, border: "1.5px solid var(--line)", display: "block" }} />
                    <figcaption style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>top-down</figcaption>
                  </figure>
                )}
                {pot.heightPhoto && (
                  <figure style={{ margin: 0 }}>
                    <img src={pot.heightPhoto} alt="side" style={{ width: 150, borderRadius: 12, border: "1.5px solid var(--line)", display: "block" }} />
                    <figcaption style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>side (height)</figcaption>
                  </figure>
                )}
              </div>
            </div>
          )}

          {/* owner details */}
          <div style={card}>
            <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 10 }}>Owner details</div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
              <Txt label="Name" value={pot.owner.name} onChange={(v) => setOwner({ name: v })} placeholder="who made it" />
              <Txt label="Contact" value={pot.owner.contact} onChange={(v) => setOwner({ contact: v })} placeholder="phone / email" />
              <Txt label="Date" type="date" value={pot.owner.date} onChange={(v) => setOwner({ date: v })} width={140} />
            </div>
          </div>

          {/* firing history */}
          <div style={card}>
            <div style={{ fontFamily: "var(--display)", fontSize: 17, marginBottom: 8 }}>Firing history</div>
            {pot.firings.length === 0 ? (
              <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>Not fired yet. Dates are added automatically when you log a firing from the load plan.</p>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {pot.firings.map((d, i) => (
                  <span key={i} style={{ background: "var(--ink)", color: "var(--bisque)", borderRadius: 20, padding: "4px 12px", fontSize: 13, display: "inline-flex", alignItems: "center", gap: 6 }}>
                    🔥 {d}
                    <button aria-label={`remove firing on ${d}`} onClick={() => onChange({ firings: pot.firings.filter((_, j) => j !== i) })}
                      style={{ background: "none", border: "none", color: "var(--bisque)", cursor: "pointer", fontSize: 13, padding: 0 }}>✕</button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* destructive action kept away from everyday controls (undo is offered afterwards) */}
          <button data-haptic="warning" onClick={() => { onRemove(); onClose(); }} style={{ ...btnGhost, color: "var(--clay)", borderColor: "var(--clay)", alignSelf: "flex-start", marginTop: 6 }}>
            {count > 1 ? `Remove all ${count}` : "Remove this pot"}
          </button>
        </div>
      </div>
    </div>
  );
}
