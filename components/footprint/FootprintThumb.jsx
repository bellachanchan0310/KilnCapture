import { fpPath } from "@/components/footprint/fpPath";
import { fpMaxDim } from "@/lib/geometry/footprint";

export function FootprintThumb({ fp, color, size = 46 }) {
  const m = fpMaxDim(fp) || 1;
  const s = (size - 8) / m;
  return (
    <svg width={size} height={size} viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
      style={{ background: "#EFE4D3", borderRadius: 10, border: "1.5px solid var(--line)", flexShrink: 0 }}>
      {fp.type === "circle" && <circle r={(fp.dia / 2) * s} fill={color} opacity={0.85} />}
      {fp.type === "rect" && <rect x={(-fp.w / 2) * s} y={(-fp.d / 2) * s} width={fp.w * s} height={fp.d * s} rx={2} fill={color} opacity={0.85} />}
      {fp.type === "poly" && <path d={fpPath(fp, s)} fill={color} opacity={0.85} />}
    </svg>
  );
}
