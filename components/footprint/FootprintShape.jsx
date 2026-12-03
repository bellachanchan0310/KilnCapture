import { fpPath } from "@/components/footprint/fpPath";

// `halo` (cm, optional): a soft band around the pot showing the clearance it needs. Where two
// halos touch, the pots are exactly the minimum gap apart.
// Names are not drawn here: they rarely fit inside the shape. Pass `onSelect` to make the pot
// tappable; the parent shows the name of the `selected` pot as a callout.
export function FootprintShape({ fp, plc, s, color, faded, label, halo = 0, selected = false, onSelect }) {
  const common = {
    fill: color, opacity: faded ? 0.42 : 0.88,
    stroke: selected ? "var(--ink)" : "#fff", strokeWidth: selected ? 2.5 : 1.5,
    strokeDasharray: faded && !selected ? "5 4" : "0",
  };
  const outline = (props) => {
    if (fp.type === "circle") return <circle r={(fp.dia / 2) * s} {...props} />;
    if (fp.type === "rect") return <rect x={(-fp.w / 2) * s} y={(-fp.d / 2) * s} width={fp.w * s} height={fp.d * s} rx={2} {...props} />;
    return <path d={fpPath(fp, s)} {...props} />;
  };
  const shape = outline(common);
  const haloShape = halo > 0 && outline({ fill: color, stroke: color, strokeWidth: 2 * halo * s, strokeLinejoin: "round", opacity: faded ? 0.1 : 0.18 });
  const interactive = onSelect
    ? {
        role: "button", tabIndex: 0, "aria-label": label, "aria-pressed": selected,
        style: { cursor: "pointer", outline: "none" },
        onClick: (e) => { e.stopPropagation(); onSelect(); },
        onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(); } },
      }
    : {};
  return (
    <g transform={`translate(${plc.x * s} ${plc.y * s})`} {...interactive}>
      <title>{label}</title>
      <g transform={`rotate(${plc.rot})`}>{haloShape}{shape}</g>
    </g>
  );
}
