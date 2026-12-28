// The parts bin. Everything on this site is modelled here in code, out of a few
// primitives, and every model knows how to come apart.
import * as T from "./three.js?v=2";

export const V = (x, y, z) => new T.Vector3(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => mix(a, b, 1 - Math.exp(-k * dt));
export function rng(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- primitives ----------

const crease = (g, a = 0.6) => T.toCreasedNormals(g, a);
const cache = new Map();
const memo = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

export const box = (w, h, d, r = 0.04) => memo(`b${w},${h},${d},${r}`, () => new T.RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)));
/** A cylinder standing on y, with a small chamfer so its edge catches the light. */
export const cyl = (r, h, { top = r, bevel = 0.025, seg = 32 } = {}) => memo(`c${r},${h},${top},${bevel},${seg}`, () => {
  const b = Math.min(bevel, h / 2.1, r / 2, top / 2 || 9);
  return crease(new T.LatheGeometry([[0, -h / 2], [r - b, -h / 2], [r, -h / 2 + b], [top, h / 2 - b], [Math.max(0, top - b), h / 2], [0, h / 2]].map(([x, y]) => new T.Vector2(x, y)), seg));
});
export const lathe = (pts, seg = 40) => crease(new T.LatheGeometry(pts.map(([x, y]) => new T.Vector2(x, y)), seg), 0.5);
export const ball = (r, seg = 24) => memo(`s${r},${seg}`, () => new T.SphereGeometry(r, seg, Math.round(seg * 0.7)));
export const dome = (r, h) => memo(`d${r},${h}`, () => { // a 5 mm LED: straight sides, round top
  const p = [[0, 0], [r * 1.18, 0], [r * 1.18, h * 0.12], [r, h * 0.12], [r, h - r]];
  for (let i = 1; i <= 10; i++) p.push([r * Math.cos((i / 10) * Math.PI / 2), h - r + r * Math.sin((i / 10) * Math.PI / 2)]);
  return lathe(p, 28);
});
export const torus = (r, t, seg = 40) => memo(`t${r},${t},${seg}`, () => new T.TorusGeometry(r, t, 12, seg));
export const tube = (pts, r = 0.02, seg = 28) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => V(...p))), seg, r, 7);
export const spring = (r, h, turns, t) => memo(`sp${r},${h},${turns},${t}`, () => {
  const p = [], n = turns * 14;
  for (let i = 0; i <= n; i++) { const a = (i / 14) * Math.PI * 2; p.push(V(Math.cos(a) * r, -h / 2 + (i / n) * h, Math.sin(a) * r)); }
  return new T.TubeGeometry(new T.CatmullRomCurve3(p), n * 2, t, 6);
});
export const shape = (pts, holes = []) => {
  const s = new T.Shape(pts.map(([x, y]) => new T.Vector2(x, y)));
  for (const h of holes) s.holes.push(new T.Path(h.map(([x, y]) => new T.Vector2(x, y))));
  return s;
};
/** A shape from the path of an SVG (M and C only), scaled by k around x, y and turned the right way up. */
export const drawn = (d, k, x, y) => {
  const s = new T.Shape();
  for (const [, c, v] of d.matchAll(/([MC])([^MCZ]+)/g)) {
    const n = v.trim().split(/[\s,]+/).map((q, i) => (i % 2 ? y - q : q - x) * k);
    if (c === "M") s.moveTo(n[0], n[1]); else for (let i = 0; i < n.length; i += 6) s.bezierCurveTo(...n.slice(i, i + 6));
  }
  return s;
};
/** Extrude in +z, centred on z, with an optional bevel that stays inside the outline. */
export const extrude = (s, depth, bevel = 0, seg = 2, curve = 14) => {
  const g = new T.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: seg, curveSegments: curve });
  g.translate(0, 0, -depth / 2 + bevel);
  // Only the edge is round. The two faces are flat, and shading them with the edge's normals shows their triangles.
  const e = crease(g, 0.55), P = e.attributes.position, N = e.attributes.normal, on = (i) => (Math.abs(Math.abs(P.getZ(i)) - depth / 2) < 1e-5 ? Math.sign(P.getZ(i)) : 0);
  for (let i = 0; i < P.count; i += 3) if (on(i) && on(i) === on(i + 1) && on(i) === on(i + 2)) for (let k = 0; k < 3; k++) N.setXYZ(i + k, 0, 0, on(i));
  return e;
};
export const gear = (r, teeth, depth, hole = r * 0.22) => memo(`g${r},${teeth},${depth},${hole}`, () => {
  const p = [], d = (r * Math.PI) / teeth / 1.5, step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) for (const [f, q] of [[-0.3, r - d], [-0.15, r], [0.15, r], [0.3, r - d]]) p.push([Math.cos((i + f) * step) * q, Math.sin((i + f) * step) * q]);
  const ring = (x, y, q, n = 18) => Array.from({ length: n }, (_, i) => [x + Math.cos((-i / n) * Math.PI * 2) * q, y + Math.sin((-i / n) * Math.PI * 2) * q]);
  const holes = [ring(0, 0, hole)];
  if (r > 0.13) for (let i = 0; i < 5; i++) holes.push(ring(Math.cos(i * 1.2566) * r * 0.55, Math.sin(i * 1.2566) * r * 0.55, r * 0.15, 12));
  return extrude(shape(p, holes), depth, Math.min(0.012, depth / 4), 1);
});

