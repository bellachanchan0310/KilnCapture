import { regionPath } from "@/components/plan/regionPath";
import { kilnGeom } from "@/lib/kilnGeometry";

// The kiln seen from above: its wall and its shelf, drawn to scale in a small square.
export function KilnShapeIcon({ kiln, size = 44 }) {
  // nothing to draw while a custom kiln's sizes are still being typed
  if (!(kiln.shape === "rect" ? kiln.w > 0 && kiln.d > 0 : kiln.dia > 0)) return null;
  const g = kilnGeom(kiln);
  const s = (size - 4) / Math.max(g.W, g.D);
  return (
    <svg width={size} height={size} viewBox={`-2 -2 ${size} ${size}`} aria-hidden="true" style={{ flexShrink: 0 }}>
      <g transform={`translate(${(size - 4 - g.W * s) / 2} ${(size - 4 - g.D * s) / 2})`}>
        <path d={regionPath(g.chamber, s)} fill="#DCCBB2" stroke="var(--ink)" strokeWidth={1.5} strokeLinejoin="round" />
        <path d={regionPath(g.shelf, s)} fill="#EFE4D3" stroke="#B9A588" strokeWidth={0.75} strokeLinejoin="round" />
      </g>
    </svg>
  );
}
