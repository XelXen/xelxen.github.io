// The page's end of BlackBoldOS: its screen on a canvas, your keys on the way to it, and what a wheel and a finger do there.

// what a terminal sends for the keys that aren't letters
const LETTERED = { ArrowUp: "A", ArrowDown: "B", ArrowRight: "C", ArrowLeft: "D", End: "F", Home: "H", F1: "P", F2: "Q", F3: "R", F4: "S" };
const NUMBERED = { Insert: 2, Delete: 3, PageUp: 5, PageDown: 6, F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21 };
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

/** null: it's text and arrives as such, or it belongs to the browser */
function sequence(e) {
  const { key, shiftKey, altKey, ctrlKey } = e, held = 1 + shiftKey + 2 * altKey + 4 * ctrlKey;
  if (e.metaKey || e.isComposing) return null;
  if (LETTERED[key]) return held > 1 ? `\x1b[1;${held}${LETTERED[key]}` : (key[0] === "F" ? "\x1bO" : "\x1b[") + LETTERED[key];
  if (NUMBERED[key]) return `\x1b[${NUMBERED[key]}${held > 1 ? ";" + held : ""}~`;
  if (key === "Enter") return altKey ? "\x1b\r" : "\r";
  if (key === "Tab") return shiftKey ? "\x1b[Z" : "\t";
  if (key === "Escape") return "\x1b";
  if (key === "Backspace") return ctrlKey ? "\b" : altKey ? "\x1b\x7f" : "\x7f";
  if (key.length !== 1 || e.getModifierState("AltGraph")) return null;
  // ctrl-shift-v pastes, ctrl-shift-i opens the developer tools
  if (ctrlKey && !altKey && !shiftKey) return key === " " ? "\0" : key === "/" ? "\x1f" : /[a-z\[\\\]]/i.test(key) ? String.fromCharCode(key.charCodeAt(0) & 31) : null;
  return altKey && !ctrlKey && !MAC ? "\x1b" + key : null; // on a mac that makes other letters
}

const EMPTY = "  "; // phones only say how the text changed, so there has to be some that can be deleted
const LETTER = [10, 20], EDGE = 5;

const still = matchMedia("(prefers-reduced-motion: reduce)"), coarse = matchMedia("(pointer: coarse)");

export class Console {
  /**
   * box: what fills the display in full screen. room: the part of it that the screen has to fit into. canvas and input are in there.
   * log: what screen readers read. inside(state): how it goes in the machine, failed(why): not at all. grown(large): full screen, or back.
   * clicks(on): a program wants them, or not any more
   */
  constructor({ box, room, canvas, input, log, inside, failed, grown, clicks }) {
    Object.assign(this, { box, room, canvas, input, log, inside, failed, grown, clicks });
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.width = this.height = this.columns = this.rows = 0; this.text = this.said = ""; this.brackets = false;
    this.at = { x: 0, y: 0 }; this.left = 0;
    this.used = this.large = false; // did somebody click it, or a button for it? does it fill the display?
    this.listen(); this.turn(); this.spread();
  }

  // ---------- the machine ----------

  /**
   * switches it on, or off and on again. then the shell gets this command, if there is one.
   * fills: that draws something as large as the screen. when the size changes it runs again, unless somebody did something since
   */
  start(run, fills) {
    if (!this.worker) {
      try { this.worker = new Worker(new URL("pc-worker.js?v=5", import.meta.url), { type: "module" }); } catch (e) { this.failed(e.message); return; }
      this.worker.onerror = (e) => this.failed(e.message ?? "");
      this.worker.onmessage = ({ data }) => this.answer(data);
    }
    this.text = this.rest = ""; this.brackets = this.program = this.mouse = false; this.above = true; this.below = false;
    this.again = null; this.resize(); this.again = fills ? run : null;
    this.send({ start: true, run });
  }
  run(command) { if (this.isOff()) this.start(command); else { this.again = null; this.left = 0; this.send({ run: command }); } }
  isOff() { return this.state === "off" || this.state === "stopped"; }
  send(what) { this.worker?.postMessage(what); }
  type(text) { if (text) { this.again = null; this.left = 0; this.send({ text }); } }
  /** keys by their names, like F5 or ctrl-c, with spaces between them */
  press(names) {
    const keys = names.split(" ").map((name) => {
      const ctrlKey = name.startsWith("ctrl-"), key = ctrlKey ? name.slice(5) : name;
      return sequence({ key, ctrlKey, shiftKey: false, altKey: false, getModifierState: () => false }) ?? key;
    });
    // escape with a letter right behind it would be alt and that letter. a button of the mouse that goes up changes nothing
    this.type(keys.map((key, i) => (key === "\x1b" && i < keys.length - 1 ? key + "\x1b[<0;1;1m" : key)).join(""));
  }

