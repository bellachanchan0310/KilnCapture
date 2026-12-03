/* ---------------- Footprint rendering ---------------- */

export function fpPath(fp, s) {
  if (fp.type === "poly") return fp.pts.map((p, i) => `${i ? "L" : "M"}${(p.x * s).toFixed(1)},${(p.y * s).toFixed(1)}`).join(" ") + " Z";
  return null;
}
