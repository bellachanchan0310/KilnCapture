"use client";

/* 3D view of the loaded kiln, for inspecting the plan one shelf at a time.
   - The shelf being inspected is solid; every other shelf (and what stands on it) is see-through.
   - Scroll, or swipe up and down, to move between shelves.
   - Swipe sideways to turn the kiln about its upright centre line (the only rotation allowed).
   - Pinch, or ctrl + scroll / trackpad pinch, to zoom.
   - Tap a pot to see its name.
   three.js is loaded only when this view is opened. */

import { useEffect, useMemo, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { clipHalfPlane, outlinePoints } from "@/lib/kilnGeometry";
import { buildKilnScene, placedOutline } from "@/lib/kilnScene";

const ELEVATION = 0.72; // radians above the horizon; fixed, so the kiln only turns about its axis
const GHOST = { pot: 0.1, shelf: 0.07, post: 0.08 }; // opacity of shelves not being inspected
const STEP_PX = 56; // vertical swipe distance per shelf
const WHEEL_STEP = 80; // scroll distance per shelf

export function KilnViewer3D({ result, kiln, headroom }) {
  const scene = useMemo(() => buildKilnScene(result, kiln, headroom), [result, kiln, headroom]);
  const levels = scene.levels.length;
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState(null); // { label, h, level }
  const [failed, setFailed] = useState(false);
  const boxRef = useRef(null);
  const labelRef = useRef(null);
  const api = useRef(null); // the live three.js view, set once it has loaded
  const activeRef = useRef(active);
  activeRef.current = active;

  const step = (d) => setActive((a) => {
    const n = Math.min(levels - 1, Math.max(0, a + d));
    if (n !== a) haptic("light");
    return n;
  });
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => { setActive((a) => Math.min(a, Math.max(0, levels - 1))); }, [levels]);

  // build the three.js scene (again whenever the plan changes)
  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    import("three").then((THREE) => {
      if (cancelled || !boxRef.current) return;
      try {
        const view = createView(THREE, boxRef.current, scene, {
          onTap: (hit) => setPicked(hit),
          onStep: (d) => stepRef.current(d),
          label: labelRef,
        });
        api.current = view;
        view.setActive(activeRef.current, true);
        cleanup = () => { view.dispose(); api.current = null; };
      } catch {
        setFailed(true);
      }
    });
    return () => { cancelled = true; cleanup(); };
  }, [scene]);

  useEffect(() => {
    api.current?.setActive(active);
    setPicked((p) => (p && p.level !== active ? null : p));
  }, [active]);
  useEffect(() => { api.current?.setPicked(picked); }, [picked]);

  const lvl = scene.levels[active];
  const name = active === 0 ? (levels === 1 ? "Only shelf" : "Bottom shelf") : active === levels - 1 ? "Top shelf" : `Shelf ${active + 1}`;
  const btn = (label, d, disabled) => (
    <button type="button" aria-label={label} disabled={disabled} onClick={() => step(d)} data-haptic="off"
      style={{ width: 40, height: 40, borderRadius: 12, border: "1.5px solid var(--line)", background: "#fff", color: "var(--ink)", fontSize: 18, fontWeight: 700, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.35 : 1, boxShadow: "0 1px 3px rgba(43,34,28,.12)" }}>
      {d > 0 ? "▲" : "▼"}
    </button>
  );

  if (failed) {
    return (
      <div style={{ padding: 20, textAlign: "center", color: "var(--muted)", fontSize: 14 }}>
        3D view isn&apos;t available on this device (WebGL is off or unsupported). The 2D plan has everything you need.
      </div>
    );
  }

  return (
    <div>
      <div style={{ position: "relative" }}>
        <div ref={boxRef} tabIndex={0} role="application"
          aria-label={`3D kiln view, ${name}. Arrow keys up and down change shelf, left and right turn the kiln, plus and minus zoom.`}
          onKeyDown={(e) => {
            const k = e.key;
            if (k === "ArrowUp") step(1);
            else if (k === "ArrowDown") step(-1);
            else if (k === "ArrowLeft") api.current?.turn(-0.25);
            else if (k === "ArrowRight") api.current?.turn(0.25);
            else if (k === "+" || k === "=") api.current?.zoom(0.85);
            else if (k === "-") api.current?.zoom(1 / 0.85);
            else return;
            e.preventDefault();
          }}
          style={{ position: "relative", width: "100%", height: "min(62vh, 480px)", minHeight: 320, borderRadius: 14, overflow: "hidden", background: "linear-gradient(#F3EADC, #E6D7C1)", touchAction: "none", userSelect: "none", WebkitUserSelect: "none", outline: "none", cursor: "grab" }}>
          <div ref={labelRef} aria-live="polite" style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none", display: picked ? "block" : "none", transform: "translate(-50%, -100%)", whiteSpace: "nowrap", background: "var(--ink)", color: "#fff", fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "5px 11px", boxShadow: "0 2px 6px rgba(0,0,0,.2)", zIndex: 2 }}>
            {picked && <>{picked.label} · {Math.round(picked.h * 10) / 10} cm tall</>}
          </div>
        </div>

        <div style={{ position: "absolute", top: 10, left: 10, background: "rgba(255,255,255,.9)", borderRadius: 10, padding: "6px 10px", fontSize: 12.5, lineHeight: 1.35, pointerEvents: "none", boxShadow: "0 1px 3px rgba(43,34,28,.12)" }}>
          <div style={{ fontWeight: 700 }}>{name}{lvl?.kind === "split" && <span style={{ color: "var(--glaze)" }}> · split</span>}</div>
          <div style={{ color: "var(--muted)" }}>{active + 1} of {levels} · {lvl ? `${lvl.pots.length} pots` : ""}</div>
        </div>
        <div style={{ position: "absolute", top: 10, right: 10, display: "flex", flexDirection: "column", gap: 6 }}>
          {btn("Shelf above", 1, active >= levels - 1)}
          {btn("Shelf below", -1, active <= 0)}
        </div>
        <button type="button" onClick={() => api.current?.reset()}
          style={{ position: "absolute", bottom: 10, right: 10, border: "1.5px solid var(--line)", background: "rgba(255,255,255,.9)", borderRadius: 10, padding: "6px 10px", fontFamily: "inherit", fontSize: 12.5, fontWeight: 600, color: "var(--ink)", cursor: "pointer" }}>
          Reset view
        </button>
      </div>
      <p style={{ fontSize: 12, color: "var(--muted)", textAlign: "center", margin: "8px 0 0" }}>
        Swipe sideways to turn · scroll or swipe up/down to change shelf · pinch to zoom · tap a pot for its name
      </p>
    </div>
  );
}

