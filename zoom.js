// XelXen: a single continuous zoom.
//
// Every level is an ordinary <section>. Each one owns an "aperture", a solid
// shape in the next level's background colour. Scrolling scales the page about
// that shape until it covers the screen, and by then it *is* the next level.
// Graphics are redrawn on one canvas at every zoom, so they never blur.

import { levels } from "./levels.js?v=4";

const $ = (s) => document.querySelector(s);
const canvas = $("#field"), ctx = canvas.getContext("2d");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

let W = 0, H = 0, dpr = 1, total = 0;
let pos = 0;           // smoothed scroll position
let last = 0, running = false, dirty = true;
const L = levels.map((def) => ({ ...def, el: document.getElementById(def.id), state: {} }));
const N = L.length;
const env = { calm: calm.matches, redraw() { dirty = true; wake(); }, measure: () => measure(), W: 0, H: 0, dpr: 1 };

for (const l of L) l.setup?.(l.el, l.state, env);

// ---------- layout ----------

function measure() {
  const keep = total ? locate(scrollY) : null;
  W = env.W = document.documentElement.clientWidth;
  H = env.H = innerHeight;
  dpr = env.dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  env.dpr = dpr;

  let at = 0;
  L.forEach((l, i) => {
    l.el.style.transform = "none";
    const box = l.el.getBoundingClientRect();
    l.h = Math.max(H, l.el.offsetHeight);
    l.rect = (q) => {
      const e = typeof q === "string" ? l.el.querySelector(q) : q, r = e.getBoundingClientRect();
      return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
    };
    l.pan = Math.max(0, l.h - H);
    l.layout?.(l, env);
    const a = l.aperture(l, env);
    const p = { x: a.x + a.w / 2, y: a.y + a.h / 2 - l.pan };
    l.Z = 1.03 * (a.round ? Math.hypot(W, H) / Math.min(a.w, a.h) : Math.max(W / a.w, H / a.h));
    // Fixed point of a pure zoom that carries p to the middle of the screen.
    l.q = { x: (p.x * l.Z - W / 2) / (l.Z - 1), y: (p.y * l.Z - H / 2) / (l.Z - 1) };
    l.start = at;
    // Whole pixels: scroll positions get rounded, and a fraction would land in the level above.
    l.dwell = Math.ceil(l.pan + H * (i === 0 ? 0.12 : 0.55));
    l.dive = Math.ceil(H * (1.15 + 0.16 * Math.log2(l.Z)));
    at += l.dwell + l.dive;
  });
  total = at;
  document.body.style.height = total + H + "px";
  if (keep) {
    const l = L[keep.i];
    scrollTo(0, l.start + (keep.t > 0 ? l.dwell + keep.t * l.dive : Math.min(l.dwell, keep.pan)));
  }
  pos = scrollY;
  dirty = true;
  wake();
}

function locate(y) {
  let i = N - 1;
  while (i > 0 && y < L[i].start) i--;
  const l = L[i], d = y - l.start;
  return { i, pan: Math.min(l.pan, Math.max(0, d)), t: clamp((d - l.dwell) / l.dive) };
}

// ---------- drawing ----------

function place(l, s, ox, oy, pan, alpha, here) {
  const st = l.el.style;
  st.transform = `translate(${ox}px, ${oy - pan * s}px) scale(${s})`;
  st.opacity = alpha;
  l.el.classList.toggle("is-here", here);
}

function scene(l, s, ox, oy, pan, alpha) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * (oy - pan * s));
  // What part of this level is on screen, in its own coordinates.
  const view = { s, x0: -ox / s, y0: (-oy + pan * s) / s, x1: (W - ox) / s, y1: (canvas.height / dpr - oy + pan * s) / s, alpha };
  ctx.globalAlpha = alpha;
  l.draw(ctx, l, view, env);
  ctx.restore();
}

let shown = -1;
function render() {
  let { i, pan, t } = locate(pos);
  if (calm.matches) { if (t > 0.5) { i = (i + 1) % N; pan = 0; } t = 0; }
  const l = L[i], c = L[(i + 1) % N];
  const e = t * t * (3 - 2 * t) * 0.55 + t * 0.45;
  const s = Math.pow(l.Z, e);
  const ox = l.q.x * (1 - s), oy = l.q.y * (1 - s);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = l.ground;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  l.t = t; l.live = t < 0.02; c.live = t > 0.98;
  scene(l, s, ox, oy, pan, 1);

  const seen = new Set([l]);
  place(l, s, ox, oy, pan, 1 - smooth(1.05, 3.2, s), t === 0);
  if (t > 0) {
    const cs = s / l.Z;
    // At full zoom the child sits exactly on the screen. Undo that zoom, apply this one.
    const oxZ = l.q.x * (1 - l.Z), oyZ = l.q.y * (1 - l.Z);
    const cox = ox - oxZ * cs, coy = oy - oyZ * cs;
    const nested = c.nested ?? 0;
    const alpha = nested ? 1 : smooth(0.1, 0.62, cs);
    if (cs * W > 6) {
      scene(c, cs, cox, coy, 0, alpha);
      place(c, cs, cox, coy, 0, alpha, t >= 1);
      seen.add(c);
    }
  } else if (c.nested) {
    // The way back to the top is always visible inside the last level.
    const cs = 1 / l.Z, oxZ = l.q.x * (1 - l.Z), oyZ = l.q.y * (1 - l.Z);
    scene(c, cs, -oxZ * cs, -oyZ * cs + (l.pan - pan), 0, 1);
    place(c, cs, -oxZ * cs, -oyZ * cs + (l.pan - pan), 0, 1, false);
    seen.add(c);
  }
  for (const o of L) if (!seen.has(o) && o.el.style.opacity !== "0") place(o, 1, 0, 0, 0, 0, false);

  const now = t > 0.6 ? (i + 1) % N : i;
  depthEl.classList.toggle("is-top", i === 0 && t < 0.25);
  depthEl.classList.toggle("is-diving", t > 0.02 && t < 0.98);
  chromeEl.classList.toggle("is-under", pan > 10 && s < 1.6); // text is sliding beneath it
  if (now !== shown) {
    shown = now;
    marks.forEach((a, k) => (k === now ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
    L.forEach((o, k) => { if (k === now) o.enter?.(o, env); else o.leave?.(o, env); });
    document.querySelector('meta[name="theme-color"]').content = L[now].ground;
  }
  // How far in you are, counting every level passed on the way.
  let log = Math.log10(l.Z) * e;
  for (let k = 0; k < i; k++) log += Math.log10(L[k].Z);
  const m = Math.floor(log);
  zoomEl.textContent = log < 3 ? "×" + Math.round(10 ** log).toLocaleString("en-US") : "×" + (10 ** (log - m)).toFixed(1) + " · 10" + String(m).replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d]);
}

