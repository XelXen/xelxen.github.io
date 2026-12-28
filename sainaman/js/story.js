// The six objects in the story, each one a small working thing.
// Every maker returns { obj, w, d, h, size when apart, update(dt, time, state) }.
import * as T from "./three.js?v=2";
import { Assembly, C, Q, arc, ball, box, clamp, comp, cyl, damp, dome, extrude, lathe, mix, pcb, rect, rng, round, shape, smooth, spring, tone, torus, travel, tube } from "./kit.js?v=2";
import { TALL, W as WIDE, makeRecovery } from "./recovery.js?v=2";

export const wrap = (...meshes) => { const g = new T.Group(); g.add(...meshes); return g; };
export const canvasTex = (w, h, draw, how) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", how); draw(x, w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.redraw = (f) => { f(x, w, h); t.needsUpdate = true; }; return t; };

// ---------- before 8: the toy car ----------

export function car(S) {
  const a = new Assembly(3), dk = tone(S, 0.62), wheelX = 0.93;
  const prof = round([[-1.52, 0.3], ...arc(-wheelX, 0.3, 0.4, Math.PI, 0, 14), ...arc(wheelX, 0.3, 0.4, Math.PI, 0, 14), [1.56, 0.3], [1.6, 0.62], [1.42, 0.84], [0.72, 0.92], [-1.38, 0.96], [-1.58, 0.72]], 0.09, 4);
  const inner = round([[-1.44, 0.4], [-1.36, 0.4], [-1.36, 0.76], [-0.45, 0.76], [-0.45, 0.4], [0.45, 0.4], [0.45, 0.76], [1.36, 0.72], [1.36, 0.4], [1.48, 0.4], [1.48, 0.62], [1.36, 0.76], [0.7, 0.83], [-1.34, 0.87], [-1.48, 0.7]], 0.03, 2);
  for (const s of [-1, 1]) a.part({ out: [s * 0.12, 0.05, s > 0 ? 1.55 : -2.3], spin: [s * 0.12, 0, 0], late: 0.25 }, () => { a.add(extrude(shape(prof), 0.13, 0.05, 3), S, { p: [0, 0, s * 0.62] }); a.add(box(0.3, 0.03, 0.04, 0.012), dk, { p: [-0.12, 0.72, s * 0.7] }); a.add(box(0.012, 0.5, 0.02, 0.004), dk, { p: [0.42, 0.6, s * 0.684] }); });
  a.part({ out: [-0.1, 0.95, -1.15], spin: [-0.25, 0, 0.05], late: 0.12 }, () => a.add(extrude(shape(prof, [inner]), 1.16, 0.02, 2), S));
  a.part({ out: [-0.2, 1.75, -1.0], spin: [-0.2, 0.1, -0.1] }, () => { // cabin
    const cab = round([[-1.02, 0.88], [0.72, 0.88], [0.34, 1.42], [-0.72, 1.46]], 0.12, 5);
    a.add(extrude(shape(cab), 1.06, 0.1, 4), S);
    for (const s of [-1, 1]) for (const w of [[[-0.8, 0.98], [-0.22, 0.98], [-0.22, 1.34], [-0.62, 1.34]], [[-0.12, 0.98], [0.5, 0.98], [0.26, 1.32], [-0.12, 1.34]]]) a.add(extrude(shape(round(w, 0.05, 4)), 0.03, 0.01), dk, { p: [0, 0, s * 0.53], rough: 0.12 });
    a.add(box(0.02, 0.48, 0.82, 0.01), dk, { p: [0.55, 1.15, 0], q: [0, 0, 0.6], rough: 0.12 }); a.add(box(0.02, 0.4, 0.78, 0.01), dk, { p: [-0.89, 1.18, 0], q: [0, 0, -0.48], rough: 0.12 });
  });
  a.part({ out: [0, 0.02, 0] }, () => { a.add(box(2.8, 0.05, 1.02, 0.02), "#2b52d6", { p: [0, 0.3, 0], rough: 0.5 }); for (const x of [-wheelX, wheelX]) a.add(cyl(0.035, 1.5, { seg: 12 }), C.steel, { p: [x, 0.3, 0], q: [Q, 0, 0], metal: 1, rough: 0.28 }); });
  for (const x of [-wheelX, wheelX]) for (const s of [-1, 1]) {
    a.part({ out: [x * 0.12, 0, s * 0.62], late: 0.1 }, () => a.add(lathe([[0.16, -0.12], [0.27, -0.12], [0.31, -0.07], [0.31, 0.07], [0.27, 0.12], [0.16, 0.12], [0.16, -0.12]], 36), dk, { p: [x, 0.31, s * 0.66], q: [Q, 0, 0], rough: 0.7 }));
    a.part({ out: [x * 0.12, 0, s * 1.0], spin: [0, 0, 1.2], late: 0.3 }, () => { a.add(cyl(0.165, 0.15, { seg: 28 }), S, { p: [x, 0.31, s * 0.69], q: [Q, 0, 0] }); a.add(cyl(0.05, 0.04, { seg: 16 }), dk, { p: [x, 0.31, s * 0.78], q: [Q, 0, 0] }); for (let i = 0; i < 5; i++) a.add(cyl(0.024, 0.02, { seg: 10 }), dk, { p: [x + Math.cos(i * 1.257) * 0.1, 0.31 + Math.sin(i * 1.257) * 0.1, s * 0.77], q: [Q, 0, 0] }); });
  }
  // What was in it.
  a.at([-0.9, 0.33, 0], [0, 0, 0], () => {
    a.part({ out: [-0.35, 0.9, 0.1], spin: [0.3, 0.9, 0] }, () => a.at([0.1, 0, 0.16], [0, Q, 0], () => comp.motor(a, 0.17, 0.36)));
    a.part({ out: [-0.6, 1.35, -0.25], spin: [0.8, 0.2, 0.5], late: 0.2 }, () => a.at([-0.2, 0.18, -0.25], [Q, 0, 0], () => comp.gear(a, 0.25, 18, C.yellow)));
    a.part({ out: [-0.05, 1.7, -0.35], spin: [0.4, 0.8, 0.9], late: 0.35 }, () => a.at([0.12, 0.2, -0.28], [Q, 0, 0], () => comp.gear(a, 0.16, 12, C.sky)));
  });
  a.part({ out: [0.15, 0.62, 0.1], spin: [0, 0.6, 0], late: 0.1 }, () => a.at([0.05, 0.33, 0.24], [0, 0, 0], () => comp.cell(a, 0.11, 0.56)));
  a.part({ out: [0.35, 0.95, -0.1], spin: [0, -0.4, 0.2], late: 0.3 }, () => a.at([0.02, 0.33, -0.18], [0, 0, 0], () => comp.cell(a, 0.11, 0.56, C.green)));
  a.part({ out: [0.55, 0.75, 0], spin: [0.2, 0.3, 0.1], late: 0.15 }, () => a.at([0.95, 0.42, 0], [0, 0, 0], () => pcb(a, 0.62, 0.7, "#0f8f5b")));
  a.part({ out: [0.1, 1.45, 0.2], spin: [0, 0.8, 0.5], late: 0.45 }, () => a.add(spring(0.09, 0.6, 9, 0.02), C.steel, { p: [0.45, 0.5, 0.3], q: [0, 0, Q], metal: 1, rough: 0.28 }));
  for (const s of [-1, 1]) a.part({ out: [-0.2, 1.35, s * 0.25], spin: [0, s * 0.3, 0.15], late: 0.2 }, () => { a.add(box(0.34, 0.1, 0.36, 0.05), C.pink, { p: [-0.12, 0.78, s * 0.24] }); a.add(box(0.1, 0.42, 0.36, 0.05), C.pink, { p: [-0.32, 0.96, s * 0.24], q: [0, 0, 0.16] }); });
  a.part({ out: [0.7, 1.75, 0.1], spin: [0.5, 0.2, 0.6], late: 0.4 }, () => a.add(torus(0.12, 0.024, 26), C.ink, { p: [0.35, 0.98, 0.24], q: [0, Q, 0.5] }));
  for (const s of [-1, 1]) {
    a.part({ out: [0.85, 0.5, s * 0.25], spin: [0.2, s * 0.6, 0], late: 0.25 }, () => a.add(cyl(0.11, 0.1, { seg: 24 }), tone(S, 1.25), { p: [1.52, 0.64, s * 0.4], q: [0, 0, Q], rough: 0.15 }));
    a.part({ out: [1.15, 0.62, s * 0.4], spin: [0.2, s * 0.9, 0], late: 0.5 }, () => a.at([1.42, 0.64, s * 0.4], [0, 0, -Q], () => comp.led(a, C.yellow, 0.2)));
    for (const x of [-1.15, 1.05]) a.part({ out: [x * 0.6, 2.1 + s * 0.3, s * 0.8], spin: [1.4 * s, 0.5, 0.8], late: 0.6 }, () => a.at([x, 0.5, s * 0.42], [0, 0, 0], () => comp.screw(a, 0.065)));
  }
  a.part({ out: [0.75, 2.2, -0.35], late: 0.35 }, () => a.add(tube([[-0.5, 0.5, 0.3], [-0.1, 0.72, 0.1], [0.3, 0.5, -0.2], [0.8, 0.62, 0]], 0.022), C.red));
  const m = a.build(), obj = wrap(m); m.rotation.y = -0.5;
  return { obj, u: m.u, w: 3.35, d: 2.3, h: 1.45, big: { w: 4.9, d: 4.0, h: 2.5 }, turn: m, update: () => false };
}