/* ---------------- three.js view (imperative) ---------------- */

function createView(THREE, box, model, { onTap, onStep, label }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  box.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 2000);
  scene.add(new THREE.HemisphereLight(0xfff6ea, 0x8a7560, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(40, 90, 60);
  scene.add(sun);

  const { W, D, height, shelfT, postSide, chamber, shelf: shelfRegion } = model;
  const wallPts = outlinePoints(chamber, 96), shelfPts = outlinePoints(shelfRegion, 96);
  const toX = (x) => x - W / 2;
  const toZ = (y) => y - D / 2;
  const disposables = [];
  const keep = (o) => { disposables.push(o); return o; };

  // kiln wall in its real shape: outline at the floor and the lid, and the corners of a
  // many-sided or box chamber, faint
  const wallMat = keep(new THREE.LineBasicMaterial({ color: 0x2b221c, transparent: true, opacity: 0.35 }));
  const ring = (y) => {
    const pts = [...wallPts, wallPts[0]].map((p) => new THREE.Vector3(toX(p.x), y, toZ(p.y)));
    scene.add(new THREE.Line(keep(new THREE.BufferGeometry().setFromPoints(pts)), wallMat));
  };
  ring(0);
  ring(height);
  if (chamber.type === "poly") {
    const cornerMat = keep(new THREE.LineBasicMaterial({ color: 0x2b221c, transparent: true, opacity: 0.12 }));
    const segs = chamber.pts.flatMap((p) => [new THREE.Vector3(toX(p.x), 0, toZ(p.y)), new THREE.Vector3(toX(p.x), height, toZ(p.y))]);
    scene.add(new THREE.LineSegments(keep(new THREE.BufferGeometry().setFromPoints(segs)), cornerMat));
  }
  const floorMat = keep(new THREE.MeshBasicMaterial({ color: 0xcfbea5, transparent: true, opacity: 0.5, depthWrite: false }));
  const floorShape = new THREE.Shape(wallPts.map((p) => new THREE.Vector2(toX(p.x), -toZ(p.y))));
  const floor = new THREE.Mesh(keep(new THREE.ShapeGeometry(floorShape)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  // geometry helpers: plan outlines are extruded upward
  const prism = (pts, h) => {
    const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(toX(p.x), -toZ(p.y))));
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 4 });
    g.rotateX(-Math.PI / 2);
    return keep(g);
  };
  // a shelf in its real outline; a half shelf is the front half of it
  const slab = (z, half, mid) => {
    const g = prism(half ? clipHalfPlane(shelfPts, 0, 1, mid) : shelfPts, shelfT);
    g.translate(0, z, 0);
    return g;
  };

  const shelfColor = new THREE.Color(0xd9ccb8);
  const postColor = new THREE.Color(0x4a3d33);
  const halfPostColor = new THREE.Color(0x3e6b62);
  const levelParts = []; // per level: { materials: [{ mat, kind }], pots: [mesh], z }

  const makeMat = (color, kind) => keep(new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, transparent: true, opacity: GHOST[kind], depthWrite: false }));
  const addPost = (p, color, parts) => {
    const g = keep(new THREE.BoxGeometry(postSide, p.h, postSide));
    const m = makeMat(color, "post");
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(toX(p.x), p.z + p.h / 2, toZ(p.y));
    mesh.rotation.y = (-(p.angle || 0) * Math.PI) / 180;
    scene.add(mesh);
    parts.materials.push({ mat: m, kind: "post" });
  };

  const risers = { materials: [] };
  for (const p of model.risers) addPost(p, postColor, risers);

  for (const lvl of model.levels) {
    // the camera looks a little above the shelf, so tall pots stay in view
    const parts = { materials: [], pots: [], z: lvl.top + Math.min(lvl.band, 30) * 0.35 };
    const shelfMat = makeMat(shelfColor, "shelf");
    const shelf = new THREE.Mesh(slab(lvl.z), shelfMat);
    scene.add(shelf);
    parts.materials.push({ mat: shelfMat, kind: "shelf" });
    const edgeMat = keep(new THREE.LineBasicMaterial({ color: 0x8c7a63, transparent: true, opacity: 0.25 }));
    scene.add(new THREE.LineSegments(keep(new THREE.EdgesGeometry(shelf.geometry, 30)), edgeMat));
    parts.materials.push({ mat: edgeMat, kind: "edge" });

    for (const p of lvl.posts) addPost(p, postColor, parts);
    if (lvl.half) {
      const hm = makeMat(shelfColor, "shelf");
      scene.add(new THREE.Mesh(slab(lvl.half.z, true, lvl.half.mid), hm));
      parts.materials.push({ mat: hm, kind: "shelf" });
      for (const p of lvl.half.posts) addPost(p, halfPostColor, parts);
    }
    for (const { pot, plc, z } of lvl.pots) {
      const o = placedOutline(pot.footprint, plc);
      let g;
      if (o.circle) {
        g = keep(new THREE.CylinderGeometry(o.circle, o.circle, pot.h, 40));
        g.translate(toX(o.x), z + pot.h / 2, toZ(o.y));
      } else {
        g = prism(o.pts, pot.h);
        g.translate(0, z, 0);
      }
      const m = makeMat(new THREE.Color(pot.color || "#B54A24"), "pot");
      const mesh = new THREE.Mesh(g, m);
      g.computeBoundingBox();
      const c = new THREE.Vector3();
      g.boundingBox.getCenter(c);
      mesh.userData = { pot, top: new THREE.Vector3(c.x, g.boundingBox.max.y, c.z) };
      scene.add(mesh);
      parts.materials.push({ mat: m, kind: "pot" });
      parts.pots.push(mesh);
    }
    levelParts.push(parts);
  }

  // camera: orbits the inspected shelf about the kiln's upright axis
  // fit: distance at which the whole shelf fits the view's narrower side; zoom scales it
  let fit = Math.max(W, D) * 1.9;
  const cam = { theta: 0, zoom: 1, y: levelParts[0]?.z ?? 0 };
  const ZOOM_MIN = 0.3, ZOOM_MAX = 2.4;
  const clampZoom = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
  const goal = { y: cam.y };
  let vis = levelParts.map(() => 0); // 0 = ghost, 1 = solid; eased toward the goal
  let visGoal = vis.slice();
  let activeIdx = 0;
  let picked = null;

  const applyVis = () => {
    levelParts.forEach((parts, i) => {
      const v = vis[i];
      for (const { mat, kind } of parts.materials) {
        if (kind === "edge") { mat.opacity = 0.25 + 0.35 * v; continue; }
        const solid = v > 0.995;
        mat.opacity = solid ? 1 : GHOST[kind] + (1 - GHOST[kind]) * v;
        if (mat.transparent === solid) { mat.transparent = !solid; mat.depthWrite = solid; mat.needsUpdate = true; }
      }
      for (const mesh of parts.pots) mesh.renderOrder = i === activeIdx ? 0 : 1;
    });
    // risers belong with the bottom shelf
    const v0 = vis[0] ?? 1;
    for (const { mat, kind } of risers.materials) mat.opacity = GHOST[kind] + (1 - GHOST[kind]) * v0;
  };

  let raf = 0;
  const frame = () => {
    raf = 0;
    let moving = false;
    const dy = goal.y - cam.y;
    if (Math.abs(dy) > 0.02) { cam.y += dy * 0.22; moving = true; } else cam.y = goal.y;
    vis = vis.map((v, i) => {
      const d = visGoal[i] - v;
      if (Math.abs(d) < 0.01) return visGoal[i];
      moving = true;
      return v + d * 0.25;
    });
    applyVis();
    const dist = fit * cam.zoom;
    const h = dist * Math.cos(ELEVATION);
    camera.position.set(h * Math.sin(cam.theta), cam.y + dist * Math.sin(ELEVATION), h * Math.cos(cam.theta));
    camera.lookAt(0, cam.y, 0);
    renderer.render(scene, camera);
    placeLabel();
    if (moving) request();
  };
  const request = () => { if (!raf) raf = requestAnimationFrame(frame); };

  const placeLabel = () => {
    const el = label.current;
    if (!el) return;
    if (!picked) { el.style.display = "none"; return; }
    const p = picked.userData.top.clone().project(camera);
    const r = box.getBoundingClientRect();
    el.style.display = "block";
    el.style.left = `${Math.min(r.width - 8, Math.max(8, ((p.x + 1) / 2) * r.width))}px`;
    el.style.top = `${Math.min(r.height - 8, Math.max(92, ((1 - p.y) / 2) * r.height - 8))}px`;
  };

  const resize = () => {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const vHalf = (camera.fov * Math.PI) / 360;
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    fit = (Math.hypot(W, D) / 2) * 1.08 / Math.sin(Math.min(vHalf, hHalf));
    request();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(box);
  resize();

  const zoom = (f) => { cam.zoom = clampZoom(cam.zoom * f); request(); };
  const turn = (a) => { cam.theta += a; request(); };

  // ---- gestures ----
  const el = renderer.domElement;
  const pts = new Map();
  let g = null;
  const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const tap = (e) => {
    const r = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(levelParts[activeIdx]?.pots ?? [], false)[0];
    const pot = hit?.object.userData.pot;
    onTap(pot && !(picked && picked.userData.pot === pot) ? { label: pot.label, h: pot.h, level: activeIdx, id: pot.id } : null);
  };
  const down = (e) => {
    el.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) g = { mode: null, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: performance.now(), acc: 0 };
    else if (pts.size === 2) g = { mode: "pinch", spread: spread(), zoom: cam.zoom };
    box.style.cursor = "grabbing";
  };
  const move = (e) => {
    if (!pts.has(e.pointerId) || !g) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.mode === "pinch") {
      if (pts.size === 2) { cam.zoom = clampZoom((g.zoom * g.spread) / spread()); request(); }
      return;
    }
    if (pts.size !== 1 || g.mode === "done") return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    g.x = e.clientX; g.y = e.clientY;
    if (!g.mode) {
      const tx = e.clientX - g.x0, ty = e.clientY - g.y0;
      if (Math.hypot(tx, ty) < 8) return;
      g.mode = Math.abs(tx) > Math.abs(ty) ? "turn" : "shelf"; // one gesture does one thing
    }
    if (g.mode === "turn") turn(-dx * 0.012);
    else {
      g.acc += dy;
      while (g.acc <= -STEP_PX) { onStep(1); g.acc += STEP_PX; } // swipe up: shelf above
      while (g.acc >= STEP_PX) { onStep(-1); g.acc -= STEP_PX; }
    }
  };
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    if (g && !g.mode && pts.size === 1 && performance.now() - g.t0 < 500) tap(e);
    pts.delete(e.pointerId);
    if (pts.size === 0) { g = null; box.style.cursor = "grab"; }
    else if (g?.mode === "pinch") g = { mode: "done" }; // lifting one finger of a pinch doesn't turn the kiln
  };
  let wheelAcc = 0, wheelLock = 0;
  const wheel = (e) => {
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 300 : 1;
    if (e.ctrlKey) { zoom(Math.exp(e.deltaY * scale * 0.01)); return; } // trackpad pinch
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { turn(-e.deltaX * scale * 0.005); return; }
    const now = performance.now();
    if (now < wheelLock) return;
    wheelAcc += e.deltaY * scale;
    if (Math.abs(wheelAcc) >= WHEEL_STEP) {
      onStep(wheelAcc < 0 ? 1 : -1); // scroll up: shelf above
      wheelAcc = 0;
      wheelLock = now + 320;
    }
  };
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("wheel", wheel, { passive: false });
  el.addEventListener("contextmenu", (e) => e.preventDefault());

  return {
    setActive(i, instant) {
      activeIdx = i;
      visGoal = levelParts.map((_, j) => (j === i ? 1 : 0));
      goal.y = levelParts[i]?.z ?? 0;
      if (instant) { vis = visGoal.slice(); cam.y = goal.y; }
      request();
    },
    setPicked(p) {
      picked = p ? levelParts[p.level]?.pots.find((m) => m.userData.pot.id === p.id) ?? null : null;
      for (const parts of levelParts) for (const m of parts.pots) m.material.emissive?.setHex(m === picked ? 0x332211 : 0x000000);
      request();
    },
    turn,
    zoom,
    reset() { cam.theta = 0; cam.zoom = 1; request(); },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      for (const d of disposables) d.dispose();
      renderer.dispose();
      el.remove();
    },
  };
}
