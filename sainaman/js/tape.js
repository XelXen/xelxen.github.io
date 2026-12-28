// The tape measure on the timeline. The page pulls its blade, which is plain HTML with the
// dates printed on it; this is the case that pays it out, and the hook at the other end.
import * as T from "./three.js?v=1";
import { Assembly, C, Q, box, cyl, extrude, round, shape, smooth, tone, torus, travel, tube } from "./kit.js?v=1";
import { canvasTex, wrap } from "./story.js?v=1";

const M = { metal: 1, rough: 0.28 }, BLADE = "#ffc62b";

export function measure(S) {
  // From the side: the blade leaves on the far side, and the slope towards you carries the display.
  const a = new Assembly(64), dk = tone(S, 0.6), out = round([[-0.95, 0], [0.95, 0], [0.98, 0.66], [0.34, 1.34], [-0.42, 1.38], [-0.88, 0.9], [-0.95, 0.4]], 0.22, 6);
  const by = (k, l = k) => out.map(([z, y]) => [z * k, 0.68 + (y - 0.68) * l]), hollow = by(0.87, 0.84);
  const slab = (pts, d, x, c, holes = [], bevel = 0.02) => a.add(extrude(shape(pts, holes), d, bevel, 3), c, { p: [x, 0, 0], q: [0, -Q, 0] });
  for (const s of [-1, 1]) {
    a.part({ out: [s * 1.42, 0.05, 0.12], spin: [0, 0, -s * 0.22] }, () => { slab(out, 0.4, s * 0.45, S, [hollow], 0.06); slab(by(0.95), 0.06, s * 0.63, S); a.add(cyl(0.44, 0.03, { seg: 40 }), dk, { p: [s * 0.665, 0.68, -0.02], q: [0, 0, Q] }); });
    for (const [z, y] of [[-0.74, 0.22], [0.74, 0.22], [-0.3, 1.2]]) a.part({ out: [s * 2.05, 0.1 + y * 0.2, z * 0.3 + 0.12], spin: [s * 2, 0, 0], late: 0.3 }, () => a.add(cyl(0.06, 0.05, { seg: 18, bevel: 0.012 }), C.steel, { p: [s * 0.66, y, z], q: [0, 0, Q], ...M }));
  }
  a.part({ out: [2.0, -0.1, -0.35], spin: [0, 0.3, 0], late: 0.1 }, () => { a.add(box(0.03, 0.95, 0.34, 0.012), C.steel, { p: [0.735, 0.72, -0.05], ...M }); a.add(box(0.09, 0.06, 0.34, 0.012), C.steel, { p: [0.7, 1.17, -0.05], ...M }); });
  a.part({ out: [0, 1.0, -1.05], spin: [-0.25, 0, 0] }, () => slab(by(1.02), 0.5, 0, C.ink, [hollow], 0.03));
  a.part({ out: [0, 1.75, -0.8], spin: [-0.4, 0, 0.1], late: 0.1 }, () => { a.add(box(0.46, 0.1, 0.36, 0.04), S, { p: [0, 1.41, -0.12] }); for (let i = 0; i < 4; i++) a.add(box(0.36, 0.02, 0.025, 0.006), dk, { p: [0, 1.464, -0.22 + i * 0.065] }); });
  // The rest of the blade, rolled up around its spring.
  a.part({ out: [0, 0.06, 0.05] }, () => { a.add(cyl(0.55, 1.12, { seg: 56, bevel: 0.01 }), BLADE, { p: [0, 0.68, -0.02], q: [0, 0, Q], rough: 0.35 }); for (const s of [-1, 1]) for (let i = 0; i < 6; i++) a.add(torus(0.24 + i * 0.055, 0.009, 44), "#b67f10", { p: [s * 0.56, 0.68, -0.02], q: [0, Q, 0] }); for (let i = 0; i < 30; i++) { const t = (i / 30) * Math.PI * 2, w = i % 5 ? 0.16 : 0.27; for (const s of [-1, 1]) a.add(box(w, 0.006, 0.024, 0.002), C.ink, { p: [s * (0.55 - w / 2), 0.68 + Math.cos(t) * 0.552, -0.02 + Math.sin(t) * 0.552], q: [t, 0, 0] }); } });
  a.part({ out: [0.98, 0.52, 0.35], spin: [0, 0.5, 0.2], late: 0.2 }, () => a.add(tube(Array.from({ length: 66 }, (_, i) => { const t = i * 0.42, r = 0.035 + i * 0.0025; return [0.3, 0.68 + Math.cos(t) * r, -0.02 + Math.sin(t) * r]; }), 0.011, 260), C.steel, M));
  a.part({ out: [-0.98, 0.56, 0.35], spin: [0, 0, 0.6], late: 0.2 }, () => { a.add(cyl(0.05, 1.1, { seg: 18 }), C.steel, { p: [0, 0.68, -0.02], q: [0, 0, Q], ...M }); a.add(cyl(0.12, 0.8, { seg: 24 }), C.purple, { p: [0, 0.68, -0.02], q: [0, 0, Q] }); });
  const m = a.build();

  // The display says how far the blade is out.
  let big = "0", small = "age";
  const draw = (x, w, h) => { x.fillStyle = "#cbd8b6"; x.fillRect(0, 0, w, h); x.fillStyle = "#1a2015"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = "700 60px Rubik, sans-serif"; x.fillText(small, w / 2, 50); x.font = "800 150px Rubik, sans-serif"; x.fillText(big, w / 2, h * 0.66); };
  const tex = canvasTex(448, 272, draw), frame = new Assembly(66); document.fonts?.ready.then(() => tex.redraw(draw));
  frame.add(box(1.06, 0.72, 0.08, 0.035), C.ink, { rough: 0.35 });
  const glass = new T.Mesh(new T.PlaneGeometry(0.9, 0.546), new T.MeshBasicMaterial({ map: tex, toneMapped: false })); glass.position.z = 0.0415;
  const front = wrap(frame.build(), glass), obj = wrap(m, front);
  return {
    obj, u: m.u, w: 1.5, d: 2.0, h: 1.45,
    say(b, s) { if (b === big && s === small) return; big = b; small = s; tex.redraw(draw); },
    update(t) {
      const k = travel(m.u.uX.value, 0.05), s = smooth(0, 1, m.u.uS.value);
      front.position.set(0, 1.035 + k * 0.62 + Math.sin(t * 0.8) * 0.03 * k, 0.695 + k * 0.95); front.rotation.x = -0.756 + k * 0.12; front.scale.setScalar(Math.max(0.001, 1 - s));
    },
  };
}

export function hook() {
  const a = new Assembly(65);
  a.part({ out: [0, 0.3, 0] }, () => {
    a.add(box(1.1, 0.035, 0.56, 0.014), C.steel, { p: [0, 0.045, 0.06], ...M }); a.add(box(1.1, 0.2, 0.04, 0.014), C.steel, { p: [0, 0.1, -0.21], ...M });
    for (const x of [-0.34, 0.34]) a.add(cyl(0.065, 0.04, { seg: 20, bevel: 0.014 }), C.brass, { p: [x, 0.075, 0.2], ...M });
  });
  a.part({ out: [0, 0.9, 0], late: 0.2 }, () => { a.add(cyl(0.028, 0.3, { seg: 12 }), C.steel, { p: [0, 0.17, 0.02], ...M }); a.add(cyl(0.1, 0.045, { seg: 24, bevel: 0.016 }), C.red, { p: [0, 0.33, 0.02], rough: 0.25 }); });
  const m = a.build();
  return { obj: m, u: m.u, w: 1.15, d: 0.65, h: 0.34 };
}