// ---------- an assembly: many parts, one draw call, and a dial that takes it apart ----------

const AXIS = /* glsl */ `
  attribute vec3 aC; attribute vec3 aD; attribute vec4 aR; attribute vec3 aS; attribute vec3 aM;
  uniform float uX; uniform float uS; uniform float uT;
  mat3 turn(vec3 v) {
    float a = length(v); if (a < 1e-4) return mat3(1.0);
    vec3 k = v / a; float s = sin(a), c = cos(a), t = 1.0 - c;
    return mat3(t*k.x*k.x+c, t*k.x*k.y+s*k.z, t*k.x*k.z-s*k.y, t*k.x*k.y-s*k.z, t*k.y*k.y+c, t*k.y*k.z+s*k.x, t*k.x*k.z+s*k.y, t*k.y*k.z-s*k.x, t*k.z*k.z+c);
  }
  void apart(inout vec3 p, inout vec3 n) {
    float id = aS.x * 17.0 + aS.z * 9.0;
    float k = clamp(uX * 1.4 - aR.w * 0.4, 0.0, 1.0); k = k * k * (3.0 - 2.0 * k);
    float s = clamp(uS * 1.5 - fract(id) * 0.5, 0.0, 1.0); s = s * s * (3.0 - 2.0 * s);
    mat3 R = turn(aR.xyz * k + aS * 5.0 * s + vec3(sin(uT * 0.9 + id), cos(uT * 0.7 + id), sin(uT * 0.6 - id)) * 0.05 * k);
    vec3 c = aC + aD * k + vec3(0.0, sin(uT * 0.8 + id) * 0.035 * k, 0.0);
    float w = s * 2.4; mat2 q = mat2(cos(w), sin(w), -sin(w), cos(w));
    vec3 far = aC + aD + aS * 3.4 + vec3(0.0, 2.2 + aS.y, 0.0); far.xz = q * far.xz;
    n = R * n;
    p = R * (p - aC) * (1.0 - s * s * 0.999) + mix(c, far, s);
  }`;

