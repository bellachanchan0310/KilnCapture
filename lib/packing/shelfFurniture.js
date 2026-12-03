import { POST_R, POST_SIDE } from "@/lib/constants";

/* ---------------- Shelf furniture ---------------- */

// Posts are 1" squares turned so a flat face is toward the nearest wall (never a corner):
// in a round kiln each post is turned to its own angle around the centre; in a rectangular
// kiln, and for half-shelf posts along the middle edge, they sit square to the walls.
// `angle` is in degrees; `r` (bounding circle + gap/2) is kept for callers that want a quick bound.
export function postObstacles(kiln, gap) {
  const r = POST_R + gap / 2;
  const margin = 0.4;
  if (kiln.shape === "round") {
    const R = kiln.dia / 2;
    const rad = R - POST_SIDE / 2 - margin; // flat face toward the wall, so it can sit this close
    return [45, 135, 225, 315].map((deg) => ({
      x: R + rad * Math.cos((deg * Math.PI) / 180),
      y: R + rad * Math.sin((deg * Math.PI) / 180),
      r, angle: deg, post: true,
    }));
  }
  const inset = POST_SIDE / 2 + margin;
  return [
    { x: inset, y: inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: inset, r, angle: 0, post: true },
    { x: inset, y: kiln.d - inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: kiln.d - inset, r, angle: 0, post: true },
  ];
}

export function halfPostObstacles(kiln, gap) {
  const r = POST_R + gap / 2;
  const m = 0.4;
  if (kiln.shape === "round") {
    const R = kiln.dia / 2;
    const rad = R - POST_SIDE / 2 - m;
    const edgeY = R + POST_SIDE / 2 + m + 0.3;
    return [
      { x: R - R * 0.5, y: edgeY, r, angle: 0, post: true },
      { x: R + R * 0.5, y: edgeY, r, angle: 0, post: true },
      { x: R + rad * Math.cos(Math.PI / 3), y: R + rad * Math.sin(Math.PI / 3), r, angle: 60, post: true },
      { x: R + rad * Math.cos((2 * Math.PI) / 3), y: R + rad * Math.sin((2 * Math.PI) / 3), r, angle: 120, post: true },
    ];
  }
  const inset = POST_SIDE / 2 + m;
  return [
    { x: inset, y: kiln.d / 2 + inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: kiln.d / 2 + inset, r, angle: 0, post: true },
    { x: inset, y: kiln.d - inset, r, angle: 0, post: true },
    { x: kiln.w - inset, y: kiln.d - inset, r, angle: 0, post: true },
  ];
}