const marks = [...document.querySelectorAll(".depth a")], zoomEl = $("#zoom"), depthEl = $(".depth"), chromeEl = $(".chrome");

// ---------- loop: only runs while something moves ----------

function wake() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const target = scrollY;
  if (pos !== target) {
    pos += (target - pos) * (1 - Math.exp(-dt * 11));
    if (Math.abs(target - pos) < 0.4) pos = target;
    dirty = true;
  }
  // Out of the bottom, in at the top. The two frames are identical.
  if (!calm.matches && pos >= total - 1) { scrollTo(0, 0); pos = 0; dirty = true; }
  let busy = false;
  const { i, t } = locate(pos);
  for (const k of t > 0 ? [i, (i + 1) % N] : [i]) if (L[k].tick?.(L[k], dt, env)) busy = true;
  if (dirty || busy) { dirty = false; render(); }
  if (busy || dirty || pos !== scrollY) requestAnimationFrame(frame); else running = false;
}

// ---------- navigation ----------

function go(i, instant) {
  const y = L[i].start + (i ? 1 : 0);
  if (instant || calm.matches) { scrollTo(0, y); pos = y; dirty = true; wake(); return; }
  fly(y);
}
let flight = 0;
function fly(y) {
  const from = scrollY, d = y - from, ms = clamp(700 + Math.abs(d) * 0.32, 900, 4200), t0 = performance.now(), id = ++flight;
  const step = (n) => {
    if (id !== flight) return;
    const t = clamp((n - t0) / ms), e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    scrollTo(0, from + d * e);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
for (const ev of ["wheel", "touchstart", "pointerdown"]) addEventListener(ev, () => { flight++; }, { passive: true });

document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const i = L.findIndex((l) => "#" + l.id === a.getAttribute("href"));
  if (i < 0) return;
  e.preventDefault();
  history.replaceState(null, "", i ? "#" + L[i].id : location.pathname);
  go(i);
});
// Space and Page Down move by level instead of by screen.
addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea, button, a") && e.key === " ") return;
  if (e.target.closest("input, textarea")) return;
  const { i, t } = locate(scrollY);
  if (e.key === "PageDown" || (e.key === " " && !e.shiftKey)) { e.preventDefault(); go(Math.min(N - 1, i + 1)); }
  else if (e.key === "PageUp" || (e.key === " " && e.shiftKey)) { e.preventDefault(); go(Math.max(0, t > 0.1 ? i : i - 1)); }
});
// Tabbing into a level that is not on screen brings it on screen.
$("#stage").addEventListener("focusin", (e) => {
  $("#stage").scrollTop = 0;
  if (e.target.closest(".is-large")) return; // it covers the page, wherever that is
  const i = L.findIndex((l) => l.el.contains(e.target)), here = locate(scrollY);
  if (i >= 0 && (here.i !== i || here.t > 0.02)) go(i, true);
  if (i >= 0 && L[i].pan) {
    const r = e.target.getBoundingClientRect();
    if (r.top < 60 || r.bottom > H - 20) scrollTo(0, L[i].start + clamp(L[i].rect(e.target).y - H / 3, 0, L[i].pan));
  }
});

addEventListener("scroll", wake, { passive: true });
let lastW = 0;
const resized = () => {
  // while something fills the display, the page behind it stays as it was
  if (document.fullscreenElement || (innerWidth === lastW && Math.abs(innerHeight - H) <= 120)) return;
  lastW = innerWidth; measure();
};
addEventListener("resize", resized); document.addEventListener("fullscreenchange", resized);
calm.addEventListener("change", () => { env.calm = calm.matches; env.redraw(); });
history.scrollRestoration = "manual";

const asked = () => { const i = L.findIndex((l) => "#" + l.id === location.hash); if (i > 0) go(i, true); };
addEventListener("hashchange", asked);
document.fonts.ready.then(() => { lastW = innerWidth; measure(); asked(); });
measure();
export { L, go, locate };
