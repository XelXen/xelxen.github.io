// Using the phone in the story. On a wide window it turns to face you, and you use it where it is.
// On a small one its screen takes the whole window, as if yours were running the recovery.
import * as T from "./three.js?v=2";
import { TALL, W } from "./recovery.js?v=2";
import { os } from "./story.js?v=2";

/** ph is the phone's chapter in main.js. Sets ph.use while somebody has the phone in their hands. */
export function usePhone({ S, ph, wake, pinned, noHover }) {
  const $ = (s) => document.querySelector(s), all = (s) => document.querySelectorAll(s), root = document.documentElement, { slot } = ph, held = $(".held"), glass = $(".held canvas"), ink = glass.getContext("2d"), picker = $("#zip"), again = all('[data-do="fresh"]');
  const a = new T.Vector3(), b = new T.Vector3(), calmly = { preventScroll: true }; let flat = false, tall = TALL, mine = null, knob = "", until = 0, since = -999, still = false;
  const hold = () => { ph.use = true; ph.at = scrollY; os.load(); wake(); }, release = () => { ph.use = false; if (document.activeElement === slot) slot.blur(); wake(); }; // the arrow keys scroll the page again
  const face = () => (flat ? glass : slot).focus(calmly);

  os.tell = (s) => { $("#phone-out").textContent = $(".held output").textContent = s; wake(); };
  os.hear = (s) => { $("#phone-said").textContent = s; }; // what the terminal prints, for whoever can't see a canvas
  os.pick = () => picker.click();
  os.buzz = (ms) => { navigator.vibrate?.(ms); if (still) return; if (flat) glass.animate({ transform: ["none", "translateX(-2px)", "translateX(2px)", "none"] }, { duration: 50, iterations: Math.ceil(ms / 50) }); else ph.m?.shake(ms); };
  picker.addEventListener("change", () => { const [f] = picker.files; picker.value = ""; if (f) os.add(f).then(wake); });

  // ---------- its buttons, on the page and next to the screen ----------
  // They go down and come up like real ones, because it matters how long they are held, and which ones together.
  function button(el, k) {
    let by = null, timer = 0, last = -999; // by: what holds it down
    const press = (id) => { by = id; if (!flat) hold(); el.classList.add("is-down"); os.press(k); wake(); };
    const letGo = () => { if (by === null) return; by = null; last = performance.now(); el.classList.remove("is-down"); os.release(k); if (os.is().typing && !noHover.matches) face(); wake(); };
    const tap = () => { press("tap"); setTimeout(letGo, 90); };
    el.addEventListener("pointerdown", (e) => {
      if (by !== null || timer || e.button) return; el.setPointerCapture(e.pointerId);
      if (e.pointerType === "touch" && !flat) timer = setTimeout(() => { timer = 0; press(e.pointerId); }, 110); else press(e.pointerId); // a finger may only want to scroll the page
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(type, (e) => { if (timer) { clearTimeout(timer); timer = 0; if (type === "pointerup") tap(); } if (by === e.pointerId) letGo(); });
    el.addEventListener("keydown", (e) => { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); if (!e.repeat && by === null) press("key"); });
    el.addEventListener("keyup", (e) => { if (by === "key" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); letGo(); } });
    el.addEventListener("blur", () => { if (by === "key") letGo(); });
    el.addEventListener("click", () => { if (by === null && performance.now() - last > 500) tap(); }); // from a screen reader, which has no finger to hold it with
    el.addEventListener("contextmenu", (e) => { if (by !== null || timer) e.preventDefault(); });
  }
  for (const k of ["up", "down", "power"]) for (const el of all(`[data-do="${k}"]`)) button(el, k);
  for (const el of again) el.addEventListener("click", () => { os.fresh(); os.tell("A new phone. Nobody needs to know."); if (!flat) hold(); face(); });

  // ---------- its screen ----------
  /** Where that is on the 3D phone's screen, in the screen's own units, and whether it is on it at all. */
  function spot(e) {
    const m = ph.m, { origin, direction } = S.ray(e.clientX, e.clientY).ray; m.screen.worldToLocal(a.copy(origin)); m.screen.worldToLocal(b.copy(origin).add(direction)).sub(a);
    const k = -a.z / b.z, x = ((a.x + b.x * k) / m.across + 0.5) * W, y = (0.5 - (a.y + b.y * k) / m.up) * TALL; return [x, y, k > 0 && x >= 0 && x <= W && y >= 0 && y <= TALL];
  }
  /** Which of the buttons on its side that is. */
  const side = (x, y) => (x <= W || x > W + 44 ? "" : y > 168 && y < 230 ? "up" : y >= 230 && y < 290 ? "down" : y > 314 && y < 386 ? "power" : "");
  const flatSpot = (e) => { const r = glass.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * tall, true]; };
  const near = (k) => { if (ph.m && ph.m.hot !== k) { ph.m.hot = k; wake(); } };
  function screen(el, at, ready) {
    const on = (type, f, o = true) => el.addEventListener(type, f, o); // first in line, before the listeners that turn things
    on("pointerdown", (e) => {
      if (!ready() || mine !== null || (e.pointerType === "mouse" && e.button)) return; if (e.timeStamp - since < 400) return e.stopImmediatePropagation(); // the second half of a double click
      const [x, y, hit] = at(e), key = side(x, y); if (!hit && !key) return; e.stopImmediatePropagation(); mine = e.pointerId; el.setPointerCapture(mine); ph.at = scrollY; knob = key; if (key) os.press(key); else os.down(x, y); wake();
    });
    on("pointermove", (e) => {
      if (!ready()) return; const [x, y, hit] = at(e);
      if (mine === e.pointerId) { e.stopImmediatePropagation(); if (!knob) os.move(x, y); } else if (e.pointerType !== "touch" && !ph.held) { const link = os.hover(hit ? x : -1, hit ? y : -1), key = side(x, y); near(key); el.style.cursor = key || (hit && link) ? "pointer" : hit ? "default" : ""; } wake();
    });
    const end = (e) => { if (mine !== e.pointerId) return; e.stopImmediatePropagation(); mine = null; const [x, y] = at(e); if (knob) os.release(knob); else if (e.type === "pointerup") os.up(x, y, e.pointerType === "touch"); else os.drop(); knob = ""; wake(); };
    on("pointerup", end); on("pointercancel", end); on("pointerleave", () => near("")); on("keydown", keys);
    // A list takes the wheel until it ends. What is left of that turn of the wheel is not for the page either.
    on("wheel", (e) => { if (!ready() || !at(e)[2]) return; if (os.wheel(e.deltaY * (e.deltaMode ? 16 : 1)) || e.timeStamp < until) { e.preventDefault(); until = e.timeStamp + 180; wake(); } }, { passive: false });
  }
  function keys(e) {
    const { key: k } = e, gr = e.getModifierState("AltGraph"), typing = os.is().typing; if (e.isComposing || e.metaKey) return; let did = true;
    if (e.ctrlKey && !gr) { if (!typing || e.altKey || !/^[a-z]$/i.test(k) || /v/i.test(k)) return; did = os.type(k.toLowerCase(), true); } // pasting comes as an event of its own
    else if (e.altKey && !gr && !/^[^a-z\d]$/i.test(k)) return; // on some keyboards, signs like | need Alt
    else if (k === "Escape") { if (os.back()) { /* one screen */ } else if (flat) leave(); else release(); }
    else if (os.type(k)) { /* went into the terminal */ } else if (k === "ArrowUp" || k === "ArrowDown") os.key(k.slice(5).toLowerCase());
    else if (k === "Enter" || k === " ") { if (!e.repeat) os.key("enter"); } else if (k === "PageUp" || k === "PageDown") did = os.wheel(k === "PageUp" ? -400 : 400); else if (k === "Backspace") os.back(); else did = false;
    if (did) { e.preventDefault(); if (!flat && k !== "Escape") hold(); wake(); }
  }
  document.addEventListener("paste", (e) => { const s = e.clipboardData?.getData("text"); if (s && (flat || document.activeElement === slot) && os.paste(s)) { e.preventDefault(); wake(); } });
  slot.tabIndex = 0; slot.setAttribute("role", "application"); slot.setAttribute("aria-label", "The phone’s screen"); slot.setAttribute("aria-describedby", "phone-out");
  slot.addEventListener("focus", () => { if (slot.matches(":focus-visible")) hold(); });
  screen(slot, spot, () => ph.use && pinned.matches && ph.m); screen(glass, flatSpot, () => flat);
  // Somebody's own zip can also be dropped on it.
  slot.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }); slot.addEventListener("drop", (e) => { const [f] = e.dataTransfer.files; if (f) { e.preventDefault(); hold(); os.add(f).then(wake); } });
  // A tap picks it up, with what was under the finger selected. A tap next to it puts it down again.
  ph.tap = (x, y) => { if (!pinned.matches) return flatten(); if (ph.use) return release(); hold(); since = performance.now(); slot.focus(calmly); const q = spot({ clientX: x, clientY: y }); if (q[2]) os.hover(q[0], q[1]); };

  // ---------- its screen on yours ----------
  const fit = () => { // as wide as the window, and as tall as there is room for
    if (!flat) return; const { clientWidth: w, clientHeight: h } = glass.parentElement, dpr = Math.min(devicePixelRatio, 3); if (!w || !h) return;
    tall = Math.min(860, Math.max(600, (h / w) * W)); const k = Math.min(w / W, h / tall); glass.style.width = W * k + "px"; glass.style.height = tall * k + "px"; glass.width = Math.round(W * k * dpr); glass.height = Math.round(tall * k * dpr); os.size(tall);
  };
  new ResizeObserver(fit).observe(glass.parentElement);
  function freeze(on) { for (const q of ["main", ".top", ".skip"]) $(q).inert = on; const gutter = innerWidth - root.clientWidth; root.style.paddingRight = on && gutter ? gutter + "px" : ""; root.classList.toggle("is-held", on); held.hidden = !on; }
  function flatten() {
    if (flat) return; flat = true; since = performance.now(); os.load(); freeze(true); fit(); glass.focus(calmly); history.pushState({ held: true }, ""); // so that Back puts it down
    if (noHover.matches) held.requestFullscreen?.({ navigationUI: "hide" })?.catch(() => {});
  }
  function putDown() { if (!flat) return; flat = false; mine = null; knob = ""; freeze(false); if (document.fullscreenElement) document.exitFullscreen(); os.drop(); os.size(TALL); slot.focus(calmly); wake(); }
  const leave = () => (history.state?.held ? history.back() : putDown());
  addEventListener("popstate", putDown); document.addEventListener("fullscreenchange", () => { if (flat && !document.fullscreenElement) leave(); });
  $(".held__bar button").addEventListener("click", leave);

  const sync = () => { const { changed, scrolls } = os.is(), t = ph.use && scrolls ? "none" : ""; for (const el of again) if (el.hidden === changed) el.hidden = !changed; if (slot.style.touchAction !== t) slot.style.touchAction = t; if (!ph.use) { near(""); if (slot.style.cursor) slot.style.cursor = ""; } };
  return {
    release,
    /** Once per frame, while the chapter is on screen. */
    sync,
    /** Full screen, this is all there is to draw. Returns whether it is. */
    frame(dt, calm) { still = calm; if (!flat) return false; sync(); if (os.tick(dt, calm)) os.draw(ink, glass.width, glass.height); return true; },
  };
}