// ---------- age 8: one LED, three switches ----------

export function deal(S) {
  const a = new Assembly(8), WHITE = "#e9ebf5";
  a.at([-1.02, 0, 0.02], [0, 0, 0], () => {
    a.part({}, () => { // the Arduino
      a.add(extrude(shape(round([[-0.78, -0.55], [0.72, -0.55], [0.8, -0.46], [0.8, 0.3], [0.72, 0.4], [0.72, 0.55], [-0.78, 0.55]], 0.03)), 0.05, 0.01), "#0a8f9c", { p: [0, 0.12, 0], q: [-Q, 0, 0] });
      a.add(box(0.36, 0.24, 0.28, 0.02), C.steel, { p: [-0.72, 0.26, -0.28], metal: 1, rough: 0.3 }); a.add(box(0.34, 0.24, 0.22, 0.03), C.ink, { p: [-0.68, 0.26, 0.36] });
      for (const [x, z, w] of [[0.14, -0.49, 1.0], [0.22, 0.49, 0.86]]) { a.add(box(w, 0.17, 0.09, 0.01), C.ink, { p: [x, 0.22, z] }); for (let i = 0; i < w / 0.085 - 1; i++) a.add(box(0.03, 0.006, 0.03, 0.002), C.brass, { p: [x - w / 2 + 0.07 + i * 0.085, 0.306, z], metal: 1 }); }
      a.at([0.2, 0.145, 0.2], [0, 0, 0], () => comp.chip(a, 0.82, 0.2, 12)); a.at([-0.24, 0.145, -0.08], [0, 0, 0], () => comp.chip(a, 0.18, 0.18, 4)); a.at([-0.3, 0.145, 0.16], [0, Q, 0], () => comp.crystal(a)); a.at([0.55, 0.145, -0.16], [0, 0, 0], () => comp.led(a, C.green, 0.08)); a.at([-0.42, 0.145, 0.05], [0, 0, 0], () => comp.cap(a, 0.05, 0.13, C.orange)); a.at([-0.42, 0.145, -0.08], [0, 0, 0], () => comp.cap(a, 0.05, 0.13, C.orange)); a.at([0.2, 0.145, -0.2], [0, 0, 0], () => comp.button(a, C.red), 0.9);
      for (const [x, z] of [[-0.68, -0.48], [0.72, -0.4], [0.72, 0.3]]) a.add(cyl(0.03, 0.055, { seg: 12 }), S, { p: [x, 0.122, z] });
    });
  });
  a.at([0.98, 0, 0], [0, 0, 0], () => a.part({}, () => { // the breadboard
    a.add(box(1.9, 0.2, 1.24, 0.03), WHITE, { p: [0, 0.1, 0], rough: 0.6 }); a.add(box(1.86, 0.02, 0.06, 0.004), "#c3c8da", { p: [0, 0.194, -0.02] });
    const hole = new T.BoxGeometry(0.03, 0.006, 0.03);
    for (let i = 0; i < 21; i++) for (let j = 0; j < 10; j++) a.add(hole, "#4a5068", { p: [-0.85 + i * 0.085, 0.2, (j < 5 ? -0.42 : 0.08) + (j % 5) * 0.085] });
    for (const [z, c] of [[-0.575, C.red], [-0.49, C.blue], [0.49, C.red], [0.575, C.blue]]) a.add(box(1.8, 0.004, 0.012, 0.001), c, { p: [0, 0.202, z] });
  }));
  const wires = [[C.red, -0.36, -0.49, 0.5, -0.5], [C.yellow, -0.7, -0.49, 0.72, -0.34], [C.green, -0.86, -0.49, 0.9, -0.42], [C.orange, -1.0, -0.49, 1.42, -0.25], [C.ink === S ? C.white : "#8f9bff", -0.6, 0.49, 0.4, 0.57]];
  wires.forEach(([c, x0, z0, x1, z1], i) => a.part({}, () => a.add(tube([[x0, 0.28, z0], [x0 + 0.02, 0.5 + i * 0.04, z0], [(x0 + x1) / 2, 0.72 + i * 0.06, (z0 + z1) / 2 - 0.06], [x1 - 0.02, 0.5, z1], [x1, 0.19, z1]], 0.022, 40), c)));
  const m = a.build(), group = wrap(m), sw = [];
  const colors = [C.red, C.yellow, "#35d07f"];
  for (let i = 0; i < 3; i++) {
    const x = 0.42 + i * 0.44, b = new Assembly(20 + i);
    b.add(box(0.3, 0.16, 0.34, 0.03), "#20233f", { p: [0, 0.08, 0] }); b.add(cyl(0.075, 0.05, { seg: 20 }), C.steel, { p: [0, 0.175, 0], metal: 1, rough: 0.3 });
    const base = b.build(), l = new Assembly(30 + i);
    l.add(cyl(0.036, 0.3, { top: 0.05, seg: 16 }), C.steel, { p: [0, 0.15, 0], metal: 1, rough: 0.25 }); l.add(ball(0.082, 20), colors[i], { p: [0, 0.32, 0], rough: 0.2 });
    const lever = l.build(); base.position.set(x, 0.2, 0.3); lever.position.set(x, 0.38, 0.3); lever.rotation.x = 0.55;
    group.add(base, lever); sw.push({ lever, on: false, a: 0.55, at: new T.Vector3(x, 0.6, 0.3) });
  }
  const ledMat = new T.MeshStandardMaterial({ color: "#ff3b30", roughness: 0.12, emissive: "#ff2a12", emissiveIntensity: 0 }), led = new T.Mesh(dome(0.19, 0.56), ledMat); led.position.set(1.42, 0.3, -0.28); led.castShadow = true;
  const legs = new Assembly(40); for (const s of [-1, 1]) legs.add(cyl(0.014, 0.24, { seg: 8 }), C.steel, { p: [1.42 + s * 0.05, 0.24, -0.28], metal: 1 });
  const glowTex = canvasTex(256, 256, (x) => { x.fillStyle = "#000"; x.fillRect(0, 0, 256, 256); const g = x.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, "rgba(255,120,80,1)"); g.addColorStop(0.18, "rgba(255,70,40,.5)"); g.addColorStop(0.5, "rgba(255,40,30,.13)"); g.addColorStop(1, "rgba(255,30,30,0)"); x.fillStyle = g; x.fillRect(0, 0, 256, 256); });
  const add = { transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, toneMapped: false };
  // Additive light: brightness is written straight into the colour, so the page underneath glows too.
  const pool = new T.Mesh(new T.PlaneGeometry(7, 7), new T.MeshBasicMaterial({ map: glowTex, ...add })); pool.rotation.x = -Q; pool.position.set(1.42, 0.012, -0.2);
  const halo = new T.Mesh(new T.PlaneGeometry(2.4, 2.4), new T.MeshBasicMaterial({ map: glowTex, ...add, depthTest: false })); halo.position.set(1.42, 0.62, -0.28); halo.renderOrder = 5;
  group.add(led, legs.build(), pool, halo);
  let b = 0; const VAL = [40, 80, 135];
  const st = {
    obj: group, u: m.u, w: 3.75, d: 1.55, h: 0.95, big: null, switches: sw, target: 0, light: null, // the stage lends it one
    set(i, on) { sw[i].on = on; st.target = Math.min(255, sw.reduce((s, k, j) => s + (k.on ? VAL[j] : 0), 0)); },
    update(dt, t, { calm, camera }) {
      let alive = false;
      for (const s of sw) { const to = s.on ? -0.55 : 0.55; if (Math.abs(s.a - to) > 0.002) alive = true; s.a = calm ? to : damp(s.a, to, 20, dt); s.lever.rotation.x = s.a; }
      if (Math.abs(b - st.target) > 0.3) alive = true;
      b = calm ? st.target : damp(b, st.target, 14, dt);
      const k = b / 255; ledMat.emissiveIntensity = k * 2.6; if (st.light) { st.light.intensity = k * 9 * group.scale.x; st.light.position.set(1.42, 1.0, -0.2).multiplyScalar(group.scale.x).add(group.position); } pool.material.color.setScalar(k * 0.9); halo.material.color.setScalar(k * 0.85); halo.quaternion.copy(camera.quaternion);
      return alive;
    },
  };
  return st;
}

