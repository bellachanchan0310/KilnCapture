import { fpPath } from "@/components/footprint/fpPath";
import { fpArea } from "@/lib/geometry/footprint";

export function FootprintShape({ fp, plc, s, color, faded, label }) {
  const common = { fill: color, opacity: faded ? 0.42 : 0.88, stroke: "#fff", strokeWidth: 1.5, strokeDasharray: faded ? "5 4" : "0" };
  let shape;
  if (fp.type === "circle") shape = <circle r={(fp.dia / 2) * s} {...common} />;
  else if (fp.type === "rect") shape = <rect x={(-fp.w / 2) * s} y={(-fp.d / 2) * s} width={fp.w * s} height={fp.d * s} rx={2} {...common} />;
  else shape = <path d={fpPath(fp, s)} {...common} />;
  const fs = Math.max(8, Math.min(14, Math.sqrt(fpArea(fp)) * s * 0.4));
  return (
    <g transform={`translate(${plc.x * s} ${plc.y * s})`}>
      <g transform={`rotate(${plc.rot})`}>{shape}</g>
      <text textAnchor="middle" dominantBaseline="central" fill={faded ? "var(--ink)" : "#fff"}
        fontSize={fs} fontWeight={700} style={{ fontFamily: "var(--body)" }}>{label}</text>
    </g>
  );
}