export class Assembly {
  constructor(seed = 1) { this.items = []; this.stack = [new T.Matrix4()]; this.now = null; this.r = rng(seed); this.verts = 0; }
  get m() { return this.stack.at(-1); }
  /** Everything added inside fn is placed relative to p and q. */
  at(p = [0, 0, 0], q = [0, 0, 0], fn, s = 1) {
    this.stack.push(this.m.clone().multiply(new T.Matrix4().compose(V(...p), new T.Quaternion().setFromEuler(new T.Euler(...q)), typeof s === "number" ? V(s, s, s) : V(...s))));
    fn(); this.stack.pop();
    return this;
  }
  /** One part: whatever fn adds moves together. out is where it goes, spin how it turns, late when (0 to 1). */
  part({ out = [0, 0, 0], spin = [0, 0, 0], late = 0 }, fn) {
    const r = this.r, prev = this.now;
    this.now = { out: V(...out).applyMatrix3(new T.Matrix3().setFromMatrix4(this.m)), spin, late, s: [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1], from: this.items.length };
    fn(); this.now = prev;
    return this;
  }
  add(geo, color, { p = [0, 0, 0], q = [0, 0, 0], s = 1, metal = 0, rough = 0.42, glow = 0 } = {}) {
    if (!this.now) return this.part({}, () => this.add(geo, color, { p, q, s, metal, rough, glow }));
    const m = this.m.clone().multiply(new T.Matrix4().compose(V(...p), new T.Quaternion().setFromEuler(new T.Euler(...q)), typeof s === "number" ? V(s, s, s) : V(...s)));
    this.items.push({ geo, m, color: new T.Color(color), mrg: [metal, rough, glow], part: this.now });
    this.verts += geo.attributes.position.count;
    return this;
  }
  /** dark = [y0, y1, k]: shade things toward k near the bottom of a deep box, where light would not reach. */
  build({ dark } = {}) {
    const n = this.verts, f = (k) => new Float32Array(n * k), pos = f(3), nor = f(3), col = f(3), aM = f(3), aC = f(3), aD = f(3), aR = f(4), aS = f(3), idx = [];
    const parts = new Map(), v = V(), nm = new T.Matrix3();
    let o = 0;
    for (const it of this.items) {
      const g = it.geo, P = g.attributes.position, N = g.attributes.normal, start = o;
      nm.getNormalMatrix(it.m);
      const flip = it.m.determinant() < 0;
      if (!parts.has(it.part)) parts.set(it.part, { lo: V(1e9, 1e9, 1e9), hi: V(-1e9, -1e9, -1e9), ranges: [] });
      const b = parts.get(it.part);
      for (let i = 0; i < P.count; i++, o++) {
        v.fromBufferAttribute(P, i).applyMatrix4(it.m); v.toArray(pos, o * 3); b.lo.min(v); b.hi.max(v);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); v.toArray(nor, o * 3);
        it.color.toArray(col, o * 3); if (dark) { const k = mix(dark[2], 1, clamp((pos[o * 3 + 1] - dark[0]) / (dark[1] - dark[0]))); col[o * 3] *= k; col[o * 3 + 1] *= k; col[o * 3 + 2] *= k; } aM.set(it.mrg, o * 3);
      }
      const I = g.index, c = I ? I.count : P.count;
      for (let i = 0; i < c; i += 3) { const a = start + (I ? I.getX(i) : i), d = start + (I ? I.getX(i + 1) : i + 1), e = start + (I ? I.getX(i + 2) : i + 2); flip ? idx.push(a, e, d) : idx.push(a, d, e); }
      b.ranges.push([start, o]);
    }
    for (const [p, b] of parts) {
      const c = b.lo.add(b.hi).multiplyScalar(0.5);
      for (const [a, z] of b.ranges) for (let i = a; i < z; i++) { c.toArray(aC, i * 3); p.out.toArray(aD, i * 3); aR.set([...p.spin, p.late], i * 4); aS.set(p.s, i * 3); }
    }
    const g = new T.BufferGeometry();
    for (const [k, a, s] of [["position", pos, 3], ["normal", nor, 3], ["color", col, 3], ["aM", aM, 3], ["aC", aC, 3], ["aD", aD, 3], ["aR", aR, 4], ["aS", aS, 3]]) g.setAttribute(k, new T.BufferAttribute(a, s));
    g.setIndex(new T.BufferAttribute(new Uint32Array(idx), 1));
    this.items = null;
    return dress(g);
  }
}

