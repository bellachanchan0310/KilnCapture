import { describe, expect, it } from "vitest";
import { applyH, gradients, fitOutline, homography, insideOutline, makeOutline, outlineFromCircle, ringPoints, unitReach } from "@/lib/vision/kilnOutline";

describe("kiln outline in perspective", () => {
  it("solves a homography from four points", () => {
    const src = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    const dst = [{ x: 10, y: 10 }, { x: 50, y: 12 }, { x: 60, y: 70 }, { x: 5, y: 40 }];
    const H = homography(src, dst);
    src.forEach((p, i) => { const q = applyH(H, p); expect(q.x).toBeCloseTo(dst[i].x, 6); expect(q.y).toBeCloseTo(dst[i].y, 6); });
  });
  it("places the handles on the outline", () => {
    expect(unitReach(8, 0)).toBeCloseTo(Math.cos(Math.PI / 8), 9); // flat sides face right for an octagon
    expect(unitReach(8, Math.PI / 8)).toBeCloseTo(1, 9); // a corner
    const o = outlineFromCircle(100, 100, 50, 0, 8);
    expect(insideOutline(o, { x: 100, y: 100 })).toBe(true);
    expect(insideOutline(o, { x: 100 + 50 * Math.cos(Math.PI / 8) + 1, y: 100 })).toBe(false);
  });

  // a synthetic photo: a 12-sided wall seen at a slant, a few nested courses, some round pots
  const W = 320, H = 300;
  // a synthetic photo: the shelf (dark) inside a slanted 12-sided wall of light bricks, with
  // thin joint lines between brick courses further out, and a few light round pots
  const draw = (wall) => {
    const data = new Uint8ClampedArray(W * H * 4);
    const scaled = (k) => makeOutline(wall.q.map((p) => ({ x: wall.cx + (p.x - wall.cx) * k, y: wall.cy + (p.y - wall.cy) * k })), 12);
    const joints = [1.12, 1.13, 1.25, 1.26].map(scaled);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = insideOutline(wall, { x, y }) ? 90 : 205;
      if (v > 100 && (insideOutline(joints[1], { x, y }) && !insideOutline(joints[0], { x, y }) || insideOutline(joints[3], { x, y }) && !insideOutline(joints[2], { x, y }))) v = 150;
      for (const [px, py, r] of [[150, 120, 22], [200, 170, 25], [120, 180, 18]]) if (Math.hypot(x - px, y - py) < r) v = 235;
      const i = 4 * (y * W + x); data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
    }
    return data;
  };
  const shrink = (data, f) => {
    const w = Math.round(W / f), h = Math.round(H / f), out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) out[4 * (y * w + x) + c] = data[4 * (Math.floor(y * f) * W + Math.floor(x * f)) + c];
    return gradients(out, w, h);
  };

  const fitError = (wall) => {
    const img = draw(wall);
    const r = fitOutline(shrink(img, 2), gradients(img, W, H), 12, null, null);
    // corners may be numbered from a different one (a 12-sided outline looks the same turned
    // by a twelfth), so measure from each found corner to the true outline
    const want = ringPoints(wall, 12).flatMap((a, i, arr) => {
      const b = arr[(i + 1) % arr.length];
      return Array.from({ length: 20 }, (_, t) => ({ x: a.x + ((b.x - a.x) * t) / 20, y: a.y + ((b.y - a.y) * t) / 20 }));
    });
    return Math.max(...ringPoints(r.outline, 12).map((p) => Math.min(...want.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));
  };

  it("finds a wall seen at a slant: the innermost course, in perspective", () => {
    const wall = makeOutline([{ x: 255, y: 150 }, { x: 165, y: 235 }, { x: 70, y: 152 }, { x: 160, y: 70 }], 12);
    expect(fitError(wall)).toBeLessThan(3.5); // pixels (under 2%), on a wall about 180 px across
  });

  it("finds a wall with strong keystone perspective (far side looks narrower)", () => {
    // a straight-down wall, then warped so the top is 25% narrower than the bottom
    const flat = outlineFromCircle(160, 150, 92, 0, 12, 0.85);
    const warp = (p) => ({ x: 160 + (p.x - 160) * (1 + 0.14 * (p.y - 150) / 92), y: p.y });
    const corners = ringPoints(flat, 12).map(warp);
    // the warped wall as an outline: its handles are the warped handles of the flat one
    const wall = makeOutline(flat.q.map(warp), 12);
    expect(Math.max(...ringPoints(wall, 12).map((p, i) => Math.hypot(p.x - corners[i].x, p.y - corners[i].y)))).toBeLessThan(6);
    expect(fitError(wall)).toBeLessThan(3.5);
  });
});
