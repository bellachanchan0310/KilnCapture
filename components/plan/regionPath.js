// SVG path for a kiln region (see lib/kilnGeometry) at `s` px per cm
export function regionPath(region, s) {
  if (region.type === "circle") {
    const { cx, cy, r } = region;
    return `M${(cx - r) * s},${cy * s} a${r * s},${r * s} 0 1,0 ${2 * r * s},0 a${r * s},${r * s} 0 1,0 ${-2 * r * s},0 Z`;
  }
  return region.pts.map((p, i) => `${i ? "L" : "M"}${(p.x * s).toFixed(2)},${(p.y * s).toFixed(2)}`).join(" ") + " Z";
}