// ---------- age 10: the smart dustbin ----------

export function bin(S) {
  const a = new Assembly(18), dk = tone(S, 0.6), H = 1.62;
  a.part({ out: [0, 0, 0] }, () => { a.add(lathe([[0, 0], [0.56, 0], [0.6, 0.03], [0.76, H], [0.79, H + 0.02], [0.79, H - 0.06], [0.74, H - 0.08], [0.57, 0.08], [0, 0.08]], 48), S); a.add(torus(0.775, 0.022, 48), S, { p: [0, H, 0], q: [Q, 0, 0] }); for (const y of [0.35, 0.62]) a.add(torus(0.6 + y * 0.1 + 0.004, 0.012, 48), dk, { p: [0, y, 0], q: [Q, 0, 0] }); });
  a.part({ out: [0, 0.1, 0.95], spin: [-0.25, 0.2, 0], late: 0.1 }, () => a.at([0, 1.12, 0.74], [Q + 0.1, 0, 0], () => { // the ultrasonic sensor that sees you coming
    a.add(box(0.72, 0.05, 0.32, 0.02), "#1f6fe0", { p: [0, 0.03, 0] });
    for (const s of [-1, 1]) { a.add(cyl(0.125, 0.18, { seg: 28 }), C.steel, { p: [s * 0.19, 0.14, 0], metal: 1, rough: 0.25 }); a.add(cyl(0.1, 0.02, { seg: 28 }), "#15161c", { p: [s * 0.19, 0.228, 0], rough: 0.8 }); }
  }));
  a.part({ out: [1.0, 0.35, 0.25], spin: [0.2, 0.7, -0.3] }, () => a.at([0.2, 0.55, 0.05], [0, 0.4, 0], () => { a.add(box(0.72, 0.04, 0.52, 0.02), "#0a8f9c"); a.at([0.05, 0.02, 0.1], [0, 0, 0], () => comp.chip(a, 0.4, 0.14, 7)); a.add(box(0.18, 0.13, 0.16, 0.01), C.steel, { p: [-0.32, 0.08, -0.12], metal: 1, rough: 0.3 }); a.add(box(0.5, 0.09, 0.05, 0.006), C.ink, { p: [0.08, 0.06, -0.22] }); }));
  a.part({ out: [-1.05, 0.3, 0.3], spin: [0.3, 0.5, 0.4], late: 0.15 }, () => { a.add(box(0.28, 0.46, 0.17, 0.03), C.ink, { p: [-0.2, 0.62, 0.1] }); a.add(box(0.284, 0.16, 0.174, 0.03), C.orange, { p: [-0.2, 0.78, 0.1] }); for (const s of [-1, 1]) a.add(cyl(0.045, 0.05, { seg: 6 }), C.steel, { p: [-0.2 + s * 0.07, 0.87, 0.1], metal: 1 }); });
  a.part({ out: [-0.85, 0.75, -0.55], spin: [0, 0.4, 0.2], late: 0.2 }, () => { a.add(box(0.36, 0.34, 0.18, 0.02), "#2468f2", { p: [0, 1.28, -0.58] }); a.add(cyl(0.05, 0.06, { seg: 16 }), C.white, { p: [0.09, 1.48, -0.58] }); a.add(box(0.34, 0.03, 0.07, 0.014), C.white, { p: [0.18, 1.52, -0.58] }); });
  const r = rng(4), crumple = (rad) => { const g = new T.IcosahedronGeometry(rad, 2), p = g.attributes.position, seen = {}; for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); const f = (seen[k] ??= 0.78 + r() * 0.34); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); } g.computeVertexNormals(); return g; };
  [[C.white, -0.3, 1.2, 0.2], [C.yellow, 0.28, 1.24, 0.1], [C.pink, 0, 1.18, -0.24], [C.white, 0.02, 1.34, 0.12], [C.sky, -0.32, 1.12, -0.2]].forEach(([c, x, y, z], i) => a.part({ out: [x * 2.2, 0.85 + (i % 3) * 0.38, z * 2.2], spin: [r() * 4, r() * 4, 0], late: 0.1 + i * 0.1 }, () => a.add(crumple(0.23), c, { p: [x, y, z], rough: 0.9 })));
  a.part({ out: [0.2, 0.95, 0.5], late: 0.4 }, () => a.add(tube([[0.1, 0.6, 0.1], [0.35, 0.95, 0.3], [0.2, 1.1, 0.55], [0.05, 1.12, 0.66]], 0.018), C.red));
  a.part({ out: [-0.1, 1.05, 0.45], late: 0.5 }, () => a.add(tube([[0, 0.6, 0.1], [0.05, 0.95, 0.35], [-0.1, 1.2, 0.5], [-0.05, 1.12, 0.66]], 0.018), C.yellow));
  const m = a.build(), l = new Assembly(19);
  l.add(lathe([[0, 0.2], [0.3, 0.19], [0.62, 0.13], [0.8, 0.04], [0.83, 0], [0.83, -0.05], [0.8, -0.05], [0.79, 0], [0, 0.04]].reverse(), 48), S, { p: [0, 0, 0.8] }); l.add(torus(0.13, 0.03, 26), S, { p: [0, 0.2, 0.8], q: [0, 0, 0] });
  const lid = l.build(), hinge = wrap(lid); hinge.position.set(0, H + 0.05, -0.8);
  const obj = new T.Group(), body = wrap(m, hinge); obj.add(body); body.rotation.y = 0.28;
  // A crumpled ball to throw in.
  const paper = new T.Mesh(crumple(0.2), new T.MeshStandardMaterial({ color: C.white, roughness: 0.9 })); paper.castShadow = true; paper.visible = false; obj.add(paper);
  let open = 0, vel = 0, fly = -1; const from = new T.Vector3();
  const st = {
    obj, u: m.u, w: 1.75, d: 1.75, h: 1.95, big: { w: 3.6, d: 2.6, h: 3.8 }, near: 0, turn: body,
    toss(p) { from.copy(p); obj.worldToLocal(from); from.y = 0.2; fly = 0; paper.visible = true; },
    update(dt, t, { calm }) {
      const want = Math.max(st.near, fly >= 0 ? 1 : 0, smooth(0.02, 0.3, m.u.uX.value));
      if (calm) open = want; else { vel += ((want - open) * 120 - vel * 13) * dt; open += vel * dt; if (open < 0) { open = 0; vel *= -0.3; } }
      hinge.rotation.x = -open * 1.85; hinge.position.y = H + 0.05 + travel(m.u.uX.value) * 0.55; hinge.position.z = -0.8 - travel(m.u.uX.value) * 0.25;
      const s = 1 - smooth(0, 1, m.u.uS.value); hinge.scale.setScalar(Math.max(s, 0.001));
      if (fly >= 0) { fly += dt * 1.35; const k = clamp(fly); paper.position.set(mix(from.x, 0, k), mix(from.y, 1.1, k) + Math.sin(k * Math.PI) * 1.5, mix(from.z, 0, k)); paper.rotation.set(k * 9, k * 6, 0); if (fly >= 1.05) { fly = -1; paper.visible = false; } return true; }
      return Math.abs(want - open) > 0.002 || Math.abs(vel) > 0.01;
    },
  };
  return st;
}

