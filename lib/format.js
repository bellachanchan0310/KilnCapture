import { IN } from "@/lib/constants";
import { fpLongSideCm } from "@/lib/geometry/footprint";

/* ---------------- UI helpers ---------------- */

export const cmIn = (cm) => `${cm.toFixed(1)} cm · ${(cm / IN).toFixed(1)}″`;
export const today = () => new Date().toISOString().slice(0, 10);

export const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const sizeLine = (pot) => {
  const fp = pot.footprint;
  const across = fp.type === "circle" ? `⌀ ${+fp.dia.toFixed(1)}` : fp.type === "rect" ? `${+fp.w.toFixed(1)} × ${+fp.d.toFixed(1)}` : `${+fpLongSideCm(fp).toFixed(1)} across`;
  return `${across} · ${+(+pot.h).toFixed(1)} cm tall`;
};
