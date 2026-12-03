import { IN, SHELF_T } from "@/lib/constants";
import { layerAllPots } from "@/lib/packing/planLoad";

export function StackSVG({ result, kiln }) {
  const W = 120;
  const s = 200 / kiln.height;
  let z = kiln.height * s;
  const rows = [];
  z -= IN * s; rows.push({ type: "posts", y: z, h: IN * s });
  for (const layer of result.layers) {
    z -= SHELF_T * s; rows.push({ type: "shelf", y: z, h: SHELF_T * s });
    const bandPx = (layer.band ?? layer.tallest + result.headroom) * s;
    z -= bandPx; rows.push({ type: "pots", y: z, h: bandPx, layer });
  }
  return (
    <svg viewBox={`0 0 ${W} 210`} style={{ width: 130 }}>
      <rect x={8} y={4} width={W - 16} height={kiln.height * s} fill="#EFE4D3" stroke="var(--ink)" strokeWidth={2} rx={4} />
      {rows.map((r, i) =>
        r.type === "shelf" ? (
          <rect key={i} x={12} y={r.y + 4} width={W - 24} height={Math.max(2, r.h)} fill="var(--ink)" />
        ) : r.type === "posts" ? (
          <g key={i}>
            <rect x={20} y={r.y + 4} width={5} height={r.h} fill="var(--ink)" opacity={0.7} />
            <rect x={W - 25} y={r.y + 4} width={5} height={r.h} fill="var(--ink)" opacity={0.7} />
          </g>
        ) : (
          <g key={i}>
            {layerAllPots(r.layer).slice(0, 4).map((p, j) => (
              <rect key={j} x={18 + j * 22} y={r.y + 4 + (r.h - p.h * s)} width={16} height={p.h * s} rx={3} fill={p.color} opacity={0.85} />
            ))}
          </g>
        )
      )}
    </svg>
  );
}