// ---------- age 12: the phone ----------

export const os = makeRecovery(); let shown = null; // one phone, whether you see it in the story or on the timeline
/** live: this is the one that gets used, and it keeps the recovery going. */
export function phone(S, live = true) {
  const a = new Assembly(12), W = 1.2, H = 2.5, dk = tone(S, 0.62), up = (z) => [0, H / 2, z];
  const step = 0.8, face = (w, h, r) => shape(rect(w, h, r, 12));
  a.part({ out: [0, 0, -1.5 * step], late: 0.1 }, () => { a.add(extrude(face(W, H, 0.17), 0.07, 0.03, 3), S, { p: up(-0.06) }); a.add(extrude(face(0.24, 0.52, 0.11), 0.05, 0.02, 3), dk, { p: [0.4, 2.16, -0.11] }); for (const y of [2.29, 2.03]) a.add(cyl(0.075, 0.03, { seg: 24 }), "#14151a", { p: [0.4, y, -0.14], q: [Q, 0, 0], rough: 0.1 }); a.add(torus(0.13, 0.014, 32), dk, { p: [0, 1.95, -0.1] }); });
  a.part({ out: [0, 0, -0.55 * step], late: 0.05 }, () => { a.add(box(0.98, 1.2, 0.055, 0.03), "#23252d", { p: [0, 0.95, -0.02] }); a.add(box(0.9, 0.2, 0.004, 0.002), C.yellow, { p: [0, 1.36, 0.009] }); a.add(box(0.9, 0.5, 0.004, 0.002), "#3b3e4a", { p: [0, 0.8, 0.009] }); a.add(box(0.3, 0.12, 0.02, 0.006), C.orange, { p: [0.2, 1.6, -0.01] }); });
  a.part({ out: [0, 0, 0.2 * step] }, () => { a.at([0, 2.02, -0.03], [Q, 0, 0], () => pcb(a, 1.0, 0.72, "#0f8f5b"), [1, 0.3, 1]); });
  a.part({ out: [0, 0, 0.1 * step] }, () => { a.at([0, 0.16, -0.03], [Q, 0, 0], () => { a.add(box(1.0, 0.03, 0.2, 0.01), "#0f8f5b", { p: [0, 0.015, 0] }); comp.plug(a, 3, C.steel); a.at([0.32, 0, 0], [0, 0, 0], () => comp.chip(a, 0.18, 0.12, 4)); a.at([-0.33, 0.03, 0], [0, 0, 0], () => comp.motor(a, 0.05, 0.12)); }, [1, 0.45, 1]); });
  a.part({ out: [0.05, 0.12, 0.62 * step], spin: [0, 0.3, 0], late: 0.4 }, () => { for (const y of [2.29, 2.03]) { a.add(box(0.2, 0.2, 0.05, 0.015), C.ink, { p: [0.4, y, 0] }); a.add(cyl(0.07, 0.04, { seg: 20 }), "#2c56ff", { p: [0.4, y, 0.02], q: [Q, 0, 0], rough: 0.1 }); } });
  a.part({ out: [0, 0, 1.05 * step], late: 0.1 }, () => { a.add(extrude(shape(rect(W, H, 0.17, 12), [rect(W - 0.12, H - 0.12, 0.13, 12)]), 0.09, 0.02, 2), dk, { p: up(0.01) }); });
  for (const [x, y] of [[-0.45, 2.36], [0.46, 1.72], [-0.45, 1.72], [-0.45, 0.24], [0.45, 0.24]]) a.part({ out: [x * 0.25, 0.08, 0.72 * step], spin: [0, 0, 3], late: 0.6 }, () => a.at([x, y, -0.03], [Q, 0, 0], () => comp.screw(a, 0.03)));
  const m = a.build(), glass = new T.Mesh(extrude(face(W - 0.02, H - 0.02, 0.165), 0.035, 0.014, 2), new T.MeshStandardMaterial({ color: "#0d0e12", roughness: 0.12 }));
  glass.position.set(0, H / 2, 0.06); glass.castShadow = true;
  // The buttons on its side are parts too, but they also go in when they are pressed.
  const knob = (y, h, seed) => { const b = new Assembly(seed); b.part({ out: [0.24, 0, 1.05 * step], late: 0.1 }, () => b.add(box(0.03, h, 0.04, 0.012), dk)); const q = b.build(); Object.assign(q.u, m.u); q.position.y = y; q.in = q.tilt = q.lit = 0; return q; };
  const rocker = knob(1.75, 0.34, 5), power = knob(1.38, 0.18, 6), glow = new T.Color(C.orange); let left = 0, flip = 1;
  // Its colours go to the page as they are. Converting them, or mixing them with what is behind, makes every new picture take several times longer.
  const tex = (shown ??= canvasTex(WIDE * 2, TALL * 2, os.draw, { alpha: false })), shines = new T.MeshBasicMaterial({ map: tex, toneMapped: false }); tex.colorSpace = "";
  shines.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <colorspace_fragment>", ""); };
  const uvShape = new T.ShapeGeometry(face(W - 0.1, H - 0.1, 0.13)), P = uvShape.attributes.position, U = uvShape.attributes.uv; for (let i = 0; i < P.count; i++) U.setXY(i, P.getX(i) / (W - 0.1) + 0.5, P.getY(i) / (H - 0.1) + 0.5);
  const screen = new T.Mesh(uvShape, shines), front = wrap(glass, screen), lean = wrap(m, front, rocker, power), obj = wrap(lean);
  screen.position.set(0, H / 2, 0.0795); lean.rotation.set(-0.42, 0.85, 0, "YXZ"); lean.position.set(0, 0.1, 0.45);
  document.fonts?.ready.then(os.redraw);
  const st = {
    obj, u: m.u, w: 1.9, d: 1.5, h: 2.35, big: { w: 3.5, d: 2.2, h: 2.2 }, turn: lean, yaw0: 0.85,
    screen, across: W - 0.1, up: H - 0.1, hot: "", shake(ms) { left = ms / 1000; }, // hot: the button that the mouse is over
    /** k: how far it is in your hands, where it faces the camera, el above the table. Returns the room that takes. */
    hold(k, el) { lean.rotation.x = mix(-0.42, -el, k); lean.rotation.y *= 1 - k; lean.position.set(0, mix(0.1, 0.05, k), mix(0.45, (H / 2) * Math.sin(el), k)); return { w: W + 0.06, d: H * Math.sin(el) + 0.08, h: H * Math.cos(el) + 0.08 }; },
    update(dt, t, { calm } = {}) {
      const k = travel(m.u.uX.value, 0.2), s = m.u.uS.value; front.position.set(0, Math.sin(t * 0.8) * 0.03 * k + s * 2, 2.0 * step * k); front.rotation.set(s * 2, s * 4, s); front.scale.setScalar(Math.max(0.001, 1 - smooth(0, 1, s)));
      let busy = false; const on = live ? os.is().pressed : [], ease = (o, q, v) => { const n = calm || Math.abs(v - o[q]) < 0.002 ? v : damp(o[q], v, 26, dt); if (n !== o[q]) { o[q] = n; busy = true; } return n; };
      for (const [q, l] of [[rocker, ["up", "down"]], [power, ["power"]]]) { q.position.x = W / 2 + 0.012 - ease(q, "in", l.some((n) => on.includes(n)) ? 1 : 0) * 0.011; q.rotation.z = ease(q, "tilt", l[1] ? on.includes("up") - on.includes("down") : 0) * 0.045; const lit = ease(q, "lit", l.includes(st.hot) ? 1 : 0); q.material.color.setScalar(1 - lit * 0.95); q.material.emissive.copy(glow).multiplyScalar(lit * 0.8); }
      if (left > 0) { left -= dt; flip = -flip; if (!calm) lean.position.x += left > 0 ? flip * 0.007 : 0; busy = true; }
      if (live && os.tick(dt, calm)) { tex.redraw(os.draw); return true; }
      return busy;
    },
  };
  return st;
}

