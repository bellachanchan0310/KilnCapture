import { cmIn } from "@/lib/format";

// "⌀ 45.0 cm · 17.7″ · height …" style one-liner for a kiln's interior
export const kilnSize = (k) => `${k.shape === "round" ? `⌀ ${cmIn(k.dia)}` : `${k.w} × ${k.d} cm`} · height ${cmIn(k.height)}`;
