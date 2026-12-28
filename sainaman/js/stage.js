// One camera over one long table. Every model is pinned to an element on the page
// (its slot), so the words stay ordinary HTML and the objects sit where the layout puts them.
import * as T from "./three.js?v=2";
import { studio } from "./kit.js?v=2";

const FOV = 20, D = 24, HALF = Math.tan((FOV / 2) * T.MathUtils.DEG2RAD);

export function makeStage(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.toneMapping = T.NoToneMapping;
  renderer.setClearColor(0, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(FOV, 1, 4, 90);
  scene.environment = studio(renderer);
  scene.environmentIntensity = 0.42;

  const sun = new T.DirectionalLight("#fff6e6", 2.65);
  sun.castShadow = true; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5; sun.shadow.intensity = 0.92;
  scene.add(sun, sun.target);

  const table = new T.Mesh(new T.PlaneGeometry(80, 80), new T.ShadowMaterial({ color: "#1a0d02", opacity: 0.3 }));
  table.rotation.x = -Math.PI / 2; table.receiveShadow = true; scene.add(table);

  const S = { renderer, scene, camera, sun, table, W: 1, H: 1, px: 1, el: 1, sharp: 2 };
  const ray = new T.Raycaster(), ndc = new T.Vector2(), plane = new T.Plane(new T.Vector3(0, 1, 0), 0), hit = new T.Vector3(), v = new T.Vector3();

  S.resize = () => {
    S.W = innerWidth; S.H = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, S.sharp, S.W * S.H > 9e5 ? 1.5 : 2));
    renderer.setSize(S.W, S.H, false);
    camera.aspect = S.W / S.H; camera.updateProjectionMatrix();
    S.px = S.H / (2 * D * HALF); // pixels per unit in the middle of the picture
    const reach = Math.hypot(S.W, S.H) / S.px / 2 + 2.5, c = sun.shadow.camera;
    c.left = c.bottom = -reach; c.right = c.top = reach; c.near = 1; c.far = 60; c.updateProjectionMatrix();
    const size = S.W < 700 ? 1024 : 2048;
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  };
  /** How far above the table the camera sits, in radians. */
  S.aim = (el) => {
    S.el = el;
    camera.position.set(0, Math.sin(el) * D, Math.cos(el) * D); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
    sun.position.set(-9, 20, 3.5); sun.target.position.set(0, 0, 0);
  };
  /** The point at height y that appears at pixel (x, y) on screen. */
  S.pick = (sx, sy, y = 0, out = hit) => {
    ndc.set((sx / S.W) * 2 - 1, 1 - (sy / S.H) * 2); ray.setFromCamera(ndc, camera); plane.constant = -y;
    return ray.ray.intersectPlane(plane, out);
  };
  S.ray = (sx, sy) => { ndc.set((sx / S.W) * 2 - 1, 1 - (sy / S.H) * 2); ray.setFromCamera(ndc, camera); return ray; };
  /** Fit a model's box (w across, d deep, h tall, standing on the table) into a rectangle on screen.
      lean: 1 for something that only fills the box from its lower front edge to its upper back edge. */
  S.place = (obj, r, size, { zoom = 1, left = false, lift = 0, lean = 0 } = {}) => {
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let s = (r.width / size.w / S.px) * 0.8, x = cx, y = cy;
    for (let i = 0; i < 4; i++) { // perspective: project the box, compare, correct
      const p = S.pick(x, y, 0); if (!p) return 0;
      const X = p.x, Z = p.z; let l = 1e9, t = 1e9, R = -1e9, b = -1e9;
      for (let k = 0; k < 8; k++) {
        v.set(X + (k & 1 ? 0.5 : -0.5) * size.w * s, (lift + (k & 2 ? size.h : 0)) * s, Z + ((k & 4 ? 0.5 : -0.5) * (1 - lean) + (k & 2 ? -0.5 : 0.5) * lean) * size.d * s).project(camera);
        const sx = ((v.x + 1) / 2) * S.W, sy = ((1 - v.y) / 2) * S.H; l = Math.min(l, sx); R = Math.max(R, sx); t = Math.min(t, sy); b = Math.max(b, sy);
      }
      const k = Math.min(r.width / (R - l), r.height / (b - t)) * zoom;
      x += (left ? r.left + ((R - l) * k) / 2 : cx) - (l + R) / 2; y += cy - (t + b) / 2;
      if (i < 3) s *= k; else if (S.pick(x, y, 0)) { obj.position.set(hit.x, lift * s, hit.z); obj.scale.setScalar(s); }
    }
    return s;
  };
  S.render = () => renderer.render(scene, camera);
  // If this machine cannot keep up, trade a little sharpness for smoothness.
  let slow = 0, seen = 0;
  S.pace = (ms) => {
    if (ms > 100) return; // a hiccup, not a trend
    seen++; if (ms > 21) slow++;
    if (seen < 45) return;
    if (slow > 24 && renderer.getPixelRatio() > 1) { S.sharp = Math.max(1, renderer.getPixelRatio() - 0.25); S.resize(); }
    seen = slow = 0;
  };
  /** Compile every shader ahead of time, so nothing stutters when it first appears. */
  S.warm = (objects) => {
    const was = objects.map((o) => o.visible); objects.forEach((o) => { o.visible = true; });
    renderer.compile(scene, camera); objects.forEach((o, i) => { o.visible = was[i]; });
  };
  return S;
}