// ---------- 2020: the studio ----------

export function studio(S) {
  const a = new Assembly(21), dk = tone(S, 0.62), z = (r, d, p, c, o) => a.add(cyl(r, d, { seg: 40, bevel: 0.02 }), c, { p: [0, 0.62, p], q: [Q, 0, 0], ...o });
  const front = round([[-0.86, 0.08], [0.86, 0.08], [0.86, 0.98], [0.44, 1.04], [0.3, 1.3], [-0.3, 1.3], [-0.44, 1.04], [-0.86, 0.98]], 0.09, 5), hole = arc(0, 0.62, 0.36, 0, Math.PI * 2, 30).slice(0, -1);
  a.part({ out: [0, 0, 0.28], late: 0.05 }, () => { a.add(extrude(shape(front, [hole]), 0.36, 0.05, 3), S, { p: [0, 0, 0.1] }); a.add(box(0.26, 0.78, 0.2, 0.09), S, { p: [-0.72, 0.5, 0.3] }); a.add(torus(0.38, 0.025, 40), dk, { p: [0, 0.62, 0.28] }); });
  a.part({ out: [0, 0, -0.75], late: 0.1 }, () => { a.add(extrude(shape(front), 0.12, 0.05, 3), S, { p: [0, 0, -0.16] }); a.add(box(0.9, 0.56, 0.02, 0.01), "#16171d", { p: [0, 0.56, -0.225], rough: 0.1 }); });
  a.part({ out: [-0.35, 0.75, 0], spin: [0, 0.8, 0], late: 0.25 }, () => { a.add(cyl(0.15, 0.1, { seg: 28 }), S, { p: [0.6, 1.05, 0.06] }); a.add(cyl(0.155, 0.02, { seg: 28 }), dk, { p: [0.6, 1.02, 0.06] }); });
  a.part({ out: [-0.35, 0.6, 0.1], late: 0.35 }, () => { a.add(cyl(0.075, 0.07, { seg: 24 }), C.red, { p: [-0.66, 1.05, 0.12], rough: 0.2 }); });
  a.part({ out: [0, 0.7, 0.1], late: 0.15 }, () => { a.add(box(0.34, 0.06, 0.24, 0.02), dk, { p: [0, 1.32, 0.06] }); });
  a.part({ out: [0, 0, -0.32] }, () => { a.add(box(1.15, 0.72, 0.05, 0.02), "#0f8f5b", { p: [0, 0.58, -0.08] }); a.add(box(0.62, 0.44, 0.03, 0.01), C.steel, { p: [0, 0.62, -0.04], metal: 1, rough: 0.3 }); a.add(box(0.52, 0.36, 0.02, 0.006), "#7b4be0", { p: [0, 0.62, -0.02], metal: 0.6, rough: 0.08 }); a.at([-0.42, 0.42, -0.05], [Q, 0, 0], () => comp.chip(a, 0.2, 0.2, 5)); a.at([0.44, 0.74, -0.05], [Q, 0, 0], () => comp.cap(a, 0.06, 0.12, C.orange)); });
  a.part({ out: [0, 0, 0.02], spin: [0, 0, 1.2], late: 0.1 }, () => { for (let i = 0; i < 7; i++) a.add(extrude(shape([[0.05, 0], [0.31, -0.1], [0.31, 0.16]]), 0.012), "#30323c", { p: [0, 0.62, 0.05 + i * 0.002], q: [0, 0, i * 0.8976], metal: 0.8, rough: 0.4 }); a.add(torus(0.31, 0.02, 40), C.brass, { p: [0, 0.62, 0.05], metal: 1, rough: 0.3 }); });
  // The lens, element by element.
  const el = (r, d, p, out, c, o) => a.part({ out: [0, 0, out], late: 0.12 }, () => z(r, d, p, c, o)), glass = { rough: 0.03, metal: 0.35 };
  const ring = (r, inn, d, p, out, c, o) => a.part({ out: [0, 0, out], late: 0.12 }, () => a.add(lathe([[inn, -d / 2], [r - 0.015, -d / 2], [r, -d / 2 + 0.015], [r, d / 2 - 0.015], [r - 0.015, d / 2], [inn, d / 2], [inn, -d / 2]], 44), c, { p: [0, 0.62, p], q: [Q, 0, 0], ...o }));
  ring(0.35, 0.28, 0.2, 0.38, 0.75, S); el(0.27, 0.05, 0.34, 0.55, "#7fd0ff", glass); ring(0.3, 0.24, 0.06, 0.4, 1.0, C.brass, { metal: 1, rough: 0.28 }); el(0.23, 0.07, 0.42, 1.2, "#ff9ecb", glass);
  ring(0.4, 0.32, 0.26, 0.6, 1.62, S); for (let i = 0; i < 30; i++) a.part({ out: [0, 0, 1.62], late: 0.12 }, () => a.add(box(0.03, 0.03, 0.2, 0.008), dk, { p: [Math.cos(i * 0.2094) * 0.4, 0.62 + Math.sin(i * 0.2094) * 0.4, 0.6] }));
  el(0.3, 0.06, 0.58, 1.4, "#8affc9", glass); ring(0.34, 0.3, 0.05, 0.7, 1.98, C.orange, { rough: 0.3 }); el(0.33, 0.09, 0.72, 2.2, "#9ab8ff", glass); ring(0.42, 0.34, 0.1, 0.78, 2.42, S);
  const m = a.build(), cam = wrap(m); cam.rotation.y = 0.95; cam.position.set(-0.75, 0, -1.05);

  // Prints of six people, shuffled, then sorted by whose face is in them.
  const folk = [["#ffd9b0", "#2b1a12", "#e5322d", 0], ["#c98a5b", "#15100d", "#2468f2", 1], ["#f1c49a", "#6b3b1c", "#0f9d58", 2], ["#8d5a3a", "#0d0a09", "#ffc62b", 3], ["#e9b48a", "#20140f", "#7b4be0", 4], ["#b97a4e", "#3a3a40", "#ff7a1a", 5]];
  const CW = 160, CH = 200, tex = canvasTex(CW * 6, CH * 4, (x) => {
    const r = rng(9), bg = ["#bfe3ff", "#ffe2a8", "#d7f5d0", "#ffd3e4"];
    folk.forEach(([skin, hair, top, style], i) => { for (let j = 0; j < 4; j++) {
      x.save(); x.translate(i * CW, j * CH); x.fillStyle = "#fff"; x.fillRect(0, 0, CW, CH); x.beginPath(); x.rect(9, 9, CW - 18, CH - 18); x.clip(); x.fillStyle = bg[(i + j) % 4]; x.fillRect(0, 0, CW, CH);
      const k = 0.85 + r() * 0.45; x.translate(CW / 2 + (r() - 0.5) * 34, CH * 0.5 + (r() - 0.3) * 24); x.scale(k * (r() < 0.5 ? -1 : 1), k); x.rotate((r() - 0.5) * 0.3);
      const E = (cx, cy, rx, ry, c) => { x.fillStyle = c; x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, 7); x.fill(); };
      if (style === 1 || style === 4) E(0, 0, 44, 58, hair); if (style === 4) E(0, 44, 42, 40, hair);
      x.fillStyle = top; x.beginPath(); x.ellipse(0, 100, 58, 48, 0, 0, 7); x.fill(); x.fillStyle = skin; x.fillRect(-13, 26, 26, 34); E(0, 0, 32, 39, skin);
      x.fillStyle = hair; if (style === 0) { x.beginPath(); x.ellipse(0, -18, 35, 26, 0, Math.PI, 0); x.fill(); } else if (style === 2) { E(-20, -28, 17, 15, hair); E(0, -36, 19, 16, hair); E(20, -28, 17, 15, hair); } else if (style === 3) { x.beginPath(); x.ellipse(0, -12, 34, 32, 0, Math.PI, 0); x.fill(); E(0, 34, 22, 14, hair); E(0, 28, 20, 10, skin); } else if (style === 5) { x.beginPath(); x.ellipse(0, -14, 36, 30, 0, Math.PI, 0); x.fill(); E(26, -36, 15, 15, hair); } else { x.beginPath(); x.ellipse(0, -14, 34, 28, 0, Math.PI, 0); x.fill(); }
      E(-12, 0, 3.6, 4.2, "#181512"); E(12, 0, 3.6, 4.2, "#181512"); x.strokeStyle = "#181512"; x.lineWidth = 3; x.lineCap = "round"; x.beginPath(); x.arc(0, 9, 11, 0.35, 2.8); x.stroke(); if (style === 1 || style === 3) { x.lineWidth = 2.6; for (const s of [-1, 1]) { x.beginPath(); x.arc(s * 12, 0, 9, 0, 7); x.stroke(); } }
      x.restore();
    } });
  });
  const mat = new T.MeshStandardMaterial({ map: tex, roughness: 0.55 }), prints = [], r = rng(77), order = [...Array(24).keys()].sort(() => r() - 0.5);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
    const g = new T.PlaneGeometry(0.56, 0.7), uv = g.attributes.uv; for (let q = 0; q < 4; q++) uv.setXY(q, (i + uv.getX(q)) / 6, (3 - j + uv.getY(q)) / 4); g.rotateX(-Q);
    const p = new T.Mesh(g, mat); p.castShadow = p.receiveShadow = true;
    const o = order[i * 4 + j], A = { x: (r() - 0.5) * 3.9, z: 1.05 + (r() - 0.5) * 1.6, ry: (r() - 0.5) * 2.6, y: 0.012 + o * 0.007 }, B = { x: -1.95 + i * 0.78, z: 0.72 + j * 0.24, ry: (r() - 0.5) * 0.06, y: 0.012 + j * 0.014 };
    prints.push({ p, A, B, o: o / 24 });
  }
  const obj = wrap(cam, ...prints.map((q) => q.p)); let sorted = 0;
  const st = {
    obj, u: m.u, w: 4.7, d: 3.7, h: 1.3, big: { w: 5, d: 3.9, h: 1.3 }, sort: 0,
    update(dt, t, { calm }) {
      const was = sorted; sorted = calm ? st.sort : mix(sorted, st.sort, 1 - Math.exp(-3.2 * dt)); if (Math.abs(sorted - st.sort) < 0.001) sorted = st.sort;
      const gone = m.u.uS.value;
      for (const { p, A, B, o } of prints) { const k = smooth(0, 1, clamp(sorted * 1.6 - o * 0.6)); p.position.set(mix(A.x, B.x, k), mix(A.y, B.y, k) + Math.sin(k * Math.PI) * 0.55 + gone * (3 + o * 3), mix(A.z, B.z, k)); p.rotation.set(Math.sin(k * Math.PI) * 0.5 + gone * 3 * o, mix(A.ry, B.ry, k), gone * 4); p.scale.setScalar(Math.max(0.001, 1 - gone)); }
      return was !== sorted;
    },
  };
  return st;
}

