// The page's end of BlackBoldOS: its screen on a canvas, and your keys on the way to it.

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

export class Console {
  /**
   * box: what the screen has to fit into. canvas, input and log are in it, the last one is what screen readers read.
   * inside(state): how it goes in there, failed(why): not at all
   */
  constructor({ box, canvas, input, log, inside, failed }) {
    Object.assign(this, { box, canvas, input, log, inside, failed });
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.width = this.height = 0; this.text = this.said = ""; this.brackets = false;
    this.listen();
  }

  // ---------- the machine ----------

  /** switches it on, or off and on again. then the shell gets this command, if there is one */
  start(run) {
    // letters are 10 by 20 pixels, and that many pixels of the display are one of these. not too small to read
    const { box } = this, dpr = devicePixelRatio || 1;
    let scale = Math.max(1, Math.ceil(1.28 * dpr) / 2);
    while ((box.clientHeight * dpr) / scale > 1310 || (box.clientWidth * dpr) / scale > 3400) scale += dpr < 1.5 ? 1 : 0.5; // it can't have more pixels than that
    const [width, height] = [box.clientWidth, box.clientHeight].map((room, i) => {
      const most = [2390, 1300][i], least = [30, 9][i], size = (LETTER[i] * scale) / dpr; // of a letter on the page
      const step = [1, 2, 3].find((n) => Math.abs(n * size - Math.round(n * size)) < 1e-6) ?? 1; // whole numbers are sharp everywhere
      const n = Math.floor(Math.min((room - 2 * EDGE) / size, most / LETTER[i]) + 1e-6);
      return Math.max(least, n - (n % step)) * LETTER[i];
    });
    this.scale = scale;
    if (!this.worker) {
      try { this.worker = new Worker(new URL("pc-worker.js?v=2", import.meta.url), { type: "module" }); } catch (e) { this.failed(e.message); return; }
      this.worker.onerror = (e) => this.failed(e.message ?? "");
      this.worker.onmessage = ({ data }) => this.answer(data);
    }
    this.text = this.rest = ""; this.brackets = false;
    this.worker.postMessage({ width, height, run });
  }
  run(command) { if (this.state === "off" || this.state === "stopped") this.start(command); else this.send({ run: command }); }
  send(what) { this.worker?.postMessage(what); }
  type(text) { if (text) this.send({ text }); }
  /** a key by its name, like F5 or ctrl-c */
  press(name) { const ctrlKey = name.startsWith("ctrl-"); this.type(sequence({ key: ctrlKey ? name.slice(5) : name, ctrlKey, shiftKey: false, altKey: false, getModifierState: () => false })); }

  answer(data) {
    if (data.pixels) {
      const { width, height, from, rows, pixels } = data;
      if (width !== this.width || height !== this.height) { this.canvas.width = this.width = width; this.canvas.height = this.height = height; this.place(); }
      this.ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels, 0, rows * width * 4), width, rows), 0, from);
      this.send({ back: pixels }); // more comes when it has this again
      // where somebody types, few lines change. phones move the page so that this one can be seen
      if (rows <= 4 * LETTER[1]) this.input.style.top = `${((from + rows / 2) / height) * 100}%`;
    } else if (data.text) this.read(data.text);
    else if (data.state) { this.state = data.state; this.inside(data); }
    else if ("fail" in data) this.failed(data.fail);
  }

  /** puts the screen into its box, on whole pixels of the display so that letters are sharp. at: where the box is on the page */
  place(at = this.at) {
    const { box, canvas, width, height } = this;
    this.at = at;
    if (!width) return;
    const dpr = devicePixelRatio || 1, fit = Math.min(box.clientWidth / width, box.clientHeight / height) * dpr, line = parseFloat(getComputedStyle(box).borderLeftWidth);
    // its size stays the same until the next start. in a smaller window it shrinks to fit, in a much larger one it grows
    const scale = (fit < this.scale ? fit : Math.max(this.scale, Math.floor(2 * fit) / 2)) / dpr;
    // browsers cut positions and sizes off after a 64th of a pixel. a little more, and what was meant to be whole stays it
    const exactly = (v) => `${(v * dpr + 0.004) / dpr}px`;
    const grid = Number.isInteger(dpr) ? 1 : dpr, middle = (from, room, size) => exactly(Math.round((from + line + (room - size * scale) / 2) * grid) / grid - from - line);
    Object.assign(canvas.style, {
      width: exactly(width * scale), height: exactly(height * scale), left: middle(at.x, box.clientWidth, width), top: middle(at.y, box.clientHeight, height),
      imageRendering: Math.abs(scale * dpr - Math.round(scale * dpr)) < 1e-6 ? "pixelated" : "auto",
    });
  }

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

  // ---------- keys ----------

  listen() {
    const { box, input } = this;
    let before = EMPTY, escaped = -1e4;
    const reset = () => { input.value = before = EMPTY; };
    reset();
    box.addEventListener("click", () => this.focus());
    input.addEventListener("keydown", (e) => {
      if (e.shiftKey && !e.ctrlKey && (e.key === "PageUp" || e.key === "PageDown")) {
        // the kernel scrolls back, but only when its own keyboard asks for it: shift, the key, both up again
        const code = e.key === "PageUp" ? 0x49 : 0x51;
        e.preventDefault(); this.send({ keys: [0x2a, 0xe0, code, 0xe0, code | 0x80, 0xaa] }); return;
      }
      // whoever knows ctrl-w from other shells would close the page with it
      if (e.key === "Control" && !MAC) onbeforeunload = (e) => e.preventDefault();
      // the editor has a clipboard of its own, everywhere else this one is yours. ctrl-shift-v always is
      if (e.ctrlKey && !e.altKey && e.key === "v" && !this.brackets) return;
      const s = sequence(e);
      if (s === null) return;
      e.preventDefault(); this.type(s);
      if (e.key !== "Escape") return;
      if (e.timeStamp - escaped < 500) input.blur(); // twice leaves
      escaped = e.timeStamp;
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
