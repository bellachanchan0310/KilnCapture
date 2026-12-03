import { fpPath } from "@/components/footprint/fpPath";
import { fpArea, fpMaxDim } from "@/lib/geometry/footprint";

export function ShapePreview({ fp }) {
  const m = fpMaxDim(fp) || 1;
  const s = 140 / m;
  const style = { fill: "var(--glaze)", opacity: 0.7, stroke: "var(--ink)", strokeWidth: 1.5 };
  return (
    <svg width={170} height={170} viewBox="-85 -85 170 170">
      {fp.type === "circle" && <circle r={(fp.dia / 2) * s} {...style} />}
      {fp.type === "rect" && <rect x={(-fp.w / 2) * s} y={(-fp.d / 2) * s} width={fp.w * s} height={fp.d * s} rx={2} {...style} />}
      {fp.type === "poly" && <path d={fpPath(fp, s)} {...style} />}
      <text y={80} textAnchor="middle" fontSize={11} fill="var(--muted)" style={{ fontFamily: "var(--body)" }}>
        {fpArea(fp).toFixed(0)} cm² footprint
      </text>
    </svg>
  );
}
