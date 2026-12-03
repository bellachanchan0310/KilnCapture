// Minimal SVG of one shelf, for eyeballing gaps.
import { placedShape } from "@/lib/packing/exactClearance";
import { postObstacles } from "@/lib/packing/shelfFurniture";
import { shapeKey } from "@/lib/packing/shapeKey";
import { POST_SIDE, WALL_CLEAR } from "@/lib/constants";

export function drawShelf(layer, kiln, title) {
  const s = 12, W = kiln.shape === "round" ? kiln.dia : kiln.w, D = kiln.shape === "round" ? kiln.dia : kiln.d;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W * s + 20}" height="${D * s + 50}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/><text x="10" y="22" font-size="16">${title}</text><g transform="translate(10,40)">`];
  if (kiln.shape === "round") {
    out.push(`<circle cx="${(W / 2) * s}" cy="${(W / 2) * s}" r="${(W / 2) * s}" fill="#f3ece2" stroke="#333"/>`);
    out.push(`<circle cx="${(W / 2) * s}" cy="${(W / 2) * s}" r="${(W / 2 - WALL_CLEAR) * s}" fill="none" stroke="#bbb" stroke-dasharray="4 4"/>`);
  } else {
    out.push(`<rect width="${W * s}" height="${D * s}" fill="#f3ece2" stroke="#333"/><rect x="${WALL_CLEAR * s}" y="${WALL_CLEAR * s}" width="${(W - 2 * WALL_CLEAR) * s}" height="${(D - 2 * WALL_CLEAR) * s}" fill="none" stroke="#bbb" stroke-dasharray="4 4"/>`);
  }
  if (layer.hasPostsAbove) for (const p of postObstacles(kiln, 0)) out.push(`<rect x="${(p.x - POST_SIDE / 2) * s}" y="${(p.y - POST_SIDE / 2) * s}" width="${POST_SIDE * s}" height="${POST_SIDE * s}" transform="rotate(${p.angle} ${p.x * s} ${p.y * s})" fill="#222"/>`);
  layer.pots.forEach((pot, i) => {
    const q = layer.placements[i], fp = pot.footprint;
    if (fp.type === "circle") { out.push(`<circle cx="${q.x * s}" cy="${q.y * s}" r="${(fp.dia / 2) * s}" fill="#c4552d" fill-opacity="0.75" stroke="#7a2e14"/>`); return; }
    const S = placedShape(pot, shapeKey(fp), Math.round(q.rot * 1000) / 1000, q.x, q.y);
    out.push(`<polygon points="${S.loc.map((p) => `${((p.x + q.x) * s).toFixed(1)},${((p.y + q.y) * s).toFixed(1)}`).join(" ")}" fill="#3e6b62" fill-opacity="0.75" stroke="#1e3b34"/>`);
  });
  out.push("</g></svg>");
  return out.join("");
}
