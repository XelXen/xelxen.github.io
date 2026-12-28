// Ties the page to the table: which object sits in which slot, how far apart it is,
// and what happens when you poke it.
import * as T from "./three.js?v=1";
import { Assembly, C, clamp, comp, damp, mix, smooth, spring } from "./kit.js?v=1";
import { makeStage } from "./stage.js?v=1";
import { makeName } from "./name.js?v=1";
import * as Story from "./story.js?v=1";
import { makeThing, twin } from "./things.js?v=1";
import * as Tape from "./tape.js?v=1";
import { usePhone } from "./phone.js?v=1";

const root = document.documentElement, $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const calmQ = matchMedia("(prefers-reduced-motion: reduce)"), noHover = matchMedia("(hover: none)");
let calm = calmQ.matches; calmQ.addEventListener("change", () => { calm = calmQ.matches; wake(); });

let stir = 0;
function wake() { stir = performance.now() + 400; }

let S = null;
try { if (root.classList.contains("has-3d")) S = makeStage($("#table")); } catch (e) { console.warn("No 3D here:", e.message); root.classList.remove("has-3d"); }
if (S) { try { start(); } catch (e) { root.classList.remove("has-3d"); throw e; } } // the plain page is always underneath

function start() {
  const hero = $(".hero"), heroPin = $(".hero__pin"), slots = { top: $('[data-name="top"]'), end: $('[data-name="end"]') }, work = $("#work"), sheet = $(".sheet"), hi = $("#hi");
  const pointer = { x: -1e4, y: -1e4, over: false }, paperOf = (el) => getComputedStyle(el).getPropertyValue("--paper").trim();
  let W = 0, H = 0, time = 0, el = 1.05, clear = 0, name = null, rowsKey = "", open = null, last = performance.now();

  // ---------- models, built one at a time so the page never stalls ----------
  const lamp = new T.PointLight("#ff4a26", 0, 0, 1.6); S.scene.add(lamp); // always present, usually off: adding a light later would recompile every shader
  name = makeName("#ffb81c"); S.scene.add(name.group);
  const story = $$(".ch").map((sec) => ({ sec, slot: $(".slot", sec), id: sec.dataset.model, m: null, x: 0, yaw: 0, spin: 0, p: 0 }));
  const things = $$(".thing").map((li) => ({ li, slot: $(".slot", li), id: li.id, title: $("button", li), m: null, x: 0, hot: false, k: 0, yaw: 0, spin: 0 }));
  const left = { slot: $("[data-left]"), m: null };
  const byId = Object.fromEntries(story.map((s) => [s.id, s]));
  const years = $(".years"), marks = $$("li", years).map(readMark), reel = { slot: $(".slot--reel"), tape: "measure", m: null, x: 0, hot: false, flip: false }, hook = { slot: $(".slot--hook"), tape: "hook", m: null };
  function build(o, ahead = false) { // ahead of time: nothing on screen is waiting for it
    if (o.m) return;
    if (o.sec) { o.m = Story[o.id](paperOf(o.sec)); if (o.id === "deal") syncSwitches(o.m); if ("light" in o.m) o.m.light = lamp; }
    else if (o.tape) o.m = Tape[o.tape]("#ff4f2e");
    else if (o.mark) { // the same thing as in the grid or in the story, or one that is only here
      const t = things.find((q) => q.id === o.mark), s = byId[o.mark]; if (t) { build(t, ahead); if (o.m) return; }
      o.m = t ? twin(t.m) : s ? Story[s.id](paperOf(s.sec), false) : makeThing(o.mark, "#f0f0ee");
    } else if (o.li) o.m = makeThing(o.id, "#f0f0ee");
    else {
      const a = new Assembly(77);
      a.at([-0.55, 0, 0.1], [0, 0.4, 0], () => comp.screw(a, 0.09)); a.at([-0.2, 0.05, -0.12], [Math.PI / 2 - 0.25, 0, 1], () => comp.screw(a, 0.09)); a.at([0.12, 0, 0.16], [0, 0, 0], () => comp.gear(a, 0.17, 13, C.sky)); a.at([0.5, 0, -0.08], [0, 0.5, 0], () => comp.resistor(a), 1.3); a.add(spring(0.05, 0.32, 7, 0.013), C.steel, { p: [0.62, 0.06, 0.2], q: [0, 0.5, Math.PI / 2], metal: 1, rough: 0.28 });
      const mesh = a.build(); o.m = { obj: mesh, u: mesh.u, w: 1.7, d: 0.7, h: 0.2 };
    }
    o.m.obj.visible = false; o.m.obj.traverse((q) => { q.frustumCulled = false; }); S.scene.add(o.m.obj);
    if (o.m.turn) o.yaw0 = o.m.turn.rotation.y;
    if (o.title) for (const q of marks) if (q.mark === o.id) build(q, ahead); // shares the shapes, so it costs next to nothing
    if (!ahead) wake();
  }
  const queue = [...story, ...things, left, ...marks, reel, hook];
  const idle = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 300 }) : (f) => setTimeout(f, 30);
  function work1(left) { // as many as fit before the browser wants its time back, but at least one
    do { const o = queue.find((q) => !q.m); if (!o) return S.warm(queue.map((q) => q.m.obj)); build(o, true); } while (left?.timeRemaining() > 12);
    idle(work1);
  }

  // ---------- layout ----------
  function resize() { if (S.W === innerWidth && S.H === $("#table").clientHeight && H === innerHeight) return; if (S.W !== innerWidth || S.H !== $("#table").clientHeight) S.resize(); W = S.W; H = innerHeight; rowsKey = ""; wake(); }
  addEventListener("resize", resize); resize();
  addEventListener("scroll", wake, { passive: true });
  const track = (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.over = e.pointerType !== "touch"; wake(); };
  addEventListener("pointermove", track, { passive: true }); addEventListener("pointerdown", track, { passive: true });
  document.addEventListener("pointerleave", () => { pointer.x = pointer.y = -1e4; wake(); });

  addEventListener("hashchange", () => { const o = things.find((q) => "#" + q.id === location.hash); if (o) show(o); else if (open && location.hash !== "#work") shut(); });

  const rowsFor = (where) => (where === "end" ? (W > H ? ["SAINAMAN", "VIG"] : ["SAINA", "MAN", "VIG"]) : W >= 896 && W > H ? ["SAINA", "MAN", "VIG"] : ["SAI", "NA", "MAN", "VIG"]);
  const inView = (r, m = 0.25) => r.bottom > -H * m && r.top < H * (1 + m) && r.width > 0;

  // ---------- the name ----------
  const inv = new T.Vector3(); let nextIdle = 1.6, idleCount = 0;
  function letterAt(x, y) {
    if (!name.group.visible) return null;
    const s = name.group.scale.x, p = S.pick(x, y, 0.38 * s); if (!p) return null;
    inv.copy(p).sub(name.group.position).divideScalar(s);
    return name.letters.find((L) => inv.x > L.x - 0.03 && inv.x < L.x + L.w && inv.z < L.z + 0.06 && inv.z > L.z - 1.06) ?? null;
  }
  function stepName(dt) {
    const rt = slots.top.getBoundingClientRect(), rp = hero.getBoundingClientRect(), re = slots.end.getBoundingClientRect(), atEnd = re.top < H * 1.2, pin = clamp(-rp.top / Math.max(1, rp.height - H));
    const on = !open && (atEnd || rp.bottom > 0) && clear < 0.98; name.group.visible = on;
    hero.style.setProperty("--gone", smooth(0.03, 0.17, pin).toFixed(3)); hero.style.setProperty("--says", (smooth(0.16, 0.42, pin)).toFixed(3));
    if (!on) return false;
    const where = atEnd ? "end" : "top", key = where + W + "x" + H;
    if (key !== rowsKey) { rowsKey = key; name.arrange(rowsFor(where)); }
    const b = name.bounds, r = atEnd ? re : rt;
    S.place(name.group, r, { w: b.w + 0.1, d: b.h, h: 0.42 }, { left: !atEnd && W >= 896 && W > H });
    let apart = smooth(0.06, 0.66, pin), scatter = smooth(0.7, 1, pin);
    if (atEnd) { apart = 1 - smooth(0.25, 1.0, clamp((H - re.top) / (re.height * 1.05))); scatter = 0; }
    if (calm) { apart = apart > 0.5 ? 1 : 0; scatter = scatter > 0.5 ? 1 : 0; }
    const hot = pointer.over && apart < 0.2 ? letterAt(pointer.x, pointer.y) : null;
    for (const L of name.letters) { L.want = L === hot || (calm && !atEnd && L.i % 4 === 1) ? 1 : 0; if (L === hot) L.until = time + 0.9; }
    if (!calm && !atEnd && time > nextIdle && apart < 0.05) { // open one now and then, so it is clear that they do
      if (idleCount++ === 0) name.letters.forEach((L) => { L.until = time + 0.09 * L.i + 0.75; L.from = time + 0.09 * L.i; });
      else { const L = name.letters[(idleCount * 4 + 3) % 11]; L.until = time + 2.4; const M = name.letters[(idleCount * 7 + 1) % 11]; M.until = time + 2.9; }
      nextIdle = time + (idleCount === 1 ? 2.6 : 2.1);
    }
    name.update(dt, time, { calm, apart, scatter: Math.max(scatter, clear) });
    return !calm;
  }
  heroPin.addEventListener("click", (e) => { const L = letterAt(e.clientX, e.clientY); if (L) { L.until = time + 3.2; L.vel += 6; wake(); } });
  hi.addEventListener("click", (e) => { const L = letterAt(e.clientX, e.clientY); if (L) { L.until = time + 3.2; wake(); } });

  // ---------- the story ----------
  const pinned = matchMedia("(min-width: 56rem) and (min-height: 36rem)");
  const box = { w: 1, d: 1, h: 1 }, rect = {};
  function stepStory(o, dt) {
    const r = o.slot.getBoundingClientRect(), vis = inView(r) && !(open && clear > 0.98);
    if (!o.m) { if (inView(r, 1)) build(o); else return false; }
    if (o.use && (!vis || Math.abs(scrollY - o.at) > H * 0.3)) inHand.release(); // scrolling on puts the phone down
    const m = o.m; m.obj.visible = vis; if (!vis) { if (m.light) m.light.intensity = 0; return false; }
    const sr = o.sec.getBoundingClientRect();
    let enter, p, leave;
    if (pinned.matches) { enter = clamp((H - sr.top) / H); p = clamp(-sr.top / Math.max(1, sr.height - H)); leave = clamp((H - sr.bottom) / H); }
    else { const cy = r.top + r.height / 2; enter = clamp((H - r.top) / (r.height * 1.15)); p = clamp((H * 0.74 - cy) / (H * 0.4)); leave = clamp((-r.top - r.height * 0.35) / (r.height * 0.6)); }
    o.p = p;
    const X = { car: smooth(0.1, 0.72, p), bin: smooth(0.42, 0.95, p), phone: smooth(0.25, 0.85, p), studio: smooth(0.42, 0.95, p), deal: 0, blackbox: 0 }[o.id];
    let x = o.use ? 0 : o.force ?? X, s = Math.max(1 - smooth(0.2, 0.96, enter), smooth(0.35, 1, leave));
    if (calm) { x = x > 0.35 ? 1 : 0; s = 0; }
    o.want = x; if (o.id === "car") label(carBtn, x > 0.3 ? "Put it back together" : "Take it apart");
    o.x = calm ? x : damp(o.x, x, o.force === undefined ? 9 : 4, dt); if (Math.abs(o.x - x) < 0.0005) o.x = x;
    m.u.uX.value = o.x; m.u.uS.value = Math.max(s, clear); m.u.uT.value = time;
    if (o.id === "studio") { m.sort = o.sort ?? (p > 0.22 ? 1 : 0); label(sortBtn, m.sort ? "Shuffle them" : "Sort by face"); }
    if (o.id === "blackbox") m.go = smooth(0.0, 0.95, p);
    if (o.id === "bin") { const d = Math.hypot(pointer.x - r.left - r.width / 2, pointer.y - r.top - r.height / 2); m.near = (pointer.over && d < Math.min(r.width, r.height) * 0.42) || (noHover.matches && p > 0.1 && p < 0.35) ? 1 : 0; }
    const B = m.big ?? m, k = m.big ? smooth(0, 0.8, o.x) : 0; box.w = mix(m.w, B.w, k); box.d = mix(m.d, B.d, k); box.h = mix(m.h, B.h, k);
    const g = pinned.matches ? 0.05 : 0.07; rect.left = r.left + r.width * g; rect.top = r.top + r.height * g; rect.width = r.width * (1 - 2 * g); rect.height = r.height * (1 - 2 * g);
    if (m.turn) { if (!o.held) { o.yaw += o.spin * dt; o.spin *= Math.exp(-3 * dt); } m.turn.rotation.y = o.yaw0 + o.yaw; }
    let busy = false, lean = 0;
    if (m.hold) { // the phone faces whoever uses it, as big as the window allows
      const to = o.use ? 1 : 0, was = o.k ?? 0; o.k = calm ? to : damp(was, to, 7, dt); if (Math.abs(o.k - to) < 0.002) o.k = to; busy = o.k !== was;
      const e = lean = smooth(0, 1, o.k), room = m.hold(e, S.el), tall = pinned.matches ? Math.min(H * 0.95, 940) : r.height * 0.98; for (const q of ["w", "d", "h"]) box[q] = mix(box[q], room[q], e);
      rect.left = mix(rect.left, r.left, e); rect.width = mix(rect.width, r.width, e); rect.top = mix(rect.top, r.top + (r.height - tall) / 2, e); rect.height = mix(rect.height, tall, e); inHand.sync();
    }
    S.place(m.obj, rect, box, { lean });
    busy = m.update(dt, time, { calm, camera: S.camera }) || busy;
    if (o.id === "blackbox" && m.turn == null) m.obj.rotation.y = -0.12;
    return busy || o.x !== x || Math.abs(o.spin) > 0.01 || (!calm && (o.x > 0.02 || s > 0));
  }
  const inHand = usePhone({ S, ph: byId.phone, wake, pinned, noHover });
  // Drag to turn things.
  function draggable(slot, get) {
    let px = 0, moved = 0, t = 0;
    slot.addEventListener("pointerdown", (e) => { const o = get(); if (!o || (e.pointerType === "mouse" && e.button)) return; o.held = true; px = e.clientX; moved = 0; t = e.timeStamp; slot.setPointerCapture(e.pointerId); });
    slot.addEventListener("pointermove", (e) => { const o = get(); if (!o?.held) return; const d = (e.clientX - px) * 0.009; px = e.clientX; moved += Math.abs(d); o.yaw += d; o.spin = clamp((d * 1000) / Math.max(8, e.timeStamp - t), -5, 5); t = e.timeStamp; wake(); });
    const end = (e) => { const o = get(); if (!o?.held) return; o.held = false; if (e.timeStamp - t > 90) o.spin = 0; if (moved < 0.04 && e.type === "pointerup") o.tap?.(e.clientX, e.clientY); wake(); };
    slot.addEventListener("pointerup", end); slot.addEventListener("pointercancel", end);
  }
  story.forEach((o) => draggable(o.slot, () => o));

  // Controls. Every one works from the page's own buttons; most also work on the object.
  const label = (b, text) => { if (b.textContent !== text) b.textContent = text; };
  const carBtn = $('[data-do="car"]'), toggleCar = () => { const o = byId.car; o.force = (o.force ?? o.want) > 0.3 ? 0 : 1; wake(); };
  carBtn.addEventListener("click", toggleCar); byId.car.tap = toggleCar;
  const sw = $$("[data-sw]"), led = $("#led");
  function syncSwitches(m = byId.deal.m) { sw.forEach((b, i) => m?.set(i, b.getAttribute("aria-checked") === "true")); const v = Math.min(255, sw.reduce((s, b) => s + (b.getAttribute("aria-checked") === "true" ? +b.textContent : 0), 0)); led.textContent = v ? `LED at ${v} of 255` : "LED off"; wake(); }
  const toggleSw = (i) => { sw[i].setAttribute("aria-checked", sw[i].getAttribute("aria-checked") !== "true"); syncSwitches(); };
  sw.forEach((b, i) => b.addEventListener("click", () => toggleSw(i)));
  const v3 = new T.Vector3();
  byId.deal.tap = (x, y) => { const m = byId.deal.m; let best = -1, bd = Math.max(46, m.obj.scale.x * S.px * 0.24); m.switches.forEach((s, i) => { v3.copy(s.at); m.obj.localToWorld(v3).project(S.camera); const d = Math.hypot(((v3.x + 1) / 2) * S.W - x, ((1 - v3.y) / 2) * S.H - y); if (d < bd) { bd = d; best = i; } }); if (best >= 0) toggleSw(best); };
  const toss = (x, y) => { const o = byId.bin; if (!o.m) return; const p = S.pick(x, y, 0.2); if (p) { o.m.toss(p); wake(); } };
  $('[data-do="bin"]').addEventListener("click", () => { const r = byId.bin.slot.getBoundingClientRect(); toss(r.right - r.width * 0.12, r.bottom - r.height * 0.15); }); byId.bin.tap = toss;
  const sortBtn = $('[data-do="sort"]'), toggleSort = () => { const o = byId.studio, now = o.m?.sort ? 0 : 1; o.sort = now; wake(); };
  sortBtn.addEventListener("click", toggleSort); byId.studio.tap = toggleSort;
  const boxOut = $("#box-out"), tries = ["It doesn’t open.", "No screws, either.", "Still no.", "You can only ask it things."]; let tried = 0;
  const knock = () => { byId.blackbox.m?.knock(); boxOut.textContent = tries[tried++ % tries.length]; wake(); };
  $('[data-do="knock"]').addEventListener("click", knock); byId.blackbox.tap = knock;

  // ---------- the work ----------
  const grid = $(".things"), picks = new Set(), chips = $$(".chips button");
  chips.forEach((b) => b.addEventListener("click", () => {
    const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); on ? picks.add(b.dataset.tag) : picks.delete(b.dataset.tag);
    grid.classList.toggle("is-filtered", picks.size > 0);
    for (const o of things) { const t = o.li.dataset.tags.split(" "); o.match = picks.size > 0 && [...picks].some((k) => t.includes(k)); o.li.classList.toggle("is-match", o.match); }
    wake();
  }));
  for (const o of things) {
    o.li.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") { o.hot = true; wake(); } }); o.li.addEventListener("pointerleave", () => { o.hot = false; wake(); });
    o.title.addEventListener("focus", () => { o.focus = o.title.matches(":focus-visible"); wake(); }); o.title.addEventListener("blur", () => { o.focus = false; wake(); });
    o.li.addEventListener("click", () => show(o)); // the button inside brings the keyboard along
  }
  const seat = (q, f) => ({ left: q.left + (q.width * (1 - f)) / 2, top: q.top + q.height * (1 - f) * 0.62, width: q.width * f, height: q.height * f });
  function stepThing(o, dt) {
    if (open !== o && o.k <= 0.001) o.from = null;
    const r = (o.from ?? o).slot.getBoundingClientRect(), big = open === o || o.k > 0.001;
    const vis = big || (inView(r, 0.1) && !(open && clear > 0.98));
    if (!o.m) { if (vis || inView(r, 0.8)) build(o); else return false; }
    const m = o.m; m.obj.visible = vis; if (!vis) { o.x = 0; return false; }
    const kt = open === o ? 1 : 0; o.k = calm ? kt : damp(o.k, kt, 7, dt); if (Math.abs(o.k - kt) < 0.001) o.k = kt;
    const mid = Math.abs(r.top + r.height * 0.6 - H * 0.5) < r.height * 0.55, want = open === o ? (o.k > 0.6 && !o.closed ? 1 : 0) : open ? 0 : o.hot || o.focus ? 0.92 : picks.size ? (o.match ? 0.8 : 0) : noHover.matches && mid ? 0.85 : 0;
    o.x = calm ? want : damp(o.x, want, open === o ? 4.5 : 7, dt); if (Math.abs(o.x - want) < 0.0005) o.x = want;
    m.u.uX.value = o.x; m.u.uT.value = time; const s = big ? 0 : clear; m.u.uS.value = s;
    let q = r, f = o.from ? SIZE : 0.74;
    if (o.k > 0) { const t = sheet.querySelector(".slot").getBoundingClientRect(); if (t.width) o.home = { left: t.left, top: t.top, width: t.width, height: t.height }; const h = o.home; rect.left = mix(r.left, h.left, o.k); rect.top = mix(r.top, h.top, o.k); rect.width = mix(r.width, h.width, o.k); rect.height = mix(r.height, h.height, o.k); q = rect; f = mix(f, W < 896 ? 0.52 : 0.5, o.k); }
    S.place(m.obj, seat(q, f), m);
    if (!o.held) { o.yaw += o.spin * dt; o.spin *= Math.exp(-2.5 * dt); if (open !== o) o.yaw = damp(o.yaw, 0, 6, dt); }
    m.obj.rotation.y = m.yaw + o.yaw + (calm ? 0 : Math.sin(time * 0.5) * 0.22 * o.k);
    return o.x !== want || o.k !== kt || (!calm && o.x > 0.02);
  }

  // One thing, opened: the table clears and the object comes forward and apart.
  const words = $(".sheet__words"), title = $("#sheet-title"), body = $(".sheet__body");
  function fill(o) { title.textContent = o.title.textContent; body.replaceChildren(...$(".thing__more", o.li).cloneNode(true).childNodes); words.scrollTop = 0; words.style.animation = "none"; void words.offsetWidth; words.style.animation = ""; }
  function show(o, from = null) { // from: the mark on the timeline it was opened at, if it was
    build(o); open = o; o.from = from; o.closed = false; o.hot = o.focus = false; o.yaw = o.spin = 0;
    const gutter = innerWidth - root.clientWidth; root.style.paddingRight = gutter ? gutter + "px" : "";
    fill(o); sheet.hidden = false; root.classList.add("is-open"); title.focus({ preventScroll: true }); history.replaceState(null, "", "#" + o.id); wake();
  }
  function shut() {
    if (!open) return; const o = open; open = null; sheet.hidden = true; root.classList.remove("is-open"); root.style.paddingRight = ""; history.replaceState(null, "", o.from ? "#timeline" : "#work");
    const at = o.from ?? o, r = at.li.getBoundingClientRect(); if (r.top < 0 || r.bottom > H) at.li.scrollIntoView({ block: "center", behavior: "instant" });
    (at.link ?? at.title).focus({ preventScroll: true }); at.focus = false; wake();
  }
  $("[data-close]").addEventListener("click", shut);
  $$("[data-go]").forEach((b) => b.addEventListener("click", () => {
    const from = open.from, list = from ? marks.filter((q) => q === from || (q.thing && q.thing !== open)) : things, o = list.at((list.indexOf(from ?? open) + +b.dataset.go) % list.length);
    from ? show(o.thing, o) : show(o);
  }));
  draggable($(".slot", sheet), () => open); things.forEach((o) => { o.tap = () => { o.closed = !o.closed; }; });
  addEventListener("keydown", (e) => {
    if (!open) return;
    if (e.key === "Escape") shut();
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") $(`[data-go="${e.key === "ArrowRight" ? 1 : -1}"]`).click();
    else if (e.key === "Tab") { const f = $$("a, button", sheet), a = document.activeElement; if (e.shiftKey ? a === f[0] || a === title : a === f.at(-1)) { e.preventDefault(); (e.shiftKey ? f.at(-1) : f[0]).focus(); } }
  });

  // ---------- the timeline ----------
  function readMark(li, i) {
    const link = $("a", li), when = $("time, .when", li), text = when.textContent, [num] = text.match(/\d+/) ?? [], dated = when.dateTime, year = li.parentElement.previousElementSibling.textContent;
    // What is printed on the tape, and what the case shows when it is this far out.
    const print = document.createElement("span"); print.className = "mark"; print.ariaHidden = "true"; li.append(print);
    print.innerHTML = `<span>${dated ? (dated.length > 4 ? `<b>${text.slice(0, 3)}</b>` : "") : num ? text.replace(num, "<b>$&</b>") : `<b>${text}</b>`}</span>`;
    const says = num && !dated ? [num, /before/i.test(text) ? "before" : "age"] : [/^\d+$/.test(year) ? year : "", dated?.length > 4 ? text.split(" ")[0] : dated ? "year" : text.toLowerCase()];
    li.classList.toggle("is-left", i % 2 === 0);
    const o = { li, link, says, mark: li.dataset.model, slot: $(".slot", li), thing: things.find((q) => link?.hash === "#" + q.id), m: null, x: 0, s: 1, on: false, past: false, hot: false, focus: false };
    li.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") { o.hot = true; wake(); } }); li.addEventListener("pointerleave", () => { o.hot = false; wake(); });
    if (link) {
      link.addEventListener("focus", () => { o.focus = link.matches(":focus-visible"); wake(); }); link.addEventListener("blur", () => { o.focus = false; wake(); });
      li.addEventListener("click", (e) => { if (!e.target.closest("a")) link.click(); });
      if (o.thing) link.addEventListener("click", (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); show(o.thing, o); });
    }
    return o;
  }
  reel.slot.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") { reel.hot = true; wake(); } }); reel.slot.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") { reel.hot = reel.flip = false; wake(); } });
  reel.slot.addEventListener("click", () => { reel.flip = !reel.flip; wake(); });
  const SIZE = 0.84; // how much of its slot an object on the timeline takes up
  function stepMark(o, dt, edge) {
    const r = o.slot.getBoundingClientRect(), near = inView(r, 0.1); o.past = calm || r.top + r.height / 2 < edge;
    const on = o.past || o.focus; if (on !== o.on) { o.on = on; o.li.classList.toggle("is-out", on); }
    if (!o.m) { if (inView(r, 0.8)) build(o); else return false; }
    // Everything arrives in parts, and is put together when its date comes out of the case.
    const m = o.m, to = on ? 0 : 1; o.s = calm || !near ? to : damp(o.s, to, on ? 4 : 8, dt); if (Math.abs(o.s - to) < 0.002) o.s = to;
    m.obj.visible = near && o.s < 1 && clear < 0.98 && !(o.thing?.from === o && o.thing.id === o.mark); if (!m.obj.visible) { o.x = 0; return false; }
    const hot = !open && (o.hot || o.focus), want = hot && !("near" in m) ? 0.92 : 0; o.x = calm ? want : damp(o.x, want, 7, dt); if (Math.abs(o.x - want) < 0.0005) o.x = want;
    m.u.uX.value = o.x; m.u.uS.value = Math.max(o.s, clear); m.u.uT.value = time;
    if ("near" in m) m.near = hot ? 1 : 0; // the dustbin only opens its lid
    if (m.set) for (let i = 0; i < 3; i++) m.set(i, hot || i < 2);
    const B = m.big ?? m, k = m.big ? smooth(0, 0.8, o.x) : 0; box.w = mix(m.w, B.w, k); box.d = mix(m.d, B.d, k); box.h = mix(m.h, B.h, k);
    S.place(m.obj, seat(r, SIZE), box);
    const busy = m.update?.(dt, time, { calm, camera: S.camera });
    return busy || o.x !== want || o.s !== to || (!calm && o.x > 0.02);
  }
  let tapeOn = false;
  function stepTape(dt) {
    const all = years.getBoundingClientRect(), near = inView(all, 0.8);
    if (!near) { if (tapeOn) for (const o of [...marks, reel, hook]) if (o.m) o.m.obj.visible = false; tapeOn = false; return false; }
    tapeOn = true; build(reel); build(hook);
    const q = reel.slot.getBoundingClientRect(), m = reel.m, h = hook.slot.getBoundingClientRect(); let alive = false, at = marks[0];
    for (const o of marks) { alive = stepMark(o, dt, q.top + q.height * 0.12) || alive; if (o.past) at = o; }
    m.say(...at.says);
    // At the end of the tape, the case opens and shows what is left on the roll.
    const end = q.bottom > all.bottom - 2 && q.bottom < H * 0.94, want = !open && (reel.hot || end) !== reel.flip ? 1 : 0;
    reel.x = calm ? want : damp(reel.x, want, 5, dt); if (Math.abs(reel.x - want) < 0.0005) reel.x = want;
    m.obj.visible = inView(q, 0.2) && clear < 0.98; m.u.uX.value = reel.x; m.u.uS.value = clear; m.u.uT.value = time;
    if (m.obj.visible) { S.place(m.obj, q, m); m.update(time); }
    hook.m.obj.visible = inView(h, 0.1) && clear < 0.98; hook.m.u.uS.value = clear; if (hook.m.obj.visible) S.place(hook.m.obj, h, hook.m);
    return alive || reel.x !== want || (!calm && reel.x > 0.02);
  }
  const live = () => years.classList.toggle("is-live", !calm); live(); calmQ.addEventListener("change", live);

  function stepLeft() {
    const r = left.slot.getBoundingClientRect(), vis = inView(r, 0.1) && !open; if (!left.m) return false; left.m.obj.visible = vis; if (!vis) return false;
    S.place(left.m.obj, r, left.m, { zoom: 0.92 }); return true;
  }

  // ---------- frame ----------
  function frame(now) {
    requestAnimationFrame(frame);
    const before = last, dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (document.hidden || inHand.frame(dt, calm)) return;
    if (!calm) time += dt;
    const ct = open ? 1 : 0, was = clear; clear = calm ? ct : clamp(clear + Math.sign(ct - clear) * dt * 2.3); if (Math.abs(clear - ct) < 0.01) clear = ct;
    // Look down on the name, and across at everything else.
    const y = scrollY + H / 2, heroEnd = hero.offsetTop + hero.offsetHeight, hiTop = hi.offsetTop, et = open ? 0.72 : y < heroEnd - H * 0.4 || y > hiTop + H * 0.1 ? 1.05 : y > work.offsetTop ? 0.86 : 0.78, elWas = el;
    el = calm ? et : damp(el, et, 4, dt); if (Math.abs(el - et) < 0.0004) el = et;
    S.aim(el);
    let alive = clear !== was || el !== elWas || now < stir;
    alive = stepName(dt) || alive;
    for (const o of story) alive = stepStory(o, dt) || alive;
    for (const o of things) alive = stepThing(o, dt) || alive;
    alive = stepTape(dt) || alive;
    const extra = stepLeft();
    // With nothing on the table, clear it once and leave it alone.
    const any = name.group.visible || extra || story.some((o) => o.m?.obj.visible) || things.some((o) => o.m?.obj.visible) || (tapeOn && [reel, hook, ...marks].some((o) => o.m?.obj.visible));
    if (any ? alive : !blank) { S.render(); if (any && wasDrawn) S.pace(now - before); wasDrawn = true; } else wasDrawn = false;
    blank = !any;
  }
  let blank = false, wasDrawn = false;
  requestAnimationFrame((t) => { last = t; frame(t); idle(work1); });

  // Links straight to one thing, like #crisp.
  const wanted = things.find((o) => "#" + o.id === location.hash); if (wanted) { wanted.li.scrollIntoView({ block: "center", behavior: "instant" }); show(wanted); }
  root.classList.add("is-ready");
}