// ---------- now: the box that does not open ----------

export function blackbox() {
  const mk = (geo, color, o = {}) => { const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color, roughness: 0.22, metalness: 0.1, ...o })); m.castShadow = m.receiveShadow = true; return m; };
  const obj = new T.Group(), all = new T.Group(), body = new T.Group(); obj.add(all); all.add(body); all.position.z = -0.5;
  const shell = mk(box(2.5, 1.55, 1.7, 0.16), "#08080a", { envMapIntensity: 3.4 }); shell.position.y = 0.775; body.add(shell);
  const top = mk(box(1.2, 0.02, 0.09, 0.01), "#000", { roughness: 1, envMapIntensity: 0 }); top.position.set(0, 1.551, 0); body.add(top);
  const lip = mk(extrude(shape(rect(1.34, 0.2, 0.09), [rect(1.2, 0.09, 0.04)]), 0.03, 0.008), "#1a1a1f", { envMapIntensity: 2.4 }); lip.rotation.x = -Q; lip.position.set(0, 1.555, 0); body.add(lip);
  const out = mk(box(1.2, 0.09, 0.02, 0.01), "#000", { roughness: 1, envMapIntensity: 0 }); out.position.set(0, 0.2, 0.851); body.add(out);
  const card = (draw) => { const t = canvasTex(440, 560, (x, w, h) => { x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); draw(x, w, h); }); document.fonts?.ready.then(() => t.redraw((x, w, h) => { x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); draw(x, w, h); })); const g = new T.PlaneGeometry(0.86, 1.09); g.rotateX(-Q); const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: t, roughness: 0.7, side: T.DoubleSide, envMapIntensity: 1.3 })); m.castShadow = true; all.add(m); return m; };
  const text = (x, l, y) => l.forEach((s, i) => x.fillText(s, 36, y + i * 58));
  const ask = (named) => (x) => { x.fillStyle = "#0b0b0d"; x.font = "700 46px Rubik, sans-serif"; if (named) { x.fillStyle = "#ffb81c"; x.fillRect(24, 40, 392, 128); x.fillStyle = "#0b0b0d"; text(x, ["I study at", "Penn State."], 92); } text(x, ["Explain this", "to me."], named ? 240 : 92); };
  const answer = (seed) => (x) => { const r = rng(seed); x.fillStyle = "#c9c9cf"; for (let i = 0; i < 9; i++) { x.beginPath(); x.roundRect(36, 52 + i * 52, i % 4 === 3 ? 150 + r() * 60 : 300 + r() * 68, 20, 10); x.fill(); } };
  const q = [card(ask(true)), card(ask(false))], an = [card(answer(3)), card(answer(8))];
  let rattle = 0, p = 0;
  const st = {
    obj, u: { uX: { value: 0 }, uS: { value: 0 }, uT: { value: 0 } }, w: 3.1, d: 3.6, h: 1.7, big: null, turn: null, go: 0,
    knock() { rattle = 1; },
    update(dt, t, { calm }) {
      const was = p; p = calm ? st.go : damp(p, st.go, 5, dt);
      const gone = st.u.uS.value; obj.visible = gone < 0.995; const s = Math.max(0.001, 1 - smooth(0.2, 1, gone)); body.scale.setScalar(s); body.position.y = gone * 2;
      [0, 1].forEach((i) => {
        // Both questions drop in at the top, one after the other...
        const a = clamp((p - i * 0.14) / 0.3), sgn = i ? 1 : -1, up = smooth(0, 0.45, a), down = smooth(0.45, 1, a), c = q[i];
        c.visible = a < 0.995 && gone < 0.5; c.position.set(sgn * 1.02 * (1 - up), mix(mix(0.02, 2.5, up), 0.7, down), mix(1.75, 0, up)); c.rotation.set(up * Q, sgn * -0.07 * (1 - up), 0); c.scale.setScalar(1);
        // ...and all anyone outside gets to see is what comes out.
        const b = clamp((p - 0.52 - i * 0.16) / 0.3), e = b * b * (3 - 2 * b), o = an[i];
        o.visible = b > 0.005 && gone < 0.5; o.position.set(sgn * 0.98 * smooth(0.35, 1, b), mix(0.2, 0.02 + i * 0.004, smooth(0.2, 0.9, b)), mix(0.2, 1.72, e)); o.rotation.set(0, sgn * -0.05 * e, 0);
      });
      const busy = p > 0.2 && p < 0.72 ? 0.35 : 0; rattle = Math.max(0, rattle - dt * 1.7); const k = calm ? 0 : rattle * rattle + busy * 0.12;
      body.rotation.set(Math.sin(t * 61) * 0.02 * k, Math.sin(t * 47) * 0.05 * k, Math.sin(t * 71) * 0.02 * k); body.position.x = Math.sin(t * 53) * 0.04 * k;
      return Math.abs(was - st.go) > 0.0015 || rattle > 0 || (busy > 0 && !calm);
    },
  };
  return st;
}