/** The mesh for an assembly's geometry, with dials of its own. Two meshes can share one geometry. */
export function dress(g) {
  const u = { uX: { value: 0 }, uS: { value: 0 }, uT: { value: 0 }, uGlow: { value: 1 } };
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + AXIS + "\nvarying vec3 vM;")
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = normal; vec3 placed = position; apart(placed, objectNormal); vM = aM;")
      .replace("#include <begin_vertex>", "vec3 transformed = placed;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vM; uniform float uGlow;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vM.y;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vM.x;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vColor.rgb * vM.z * uGlow;");
  };
  mat.customProgramCacheKey = () => "assembly";
  const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + AXIS).replace("#include <begin_vertex>", "vec3 transformed = position; vec3 unused = vec3(0.0, 1.0, 0.0); apart(transformed, unused);");
  };
  depth.customProgramCacheKey = () => "assembly-depth";
  const mesh = new T.Mesh(g, mat);
  mesh.customDepthMaterial = depth; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.u = u;
  return mesh;
}

// ---------- components, sized for a unit of about 5 cm ----------

export const C = {
  steel: "#c9ccd2", brass: "#e0a93b", copper: "#d9743a", ink: "#17181c", white: "#f4f4f2", green: "#0f9d58", teal: "#00858f", navy: "#1d2f6f",
  red: "#e5322d", orange: "#ff7a1a", yellow: "#ffc62b", blue: "#2468f2", sky: "#59c3f5", pink: "#ff5fa2", purple: "#7b4be0", mint: "#5fd6a8", tan: "#c79a63", grey: "#8b9099",
};
const METAL = { metal: 1, rough: 0.28 };

