// The name. Each letter is a case with a lid, and every one is packed with parts.
import * as T from "./three.js?v=2";
import { GLYPHS } from "./glyphs.js?v=2";
import { Assembly, C, clamp, comp, extrude, rng, shape, smooth, tube } from "./kit.js?v=2";

const DEEP = 0.36, WALL = 0.036, EDGE = 0.03; // how deep a case is, how thick its walls are, and how far the lid's edge is rounded

/**
 * A closed, counter-clockwise outline moved in by d, or out if d is negative. Every side shifts in
 * parallel, so a wall stays as thick in a sharp corner as anywhere else: moving the points instead made
 * it so thin there that its two rounded rims crossed, and a flat sheet closed the gaps in N, M and A.
 * Corners that open up turn round, and sides that shrink to nothing are dropped.
 */
function inset(pts, d) {
  const n = pts.length, way = pts.map(([x, y], i) => { const [u, v] = pts[(i + 1) % n]; return Math.atan2(v - y, u - x); });
  const sides = pts.flatMap(([x, y], i) => {
    const w = way[i] - way[(i || n) - 1], turn = Math.atan2(Math.sin(w), Math.cos(w)), k = turn * d < 0 ? Math.ceil(Math.abs(turn) / 0.35) : 1;
    return Array.from({ length: k }, (_, j) => { const t = way[i] - (turn * (k - 1 - j)) / k, a = Math.cos(t), b = Math.sin(t); return { x: x - b * d, y: y + a * d, a, b }; });
  });
  for (;;) {
    const m = sides.length, at = sides.map((s, i) => { // where each side meets the one before it
      const o = sides[(i || m) - 1], c = o.a * s.b - o.b * s.a, t = ((s.x - o.x) * s.b - (s.y - o.y) * s.a) / c;
      return Math.abs(c) < 1e-6 ? [s.x, s.y] : [o.x + o.a * t, o.y + o.b * t];
    });
    let gone = -1, least = 0.002;
    sides.forEach((s, i) => { const [u, v] = at[(i + 1) % m], l = (u - at[i][0]) * s.a + (v - at[i][1]) * s.b; if (l < least) { least = l; gone = i; } });
    if (gone < 0) return at;
    sides.splice(gone, 1);
  }
}
/** The same outline with every outer corner at least as round as r, so that an edge of that width goes around it without folding over. */
const soften = (p, r) => inset(inset(p, r), -r);
const area = (p) => p.reduce((s, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return s + x * b - a * y; }, 0) / 2;
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [a, b] = p[i], [u, v] = p[j]; if (b > y !== v > y && x < ((u - a) * (y - b)) / (v - b) + a) c = !c; } return c; };

// What each case is packed with: [part, half width, half depth, how many to try]
const B = {
  chip: (a) => comp.chip(a), chipS: (a) => comp.chip(a, 0.2, 0.15, 4), cap: (a, r) => comp.cap(a, 0.062, 0.2, [C.navy, C.purple, C.teal][Math.floor(r() * 3)]), capS: (a, r) => comp.cap(a, 0.042, 0.13, [C.orange, C.blue, C.ink][Math.floor(r() * 3)]),
  res: (a, r) => comp.resistor(a, [[C.red, C.purple, C.brass], [C.blue, C.ink, C.orange], [C.green, C.blue, C.brass]][Math.floor(r() * 3)]), led: (a, r) => comp.led(a, [C.red, C.yellow, C.green, C.sky, C.pink][Math.floor(r() * 5)], 0.13), screw: (a) => comp.screw(a, 0.042), gearL: (a, r) => comp.gear(a, 0.13, 14, [C.yellow, C.white, C.red][Math.floor(r() * 3)]), gearS: (a, r) => comp.gear(a, 0.075, 9, [C.sky, C.brass, C.pink][Math.floor(r() * 3)]),
  cell: (a) => comp.cell(a, 0.066, 0.3), xtal: (a) => comp.crystal(a), plug: (a, r) => comp.plug(a, 3, [C.white, C.red, C.yellow][Math.floor(r() * 3)]), pot: (a, r) => comp.pot(a, [C.blue, C.sky][Math.floor(r() * 2)]), coil: (a) => comp.coil(a), btn: (a, r) => comp.button(a, [C.red, C.yellow, C.green, C.blue][Math.floor(r() * 4)]), motor: (a) => comp.motor(a, 0.082, 0.2), spr: (a) => comp.spring(a), mar: (a, r) => comp.marble(a, [C.sky, C.pink, C.yellow, C.mint, C.purple][Math.floor(r() * 5)]),
};
const SIZE = { chip: [0.19, 0.13], chipS: [0.12, 0.11], cap: [0.075, 0.075], capS: [0.055, 0.055], res: [0.14, 0.045], led: [0.06, 0.06], screw: [0.052, 0.052], gearL: [0.135, 0.135], gearS: [0.08, 0.08], cell: [0.17, 0.075], xtal: [0.095, 0.045], plug: [0.105, 0.06], pot: [0.095, 0.095], coil: [0.115, 0.115], btn: [0.085, 0.085], motor: [0.16, 0.09], spr: [0.14, 0.055], mar: [0.07, 0.07] };
const PACK = [ // one mood per letter
  { floor: "#0e7c86", big: ["chip", "cap", "plug"], small: ["res", "led", "xtal", "capS", "screw"] },
  { floor: "#d8187c", big: ["gearL", "motor", "gearS"], small: ["gearS", "screw", "spr", "mar"] },
  { floor: "#2445c8", big: ["cell", "btn"], small: ["led", "screw", "res"] },
  { floor: "#12305e", big: ["pot", "coil", "chip"], small: ["capS", "res", "led", "screw"] },
  { floor: "#6a35d6", big: ["btn", "chipS", "gearL"], small: ["led", "mar", "gearS"] },
  { floor: "#0f8f5b", big: ["chip", "cap", "coil", "plug"], small: ["res", "xtal", "led", "capS"] },
  { floor: "#e2452b", big: ["cell", "motor", "gearL"], small: ["screw", "gearS", "spr"] },
  { floor: "#0b6ea8", big: ["cap", "pot", "chipS"], small: ["led", "capS", "res", "mar"] },
  { floor: "#c2185b", big: ["gearL", "coil", "btn"], small: ["mar", "gearS", "led"] },
  { floor: "#1c7f4b", big: ["chipS", "plug"], small: ["res", "led", "xtal"] },
  { floor: "#3b2fb5", big: ["motor", "cell", "chip", "cap"], small: ["gearS", "screw", "mar", "led", "res"] },
];