  answer(data) {
    if (data.pixels) {
      const { width, height, from, rows, pixels } = data;
      if (width !== this.width || height !== this.height) { this.canvas.width = this.width = width; this.canvas.height = this.height = height; this.place(); }
      this.ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels, 0, rows * width * 4), width, rows), 0, from);
      this.send({ back: pixels }); // more comes when it has this again
      // where somebody types, few lines change. phones move the page so that this one can be seen
      if (rows <= 4 * LETTER[1]) this.input.style.top = `${((from + rows / 2) / height) * 100}%`;
    } else if (data.text) this.read(data.text);
    else if ("program" in data) { Object.assign(this, data); this.room.classList.toggle("takes-clicks", this.mouse); this.clicks(this.mouse); }
    else if (data.rest) { if (!this.left && !this.held) this.glide(data.rest * this.canvas.clientHeight / this.height, 30); }
    else if (data.state) { this.state = data.state; this.inside(data); }
    else if ("fail" in data) this.failed(data.fail);
  }

  // ---------- its size ----------

  /** the terminal gets as many letters as there is room for */
  resize() {
    // letters are 10 by 20 pixels, and that many pixels of the display are one of these. not too small to read
    // with a whole display there's room for larger ones
    const { room } = this, dpr = devicePixelRatio || 1;
    let scale = Math.max(1, Math.ceil((this.large && room.clientWidth > 900 ? 1.5 : 1.28) * dpr) / 2);
    while ((room.clientHeight * dpr) / scale > 1610 || (room.clientWidth * dpr) / scale > 3400) scale += dpr < 1.5 ? 1 : 0.5; // it can't have more pixels than that
    const [columns, rows] = [room.clientWidth, room.clientHeight].map((space, i) => {
      const most = [2390, 1600][i], least = [30, 9][i], size = (LETTER[i] * scale) / dpr; // of a letter on the page
      const step = [1, 2, 3].find((n) => Math.abs(n * size - Math.round(n * size)) < 1e-6) ?? 1; // whole numbers are sharp everywhere
      const n = Math.floor(Math.min((space - 2 * EDGE) / size, most / LETTER[i]) + 1e-6);
      return Math.max(least, n - (n % step));
    });
    const wider = columns !== this.columns;
    this.scale = scale;
    if (!wider && rows === this.rows) return;
    this.columns = columns; this.rows = rows;
    this.send({ size: [columns, rows] });
    if (wider && this.again && !this.isOff()) this.send({ run: this.again, clean: true });
  }

  /** puts the screen into its room, on whole pixels of the display so that letters are sharp. at: where the box is on the page */
  place(at = this.at) {
    this.at = at;
    const { box, room, canvas, width, height, large } = this;
    if (!width) return;
    const dpr = devicePixelRatio || 1, line = parseFloat(getComputedStyle(box).borderLeftWidth), [x, y] = large ? [0, 0] : [at.x + line, at.y + line];
    // while the size changes, there can be a picture that's still too large
    const scale = Math.min(this.scale, Math.min(room.clientWidth / width, room.clientHeight / height) * dpr) / dpr;
    // browsers cut positions and sizes off after a 64th of a pixel. a little more, and what was meant to be whole stays it
    const exactly = (v) => `${(v * dpr + 0.004) / dpr}px`;
    const grid = Number.isInteger(dpr) ? 1 : dpr, middle = (from, space, size) => exactly(Math.round((from + (space - size * scale) / 2) * grid) / grid - from);
    Object.assign(canvas.style, {
      width: exactly(width * scale), height: exactly(height * scale), left: middle(x, room.clientWidth, width), top: middle(y, room.clientHeight, height),
      imageRendering: Math.abs(scale * dpr - Math.round(scale * dpr)) < 1e-6 ? "pixelated" : "auto",
    });
  }

  /** follows its room, and what else changes the size of that */
  spread() {
    const { box, room } = this, view = visualViewport;
    let later = 0, sleepy = 0;
    new ResizeObserver(() => {
      if (!this.worker) return;
      this.place(); clearTimeout(later);
      later = setTimeout(() => { this.resize(); this.place(); }, 120); // somebody who pulls at a window isn't done yet
    }).observe(room);
    // a keyboard on the screen covers a part of it
    this.fit = () => {
      if (!this.large) box.style.padding = "";
      else if (view.scale < 1.05) box.style.padding = `${view.offsetTop}px 0 ${Math.max(0, box.offsetHeight - view.offsetTop - view.height)}px`;
    };
    view.addEventListener("resize", this.fit); view.addEventListener("scroll", this.fit);
    let moving = false;
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement) this.shrink();
      else if (!this.large) document.exitFullscreen(); // somebody left before the browser was there
      else {
        // the page itself is what came last now, and that belongs below this
        const typing = document.activeElement === this.input;
        moving = true; box.hidePopover(); box.showPopover(); moving = false;
        if (typing) this.focus();
      }
    });
    box.addEventListener("beforetoggle", (e) => { if (e.newState === "closed" && !moving) this.fill(false); });
    box.addEventListener("toggle", (e) => { if (e.newState === "closed") box.removeAttribute("popover"); });
    // the button to leave is only there while the mouse moves
    box.addEventListener("pointermove", (e) => {
      if (!e.movementX && !e.movementY) return;
      box.classList.add("is-awake"); clearTimeout(sleepy); sleepy = setTimeout(() => box.classList.remove("is-awake"), 2000);
    });
  }
  fill(large) {
    if (large === this.large) return;
    this.large = large; this.box.classList.toggle("is-large", large);
    this.grown(large); this.fit();
    if (!large && document.fullscreenElement) document.exitFullscreen();
  }

  /** it fills the window, and the window fills the display. some browsers never answer to the second, then the first has to do */
  grow() {
    const { box } = this, mouse = matchMedia("(any-pointer: fine)").matches;
    if (this.large) return;
    // auto means that the back button of a phone closes it, but also that full screen does
    box.popover = mouse ? "manual" : "auto"; box.showPopover(); this.fill(true);
    // with a finger, one has to see what a keyboard on the screen leaves, and only the window knows that. escape is for the
    // system where that's possible, and twice still leaves
    if (mouse) document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).then(() => navigator.keyboard?.lock?.(["Escape"])).catch(() => {});
  }
  shrink() { if (this.large) this.box.hidePopover(); }

  // ---------- what it says, for those who can't see the screen ----------

  read(more) {
    let text = (this.rest ?? "") + more;
    const open = /\x1b(\[[0-?]*[ -/]*)?$/.exec(text)?.index ?? text.length; // the rest of it comes later
    this.rest = text.slice(open); text = text.slice(0, open);
    if (/\x1b\[\?2004[hl]/.test(text)) this.brackets = text.lastIndexOf("\x1b[?2004h") > text.lastIndexOf("\x1b[?2004l");
    const clear = Math.max(text.lastIndexOf("\x1b[2J"), text.lastIndexOf("\x1b[?1049h"));
    if (clear >= 0) { this.text = ""; text = text.slice(clear); }
    text = text.replace(/\x1b(\[[0-?]*[ -/]*[@-~]|[ -Z\\^-~])/g, "").replace(/[\r\x07]|[\u2500-\u25ff]+/g, "");
    for (const part of text.split(/(\x08)/)) this.text = part === "\b" ? this.text.slice(0, -1) : this.text + part;
    if (this.text.length - this.said.length > 4000) this.text = this.text.slice(-4000);
    this.later ??= setTimeout(() => {
      this.later = undefined;
      const { log, said } = this;
      // a screen reader reads what is added. so nothing goes in twice, and the oldest leaves at the other end
      if (this.text.startsWith(said)) log.append(this.text.slice(said.length)); else log.textContent = this.text;
      while (this.text.length > 4000 && log.childNodes.length > 1) { this.text = this.text.slice(log.firstChild.length); log.firstChild.remove(); }
      this.said = this.text;
    }, 250);
  }

  // ---------- looking back ----------

  // The system has no mouse. But it can go back to what has left the screen, and the editor can scroll, and both have keys for it.
  // The thread of the machine knows them. Where that ends the page goes on, though never in the middle of a movement: every box
  // that scrolls in a page works like this. And only for somebody who uses the terminal, or one would get stuck on the way through.

  turn() {
    const { box } = this;
    let taken = -1e4, passed = -1e4, finger = null;
    /** is this movement for the terminal? */
    const takes = (down, now) => {
      if (this.large) return true; // there's nothing else
      if (this.mouse || !(this.used || document.activeElement === this.input) || this.isOff() || now - passed < 450) return false;
      if (!(down > 0 ? this.below : this.above) && now - taken > 600) return false;
      taken = now; return true;
    };
    box.addEventListener("wheel", (e) => {
      if (e.ctrlKey || !e.cancelable) return; // that's for a larger page, or in the middle of a movement
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { if (this.large) e.preventDefault(); return; }
      if (!takes(e.deltaY, e.timeStamp)) return;
      e.preventDefault();
      const { line } = this;
      this.glide(Math.abs(e.deltaY) < 3 * line ? e.deltaY : Math.round(e.deltaY / line) * line, 50); // a wheel goes by whole lines
    }, { passive: false });
    addEventListener("wheel", (e) => { if (!e.defaultPrevented) passed = e.timeStamp; }, { passive: true });

    box.addEventListener("touchstart", ({ touches: [{ clientX: x, clientY: y }], timeStamp }) => { this.left = 0; finger = { x, y, at: timeStamp, speed: 0 }; }, { passive: true });
    box.addEventListener("touchmove", (e) => {
      if (!finger || !e.cancelable) return;
      if (e.touches.length > 1) { finger = null; return; }
      const [{ clientX: x, clientY: y }] = e.touches, down = finger.y - y;
      finger.ours ??= Math.abs(down) >= Math.abs(finger.x - x) && takes(down, e.timeStamp); // the first one decides
      if (finger.ours || this.large) e.preventDefault();
      if (!finger.ours) return;
      this.held = true; this.glide(down, 0);
      finger = { x, y, ours: true, at: e.timeStamp, speed: 0.3 * finger.speed + (0.7 * down) / Math.max(1, e.timeStamp - finger.at) };
    }, { passive: false });
    for (const ev of ["touchend", "touchcancel"]) box.addEventListener(ev, (e) => {
      this.held = false;
      if (finger?.ours) this.glide(e.timeStamp - finger.at < 60 ? finger.speed * 325 : 0, 325); // it goes on for a while
      finger = null;
    }, { passive: true });
  }

  /** the height of a line of text, on the page */
  get line() { return (LETTER[1] * this.canvas.clientHeight) / this.height; }
  /** goes down by so many pixels of the page, slower and slower, for about so many milliseconds. the last bit is to a whole line */
  glide(by, over) {
    this.left += by; this.slow = still.matches ? 0 : over;
    if (this.gliding) return;
    let last = performance.now() - 8;
    const step = (now) => {
      let part = this.slow ? this.left * (1 - Math.exp(-Math.max(4, now - last) / this.slow)) : this.left;
      if (Math.abs(this.left - part) < 0.5) part = this.left;
      last = now; this.left -= part;
      this.send({ scroll: (-part * this.height) / (this.canvas.clientHeight || 1), ends: !this.left && !this.held });
      this.gliding = this.left ? requestAnimationFrame(step) : 0;
    };
    this.gliding = requestAnimationFrame(step);
  }

  // ---------- clicks ----------

  /** for programs that want to know which letter it was */
  point({ clientX, clientY }) {
    const { left, top, width, height } = this.canvas.getBoundingClientRect(), columns = this.width / LETTER[0], rows = this.height / LETTER[1];
    const column = Math.floor(((clientX - left) / width) * columns) + 1, row = Math.floor(((clientY - top) / height) * rows) + 1;
    if (column < 0 || row < 0 || column > columns + 1 || row > rows + 1) return; // the last letter is easy to miss, but not by more than one
    this.again = null; this.send({ click: [Math.min(columns, Math.max(1, column)), Math.min(rows, Math.max(1, row))] });
  }

  // ---------- keys ----------

  listen() {
    const { room, input } = this;
    let before = EMPTY, escaped = -1e4, mouse = false, typing = false;
    const reset = () => { input.value = before = EMPTY; };
    reset();
    room.addEventListener("pointerdown", (e) => { mouse = e.pointerType === "mouse"; typing = document.activeElement === input; });
    room.addEventListener("click", (e) => {
      // the first click of a mouse is there to type here, and only the next ones are for the program. a finger always means that
      if (this.mouse && (typing || !mouse)) this.point(e);
      if (!this.mouse || mouse || !coarse.matches) this.focus(); // the keyboard of a phone would be in the way of what one wants to touch
    });
    input.addEventListener("focus", () => { this.used = true; });
    input.addEventListener("keydown", (e) => {
      // the shell does nothing with these. half a screen
      if (!this.program && !e.ctrlKey && !e.altKey && (e.key === "PageUp" || e.key === "PageDown")) {
        e.preventDefault(); this.glide((e.key === "PageUp" ? -1 : 1) * Math.floor(this.rows / 2) * this.line, 50); return;
      }
      // whoever knows ctrl-w from other shells would close the page with it
      if (e.key === "Control" && !MAC) onbeforeunload = (e) => e.preventDefault();
      // the editor has a clipboard of its own, everywhere else this one is yours. ctrl-shift-v always is
      if (e.ctrlKey && !e.altKey && e.key === "v" && !this.brackets) return;
      const s = sequence(e);
      if (s === null) return;
      e.preventDefault();
      if (e.key !== "Escape") this.type(s);
      else if (e.timeStamp - escaped > 500) { this.type(s); escaped = e.timeStamp; }
      else { escaped = -1e4; if (this.large) this.shrink(); else { this.used = false; input.blur(); } } // twice leaves
    });
    const calm = () => { onbeforeunload = null; };
    input.addEventListener("keyup", (e) => { if (!e.ctrlKey) calm(); });
    input.addEventListener("blur", calm);
    input.addEventListener("input", (e) => {
      const now = input.value;
      let same = 0;
      while (same < before.length && before[same] === now[same]) same++;
      this.type("\x7f".repeat([...before.slice(same)].length) + now.slice(same).replaceAll("\n", "\r"));
      before = now;
      if (!e.isComposing) reset();
    });
    input.addEventListener("compositionend", reset);
    input.addEventListener("paste", (e) => {
      e.preventDefault();
      const text = e.clipboardData.getData("text").replace(/\r?\n/g, "\r");
      this.type(this.brackets ? `\x1b[200~${text}\x1b[201~` : text);
    });
  }
  focus() { this.input.focus({ preventScroll: true }); }
}