export const comp = {
  chip(a, w = 0.34, d = 0.2, legs = 6) {
    a.add(box(w, 0.07, d, 0.012), C.ink, { p: [0, 0.055, 0], rough: 0.55 });
    a.add(cyl(0.016, 0.01, { seg: 12 }), "#55585f", { p: [-w / 2 + 0.045, 0.091, d / 2 - 0.045] });
    for (let i = 0; i < legs; i++) for (const s of [-1, 1]) a.add(box((w / legs) * 0.42, 0.02, 0.06, 0.004), C.steel, { p: [-w / 2 + ((i + 0.5) * w) / legs, 0.022, s * (d / 2 + 0.018)], ...METAL });
  },
  cap(a, r = 0.075, h = 0.22, color = C.navy) {
    a.add(cyl(r, h, { bevel: 0.02, seg: 24 }), color, { p: [0, h / 2, 0], rough: 0.3 });
    a.add(cyl(r * 0.82, 0.012, { seg: 24 }), C.steel, { p: [0, h + 0.002, 0], ...METAL });
    a.add(box(r * 0.5, h * 0.92, 0.006, 0.002), "#dfe4ea", { p: [0, h / 2, r * 0.985] });
  },
  resistor(a, bands = [C.red, C.purple, C.brass]) {
    const g = memo("res", () => new T.CapsuleGeometry(0.034, 0.1, 6, 14));
    a.add(g, "#e7c492", { p: [0, 0.05, 0], q: [0, 0, Math.PI / 2] });
    bands.forEach((b, i) => a.add(cyl(0.0362, 0.014, { bevel: 0.001, seg: 16 }), b, { p: [-0.035 + i * 0.033, 0.05, 0], q: [0, 0, Math.PI / 2] }));
    a.add(memo("leg", () => new T.CylinderGeometry(0.007, 0.007, 0.3, 6)), C.steel, { p: [0, 0.05, 0], q: [0, 0, Math.PI / 2], ...METAL });
  },
  led(a, color = C.red, h = 0.16, glow = 1.1) { a.add(dome(h * 0.36, h), color, { p: [0, 0.01, 0], rough: 0.15, glow }); },
  screw(a, r = 0.05, color = C.brass) {
    a.add(cyl(r, 0.035, { bevel: 0.012, seg: 20 }), color, { p: [0, 0.07, 0], ...METAL });
    a.add(cyl(r * 0.45, 0.1, { seg: 10 }), color, { p: [0, 0.03, 0], ...METAL });
    a.add(box(r * 1.5, 0.012, r * 0.3, 0.002), "#6a4c14", { p: [0, 0.087, 0], q: [0, 0.6, 0], metal: 0.6 });
  },
  gear(a, r = 0.14, teeth = 14, color = C.yellow) {
    a.add(gear(r, teeth, 0.055), color, { p: [0, 0.05, 0], q: [Math.PI / 2, 0, 0], rough: 0.35 });
    a.add(cyl(r * 0.2, 0.12, { seg: 14 }), C.steel, { p: [0, 0.06, 0], ...METAL });
  },
  cell(a, r = 0.075, h = 0.36, color = C.orange) { // a battery on its side
    a.at([0, r, 0], [0, 0, Math.PI / 2], () => {
      a.add(cyl(r, h * 0.7, { seg: 26 }), C.ink, { p: [0, -h * 0.15, 0], rough: 0.3 });
      a.add(cyl(r * 1.002, h * 0.3, { seg: 26 }), color, { p: [0, h * 0.35, 0], rough: 0.3 });
      a.add(cyl(r * 0.4, 0.03, { seg: 14 }), C.steel, { p: [0, h / 2 + 0.013, 0], ...METAL });
    });
  },
  crystal(a) { a.add(box(0.17, 0.07, 0.07, 0.034), C.steel, { p: [0, 0.045, 0], ...METAL }); },
  plug(a, n = 4, color = C.white) { a.add(box(n * 0.055 + 0.03, 0.11, 0.1, 0.012), color, { p: [0, 0.055, 0] }); for (let i = 0; i < n; i++) a.add(box(0.018, 0.06, 0.018, 0.003), C.brass, { p: [(i - (n - 1) / 2) * 0.055, 0.12, 0], ...METAL }); },
  pot(a, color = C.blue) { a.add(box(0.17, 0.13, 0.17, 0.014), color, { p: [0, 0.065, 0] }); a.add(cyl(0.05, 0.02, { seg: 20 }), C.brass, { p: [0, 0.137, 0], ...METAL }); a.add(box(0.075, 0.01, 0.016, 0.002), "#6a4c14", { p: [0, 0.149, 0], q: [0, 0.8, 0] }); },
  coil(a, color = C.copper) { for (let i = 0; i < 14; i++) { const t = (i / 14) * Math.PI * 2; a.add(torus(0.036, 0.014, 14), color, { p: [Math.cos(t) * 0.07, 0.045, Math.sin(t) * 0.07], q: [0, -t, 0], metal: 0.9, rough: 0.3 }); } a.add(torus(0.07, 0.03, 24), "#2f7d4f", { p: [0, 0.045, 0], q: [Math.PI / 2, 0, 0] }); },
  button(a, color = C.red) { a.add(box(0.15, 0.06, 0.15, 0.012), C.ink, { p: [0, 0.03, 0] }); a.add(cyl(0.047, 0.06, { seg: 20 }), color, { p: [0, 0.085, 0], rough: 0.25 }); },
  motor(a, r = 0.1, h = 0.26, color = C.steel) { a.at([0, r, 0], [0, 0, Math.PI / 2], () => { a.add(cyl(r, h, { seg: 28 }), color, { ...METAL }); a.add(cyl(r * 0.92, 0.05, { seg: 28 }), C.white, { p: [0, -h / 2 - 0.015, 0] }); a.add(cyl(r * 0.16, 0.14, { seg: 10 }), C.steel, { p: [0, h / 2 + 0.06, 0], ...METAL }); }); },
  spring(a, color = C.steel) { a.add(spring(0.045, 0.26, 7, 0.011), color, { p: [0, 0.06, 0], q: [0, 0, Math.PI / 2], ...METAL }); },
  marble(a, color = C.sky) { a.add(ball(0.065), color, { p: [0, 0.065, 0], rough: 0.08 }); },
};

