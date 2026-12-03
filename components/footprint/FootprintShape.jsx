import { fpPath } from "@/components/footprint/fpPath";
import { fpArea } from "@/lib/geometry/footprint";

// `halo` (cm, optional): a soft band around the pot showing the clearance it needs. Where two
// halos touch, the pots are exactly the minimum gap apart.
export function FootprintShape({ fp, plc, s, color, faded, label, halo = 0 }) {
  const common = { fill: color, opacity: faded ? 0.42 : 0.88, stroke: "#fff", strokeWidth: 1.5, strokeDasharray: faded ? "5 4" : "0" };
  const outline = (props) => {
    if (fp.type === "circle") return <circle r={(fp.dia / 2) * s} {...props} />;
    if (fp.type === "rect") return <rect x={(-fp.w / 2) * s} y={(-fp.d / 2) * s} width={fp.w * s} height={fp.d * s} rx={2} {...props} />;
    return <path d={fpPath(fp, s)} {...props} />;
  };
  const shape = outline(common);
  const haloShape = halo > 0 && outline({ fill: color, stroke: color, strokeWidth: 2 * halo * s, strokeLinejoin: "round", opacity: faded ? 0.1 : 0.18 });
  const fs = Math.max(8, Math.min(14, Math.sqrt(fpArea(fp)) * s * 0.4));
  return (
    <g transform={`translate(${plc.x * s} ${plc.y * s})`}>
      <g transform={`rotate(${plc.rot})`}>{haloShape}{shape}</g>
      <text textAnchor="middle" dominantBaseline="central" fill={faded ? "var(--ink)" : "#fff"}
        fontSize={fs} fontWeight={700} style={{ fontFamily: "var(--body)" }}>{label}</text>
    </g>
  );
}