export function makeName(shell) {
  const group = new T.Group(), letters = [], word = "SAINAMANVIG";
  const lidMat = new T.MeshStandardMaterial({ color: shell, roughness: 0.5, metalness: 0 });
  const shellHex = "#" + new T.Color(shell).getHexString();
  const built = {};
  for (const ch of new Set(word)) {
    const g = GLYPHS[ch], [first, ...holes] = g.c.map((p) => (area(p) < 0 ? p.slice().reverse() : p)).sort((a, b) => area(b) - area(a)); // counter-clockwise, the outside first
    const main = soften(first, EDGE + 0.004);
    const inner = inset(main, WALL), innerHoles = holes.map((h) => inset(h, -WALL)), deep = inset(main, WALL + 0.008), deepHoles = holes.map((h) => inset(h, -WALL - 0.008));
    const cw = (p) => p.slice().reverse();
    built[ch] = {
      w: g.w, deep, deepHoles,
      back: extrude(shape(main, holes.map(cw)), 0.05, 0.012), floor: extrude(shape(inner, innerHoles.map(cw)), 0.02),
      walls: [extrude(shape(main, [cw(inner)]), DEEP, 0.008, 1), ...innerHoles.map((h, i) => extrude(shape(h, [cw(holes[i])]), DEEP, 0.008, 1))],
      lid: extrude(shape(main, holes.map(cw)), 0.075, EDGE, 4),
    };
  }
  // Lay everything out flat on the table: letter x is x, letter y is -z, up is up.
  const FLAT = [-Math.PI / 2, 0, 0];
  [...word].forEach((ch, i) => {
    const b = built[ch], pack = PACK[i], r = rng(31 + i * 7), L = { ch, i, w: b.w, open: 0, vel: 0, want: 0, until: 0, off: new T.Group() };
    const mesh = (() => {
      const a = new Assembly(100 + i);
      const up = (h) => [0, h, 0];
      a.part({ out: [0, -0.02, 0] }, () => { a.add(b.back, shellHex, { p: up(0.025), q: FLAT, rough: 0.5 }); for (const w of b.walls) a.add(w, shellHex, { p: up(DEEP / 2), q: FLAT, rough: 0.5 }); a.add(b.floor, pack.floor, { p: up(0.058), q: FLAT, rough: 0.6 }); });
      // Pack it like a suitcase: big things first, then fill the gaps.
      const put = [], room = (x, y) => inside(b.deep, x, y) && !b.deepHoles.some((h) => inside(h, x, y)), fits = (x, y, hw, hh) => {
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) if (!room(x + u * hw, y + v * hh)) return false;
        return !put.some((o) => Math.abs(o.x - x) < o.w + hw + 0.006 && Math.abs(o.y - y) < o.h + hh + 0.006);
      };
      const lay = (kinds, tries, size) => {
        for (let t = 0; t < tries; t++) {
          const k = kinds[Math.floor(r() * kinds.length)], turn = r() < 0.5, [hw, hh] = SIZE[k].map((v) => v * size), w = turn ? hh : hw, h = turn ? hw : hh, x = r() * b.w, y = r();
          if (!fits(x, y, w, h)) continue;
          put.push({ x, y, w, h });
          a.at([x, 0.07, -y], [0, turn ? Math.PI / 2 : r() < 0.5 ? Math.PI : 0, 0], () => a.part({ out: [(x - b.w / 2) * 0.9, 0.7 + r() * 1.5, (0.5 - y) * 0.9].map((v, q) => (q === 1 ? v : turn ? v * 0.3 : v)), spin: [r() * 3 - 1.5, r() * 4 - 2, r() * 3 - 1.5], late: r() * 0.5 }, () => B[k](a, r)), size);
        }
      };
      lay(pack.big, 500, 1); lay(pack.small, 1800, 0.95); lay(["led", "capS", "screw", "mar", "gearS"], 2600, 0.72);
      // A couple of loose wires over the top, wherever there is no wall in between.
      for (let q = 0, t = 0; q < 2 && t < 60; t++) {
        const A = put[Math.floor(r() * put.length)], Z = put[Math.floor(r() * put.length)], M = { x: (A.x + Z.x) / 2 + 0.04, y: (A.y + Z.y) / 2 }, d = Math.hypot(A.x - Z.x, A.y - Z.y);
        if (d < 0.12 || d > 0.5 || ![0, 0.2, 0.4, 0.6, 0.8, 1].every((k) => [A, Z].every((e) => room(e.x + (M.x - e.x) * k, e.y + (M.y - e.y) * k)))) continue;
        a.part({ out: [0, 1.1, 0], spin: [0.4, 0.8, 0] }, () => a.add(tube([[A.x, 0.12, -A.y], [A.x, 0.25, -A.y], [M.x, 0.3, -M.y], [Z.x, 0.25, -Z.y], [Z.x, 0.12, -Z.y]], 0.013), [C.red, C.yellow, C.white, C.green][Math.floor(r() * 4)]));
        q++;
      }
      return a.build({ dark: [0.05, DEEP * 0.85, 0.66] });
    })();
    L.mesh = mesh; L.u = mesh.u;
    // The lid swings on the edge nearest the outside of the word.
    const lid = new T.Mesh(b.lid, lidMat), hinge = new T.Group();
    lid.castShadow = lid.receiveShadow = true;
    lid.rotation.x = -Math.PI / 2; hinge.add(lid); L.hinge = hinge; L.lid = lid;
    L.off.add(mesh, hinge); group.add(L.off); letters.push(L);
  });

  let bounds = { w: 1, h: 1 };
  /** rows is a list of strings that together spell the name. */
  function arrange(rows, gap = 0.26) {
    let i = 0;
    const track = 0.0, widths = rows.map((s) => [...s].reduce((a, c) => a + GLYPHS[c].w + track, 0)), W = Math.max(...widths), Hh = rows.length + gap * (rows.length - 1);
    rows.forEach((s, j) => {
      let x = -W / 2;
      for (const c of s) {
        const L = letters[i++];
        L.x = x; L.z = -Hh / 2 + 1 + j * (1 + gap); L.off.position.set(x, 0, L.z);
        const left = x + L.w / 2 < 0; // lids open away from the middle
        L.side = left ? -1 : 1; L.hinge.position.set(left ? 0.03 : L.w - 0.03, DEEP + 0.034, 0); L.lid.position.x = -L.hinge.position.x;
        x += L.w + track;
      }
    });
    bounds = { w: W, h: Hh, last: widths.at(-1) };
    return bounds;
  }
  function update(dt, time, { calm, apart = 0, scatter = 0, shut = 0 }) {
    for (const L of letters) {
      const want = shut ? 0 : Math.max(L.want, time < L.until ? 1 : 0, smooth(0, 0.35, apart));
      if (calm) L.open = want;
      else { L.vel += ((want - L.open) * 95 - L.vel * 11.5) * dt; L.open += L.vel * dt; if (L.open < 0) { L.open = 0; L.vel *= -0.25; } }
      L.hinge.rotation.z = -L.side * (L.open * -1.72 - apart * 0.9);
      const s = clamp(scatter * 1.3 - (L.i / 11) * 0.3);
      L.lid.scale.setScalar(Math.max(0.001, 1 - s)); L.hinge.position.y = DEEP + 0.034 + apart * (0.7 + (L.i % 3) * 0.35) + s * 3;
      L.u.uX.value = Math.max(apart, clamp(L.open - 0.35) * 0.05); L.u.uS.value = s; L.u.uT.value = time;
    }
  }
  return { group, letters, arrange, update, lidMat, get bounds() { return bounds; } };
}
