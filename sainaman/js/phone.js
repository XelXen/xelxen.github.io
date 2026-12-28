// Using the phone in the story. On a wide window it turns to face you, and you use it where it is.
// On a small one its screen takes the whole window, as if yours were running the recovery.
import * as T from "./three.js?v=1";
import { TALL, W } from "./recovery.js?v=1";
import { os } from "./story.js?v=1";

/** ph is the phone's chapter in main.js. Sets ph.use while somebody has the phone in their hands. */
export function usePhone({ S, ph, wake, pinned, noHover }) {
  const $ = (s) => document.querySelector(s), root = document.documentElement, { slot } = ph, held = $(".held"), glass = $(".held canvas"), ink = glass.getContext("2d"), picker = $("#zip"), again = $('[data-do="fresh"]');
  const a = new T.Vector3(), b = new T.Vector3(), calmly = { preventScroll: true }; let flat = false, tall = TALL, mine = null, until = 0, since = -999;
  const hold = () => { ph.use = true; ph.at = scrollY; wake(); }, release = () => { ph.use = false; if (document.activeElement === slot) slot.blur(); wake(); }; // the arrow keys scroll the page again

  os.tell = (s) => { $("#phone-out").textContent = $(".held output").textContent = s; wake(); };
  os.pick = () => picker.click();
  picker.addEventListener("change", () => { const [f] = picker.files; picker.value = ""; if (f) os.add(f).then(wake); });

  // ---------- the page's own buttons ----------
  for (const k of ["up", "down", "power"]) $(`[data-do="${k}"]`).addEventListener("click", () => { hold(); os.key(k); if (os.is().typing && !noHover.matches) slot.focus(calmly); });
  again.addEventListener("click", () => { os.fresh(); os.tell("A new phone. Nobody needs to know."); hold(); slot.focus(calmly); });

  // ---------- its screen ----------
  /** Where that is on the 3D phone's screen, in the screen's own units, and whether it is on it at all. */
  function spot(e) {
    const m = ph.m, { origin, direction } = S.ray(e.clientX, e.clientY).ray; m.screen.worldToLocal(a.copy(origin)); m.screen.worldToLocal(b.copy(origin).add(direction)).sub(a);
    const k = -a.z / b.z, x = ((a.x + b.x * k) / m.across + 0.5) * W, y = (0.5 - (a.y + b.y * k) / m.up) * TALL; return [x, y, k > 0 && x >= 0 && x <= W && y >= 0 && y <= TALL];
  }
  /** Which of the buttons on its side that is. */
  const side = (x, y) => (x <= W || x > W + 44 ? "" : y > 168 && y < 230 ? "up" : y >= 230 && y < 290 ? "down" : y > 314 && y < 386 ? "power" : "");
  const flatSpot = (e) => { const r = glass.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * tall, true]; };
  function screen(el, at, ready) {
    const on = (type, f, o = true) => el.addEventListener(type, f, o); // first in line, before the listeners that turn things
    on("pointerdown", (e) => {
      if (!ready() || mine !== null || (e.pointerType === "mouse" && e.button)) return; if (e.timeStamp - since < 400) return e.stopImmediatePropagation(); // the second half of a double click
      const [x, y, hit] = at(e), key = side(x, y); if (!hit && !key) return; e.stopImmediatePropagation(); if (key) { hold(); return os.key(key); } mine = e.pointerId; el.setPointerCapture(mine); ph.at = scrollY; os.down(x, y); wake();
    });
    on("pointermove", (e) => {
      if (!ready()) return; const [x, y, hit] = at(e);
      if (mine === e.pointerId) { e.stopImmediatePropagation(); os.move(x, y); } else if (e.pointerType !== "touch" && !ph.held) { const link = os.hover(hit ? x : -1, hit ? y : -1); el.style.cursor = side(x, y) || (hit && link) ? "pointer" : hit ? "default" : ""; } wake();
    });
    const end = (e) => { if (mine !== e.pointerId) return; e.stopImmediatePropagation(); mine = null; const [x, y] = at(e); if (e.type === "pointerup") os.up(x, y, e.pointerType === "touch"); else os.drop(); wake(); };
    on("pointerup", end); on("pointercancel", end); on("keydown", keys);
    // A list takes the wheel until it ends. What is left of that turn of the wheel is not for the page either.
    on("wheel", (e) => { if (!ready() || !at(e)[2]) return; if (os.wheel(e.deltaY * (e.deltaMode ? 16 : 1)) || e.timeStamp < until) { e.preventDefault(); until = e.timeStamp + 180; wake(); } }, { passive: false });
  }
  function keys(e) {
    const k = e.key; if (e.ctrlKey || e.metaKey || e.altKey) return; let did = true;
    if (k === "Escape") { if (os.back()) { /* one screen */ } else if (flat) leave(); else release(); }
    else if (os.type(k)) { /* went into the terminal */ } else if (k === "ArrowUp" || k === "ArrowDown") os.key(k.slice(5).toLowerCase());
    else if (k === "Enter" || k === " ") { if (!e.repeat) os.key("power"); } else if (k === "Backspace") os.back(); else did = false;
    if (did) { e.preventDefault(); if (!flat && k !== "Escape") hold(); wake(); }
  }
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
  function still(on) { for (const q of ["main", ".top", ".skip"]) $(q).inert = on; const gutter = innerWidth - root.clientWidth; root.style.paddingRight = on && gutter ? gutter + "px" : ""; root.classList.toggle("is-held", on); held.hidden = !on; }
  function flatten() {
    if (flat) return; flat = true; since = performance.now(); still(true); fit(); glass.focus(calmly); history.pushState({ held: true }, ""); // so that Back puts it down
    if (noHover.matches) held.requestFullscreen?.({ navigationUI: "hide" })?.catch(() => {});
  }
  function putDown() { if (!flat) return; flat = false; mine = null; still(false); if (document.fullscreenElement) document.exitFullscreen(); os.drop(); os.size(TALL); slot.focus(calmly); wake(); }
  const leave = () => (history.state?.held ? history.back() : putDown());
  addEventListener("popstate", putDown); document.addEventListener("fullscreenchange", () => { if (flat && !document.fullscreenElement) leave(); });
  $(".held button").addEventListener("click", leave);

  return {
    release,
    /** Once per frame, while the chapter is on screen. */
    sync() { const q = os.is(); if (again.hidden === q.changed) again.hidden = !q.changed; const t = ph.use && q.scrolls ? "none" : ""; if (slot.style.touchAction !== t) slot.style.touchAction = t; if (!ph.use && slot.style.cursor) slot.style.cursor = ""; },
    /** Full screen, this is all there is to draw. Returns whether it is. */
    frame(dt, calm) { if (flat && os.tick(dt, calm)) os.draw(ink, glass.width, glass.height); return flat; },
  };
}