/** Studio light for reflections: a dark room with a few big softboxes in it. */
export function studio(renderer, warm = 1) {
  const s = new T.Scene(), g = new T.PlaneGeometry(1, 1);
  const panel = (w, h, p, k, c = "#fff") => { const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.scale.set(w, h, 1); m.position.set(...p); m.lookAt(0, 0, 0); s.add(m); };
  s.add(new T.Mesh(new T.SphereGeometry(30, 24, 16), new T.MeshBasicMaterial({ color: new T.Color("#8d95a3").multiplyScalar(0.55 * warm), side: T.BackSide })));
  panel(12, 9, [-6, 13, 5], 5.5, "#fffaf0"); panel(5, 14, [15, 5, 3], 3); panel(4, 12, [-15, 4, -5], 2.4, "#dfeaff"); panel(16, 3, [0, 5, -16], 3.2); panel(16, 9, [3, 5, 17], 2.1, "#fff8ec"); panel(30, 30, [0, -14, 0], 0.55);
  const p = new T.PMREMGenerator(renderer), t = p.fromScene(s, 0.035).texture;
  p.dispose();
  return t;
}

// ---------- shared shapes ----------

export const Q = Math.PI / 2;
/** The same colour, lighter or darker. */
export const tone = (c, k) => "#" + new T.Color(c).multiplyScalar(k).getHexString();
/** Round every corner of an outline. */
export const round = (pts, r = 0.1, n = 5) => pts.flatMap(([x, y], i) => {
  const [ax, ay] = pts[(i - 1 + pts.length) % pts.length], [bx, by] = pts[(i + 1) % pts.length], la = Math.hypot(ax - x, ay - y), lb = Math.hypot(bx - x, by - y), k = Math.min(r, la / 2.05, lb / 2.05);
  const p = [x + ((ax - x) / la) * k, y + ((ay - y) / la) * k], q = [x + ((bx - x) / lb) * k, y + ((by - y) / lb) * k];
  return Array.from({ length: n + 1 }, (_, j) => { const t = j / n, u = 1 - t; return [u * u * p[0] + 2 * u * t * x + t * t * q[0], u * u * p[1] + 2 * u * t * y + t * t * q[1]]; });
});
export const arc = (x, y, r, from, to, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const t = from + ((to - from) * i) / n; return [x + Math.cos(t) * r, y + Math.sin(t) * r]; });
export const rect = (w, h, r = 0.05, n) => round([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], r, n);
/** An open-topped box standing on y = 0. */
export const tub = (a, w, h, d, t, c, o) => {
  a.add(box(w, t, d, 0.012), c, { p: [0, t / 2, 0], ...o });
  for (const s of [-1, 1]) { a.add(box(t, h, d, 0.012), c, { p: [s * (w / 2 - t / 2), h / 2, 0], ...o }); a.add(box(w, h, t, 0.012), c, { p: [0, h / 2, s * (d / 2 - t / 2)], ...o }); }
};
export const pcb = (a, w, d, c = C.green, fill = 1, r = a.r) => { // a board with something on it, lying flat
  a.add(box(w, 0.035, d, 0.012), c, { p: [0, 0.018, 0], rough: 0.5 });
  const kinds = [() => comp.chip(a, 0.24, 0.16, 5), () => comp.cap(a, 0.05, 0.14, [C.navy, C.orange, C.purple][Math.floor(r() * 3)]), () => comp.led(a, [C.red, C.yellow, C.sky][Math.floor(r() * 3)], 0.11), () => comp.crystal(a), () => comp.resistor(a)];
  const nx = Math.max(1, Math.floor(w / 0.3)), nz = Math.max(1, Math.floor(d / 0.24));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (r() < 0.85 * fill) a.at([(-0.5 + (i + 0.5) / nx) * w * 0.94, 0.035, (-0.5 + (j + 0.5) / nz) * d * 0.9], [0, 0, 0], kinds[Math.floor(r() * kinds.length)], Math.min(1, (w / nx) * 3.1));
};
/** How far a part has moved for a given dial setting; matches the shader. */
export const travel = (x, late = 0) => { const k = clamp(x * 1.4 - late * 0.4); return k * k * (3 - 2 * k); };
