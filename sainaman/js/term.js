// The terminal on the phone: a screen made of letters, with colours and a cursor, and the line that somebody
// is typing. And a small text editor, which is also a screen made of letters.

export const COLS = 43; // letters in a row
const KEEP = 1200, CODE = /\x1b\[([\d;?]*)([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-Z]|\x1b[^[\]()]|[\x00-\x1f\x7f]|[^\x00-\x1f\x7f]+/g;
/** What each letter in a row's second string stands for. i: turned around, dark on light. */
export const INKS = { 0: "#c6cad6", 1: "#ffffff", i: "#08090c", a: "#6b7183", b: "#f0665a", c: "#57c98f", d: "#e0b04a", e: "#6ea8ff", f: "#d58bff", g: "#4fc4d8", h: "#c6cad6", A: "#8d94a8", B: "#ff8577", C: "#7be8b1", D: "#ffd257", E: "#8fbcff", F: "#e6acff", G: "#7ce4f5", H: "#ffffff" };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function makeTerm() {
  let rows = [["", ""]], x = 0, y = 0, top = 0, tall = 25, ink = "0", bold = false, turned = false, colour = null, kept = [0, 0], half = "", text = "", cur = 0, from = null, bell = false;
  const it = { past: [], at: 0, quiet: false, cursor: true, get rows() { return rows; }, get top() { return top; }, get text() { return text; }, get cur() { return cur; }, get column() { return x; } };
  const row = () => { while (rows.length <= y) rows.push(["", ""]); return rows[y]; };
  function down() {
    y++; if (y >= top + tall) top = y - tall + 1; row(); if (rows.length < KEEP + 300) return;
    const n = rows.length - KEEP; rows.splice(0, n); y -= n; top = Math.max(0, top - n); kept[0] -= n; if (from) from.y -= n;
  }
  function letters(s) {
    while (s) { if (x >= COLS) { x = 0; down(); } const r = row(), n = Math.min(s.length, COLS - x); r[0] = r[0].padEnd(x).slice(0, x) + s.slice(0, n) + r[0].slice(x + n); r[1] = r[1].padEnd(x, "0").slice(0, x) + ink.repeat(n) + r[1].slice(x + n); x += n; s = s.slice(n); }
  }
  function control(p, c) {
    const [a = 0, b = 0] = p.replace("?", "").split(";").map(Number), n = Math.max(1, a);
    if (c === "m") {
      const l = p.split(";").map(Number); for (let i = 0; i < l.length; i++) { const v = l[i]; if (!v) { bold = turned = false; colour = null; } else if (v === 1) bold = true; else if (v === 22) bold = false; else if (v === 7) turned = true; else if (v === 27) turned = false; else if (v >= 30 && v < 38) colour = v - 30; else if (v >= 90 && v < 98) { colour = v - 90; bold = true; } else if (v === 39) colour = null; else if (v === 38 || v === 48) i += l[i + 1] === 5 ? 2 : 4; }
      ink = turned ? "i" : colour === null ? (bold ? "1" : "0") : (bold ? "ABCDEFGH" : "abcdefgh")[colour];
    } else if (c === "H" || c === "f") { y = top + clamp(a, 1, tall) - 1; x = clamp(b, 1, COLS) - 1; row(); } else if (c === "A") y = Math.max(top, y - n); else if (c === "B") { y = Math.min(top + tall - 1, y + n); row(); } else if (c === "C") x = Math.min(COLS - 1, x + n); else if (c === "D") x = Math.max(0, x - n); else if (c === "G") x = clamp(n, 1, COLS) - 1; else if (c === "d") { y = top + clamp(n, 1, tall) - 1; row(); }
    else if (c === "K") { const r = row(); if (a === 0) rows[y] = r.map((s) => s.slice(0, x)); else if (a === 1) rows[y] = [" ".repeat(x + 1) + r[0].slice(x + 1), "0".repeat(x + 1) + r[1].slice(x + 1)]; else rows[y] = ["", ""]; }
    else if (c === "J") { if (a === 0) { rows.length = y + 1; rows[y] = row().map((s) => s.slice(0, x)); } else if (a > 1) { rows.length = top; row(); } } else if (c === "s") kept = [y, x]; else if (c === "u") { [y, x] = kept; y = Math.max(0, y); row(); } else if (p === "?25") it.cursor = c === "h";
  }
  function print(s) {
    s = half + s; half = s.match(/\x1b(\[[\d;?]*)?$/)?.[0] ?? ""; if (half) s = s.slice(0, -half.length);
    for (const [t, p, c] of s.matchAll(CODE)) { if (c) control(p, c); else if (t >= " " && t !== "\x7f") letters(t); else if (t === "\n") { x = 0; down(); } else if (t === "\r") x = 0; else if (t === "\b") x = Math.max(0, x - 1); else if (t === "\t") letters(" ".repeat(8 - (x % 8))); else if (t === "\x07") bell = true; }
  }
  // What is being typed always stands after everything else. So it is taken off the screen, and put back.
  const lift = () => { if (!from) return; rows.length = from.y + 1; rows[from.y] = rows[from.y].map((s) => s.slice(0, from.x)); ({ y, x } = from); from = null; };
  const lay = () => { if (!text || it.quiet) return; from = { y, x }; const was = ink; ink = "1"; letters(text.replace(/[\x00-\x1f]/g, "?")); ink = was; if (x >= COLS && cur === text.length) { x = 0; down(); } };
  const change = (t, c) => { lift(); text = t; cur = clamp(c, 0, t.length); lay(); };
  return Object.assign(it, {
    /** Something a program prints. */
    write(s) { if (text) { lift(); print(s); lay(); } else print(s); },
    type: (s) => change(text.slice(0, cur) + s + text.slice(cur), cur + s.length), set: (s) => change(s, s.length), move: (c) => change(text, c),
    /** The line is finished. Returns it. */
    take(end = "\n") { const t = text, full = from && end === "\n" && !x && t && (from.x + t.length) % COLS === 0; if (from && cur < t.length) it.move(t.length); from = null; text = ""; cur = 0; if (!full) print(end); return t; }, // a line that fills its row to the end has gone to the next one already
    /** One of the keys that change the line. Returns whether it was one. */
    key(k, ctrl) {
      if (ctrl) { const cutTo = (n) => change(text.slice(0, Math.min(n, cur)) + text.slice(Math.max(n, cur)), Math.min(n, cur)); if (k === "a") it.move(0); else if (k === "e") it.move(text.length); else if (k === "u") cutTo(0); else if (k === "k") cutTo(text.length); else if (k === "w") cutTo(text.slice(0, cur).search(/\S+\s*$/) < 0 ? 0 : text.slice(0, cur).search(/\S+\s*$/)); else return false; return true; }
      if (k === "Backspace") { if (cur) change(text.slice(0, cur - 1) + text.slice(cur), cur - 1); } else if (k === "Delete") change(text.slice(0, cur) + text.slice(cur + 1), cur); else if (k === "ArrowLeft") it.move(cur - 1); else if (k === "ArrowRight") it.move(cur + 1); else if (k === "Home") it.move(0); else if (k === "End") it.move(text.length);
      else if (k === "ArrowUp" || k === "ArrowDown") { it.at = clamp(it.at + (k === "ArrowUp" ? -1 : 1), 0, it.past.length); it.set(it.past[it.at] ?? ""); } else return false; return true;
    },
    remember(s) { if (s && it.past.at(-1) !== s) it.past.push(s); it.at = it.past.length; },
    size(n) { if (n === tall) return; tall = Math.max(4, n); if (y >= top + tall) top = y - tall + 1; else if (rows.length < top + tall) top = Math.max(0, Math.min(top, rows.length - tall)); },
    /** Where the cursor is: the row, and the letter in it. */
    spot() { if (!from) return x >= COLS ? [y + 1, 0] : [y, x]; const p = from.x + cur; return [from.y + Math.floor(p / COLS), p % COLS]; },
    rang() { const b = bell; bell = false; return b; },
  });
}

/** A text to change: its lines, and a cursor in them. */
export function makePad(t) {
  const was = [], it = { l: t.split("\n"), x: 0, y: 0, top: 0, left: 0, changed: false }; let last = "";
  const row = () => it.l[it.y], goto = (y, x) => { it.y = clamp(y, 0, it.l.length - 1); it.x = clamp(x, 0, row().length); };
  const before = (kind) => { if (kind !== last || kind === "line") { was.push([it.l.join("\n"), it.y, it.x]); if (was.length > 60) was.shift(); } last = kind; it.changed = true; };
  return Object.assign(it, {
    goto: (y, x) => { last = ""; goto(y, x); }, text: () => it.l.join("\n"),
    type(s) { before(s === "\n" ? "line" : "type"); const p = (row().slice(0, it.x) + s).split("\n"), end = row().slice(it.x); it.l.splice(it.y, 1, ...p); goto(it.y + p.length - 1, p.at(-1).length); it.l[it.y] += end; },
    key(k, ctrl, page = 20) {
      if (ctrl) { if (k === "z") { const q = was.pop(); last = ""; if (q) { it.l = q[0].split("\n"); goto(q[1], q[2]); } } else if (k === "k") { before("cut"); it.l.splice(it.y, 1); if (!it.l.length) it.l = [""]; goto(it.y, 0); } else if (k === "a") goto(it.y, 0); else if (k === "e") goto(it.y, 1e9); else return false; return true; }
      if (k === "Enter") it.type("\n"); else if (k === "Tab") it.type("  ");
      else if (k === "Backspace") { if (it.x) { before("back"); it.l[it.y] = row().slice(0, it.x - 1) + row().slice(it.x); it.x--; } else if (it.y) { before("line"); const s = it.l.splice(it.y, 1)[0]; goto(it.y - 1, 1e9); it.l[it.y] += s; } }
      else if (k === "Delete") { if (it.x < row().length) { before("del"); it.l[it.y] = row().slice(0, it.x) + row().slice(it.x + 1); } else if (it.y < it.l.length - 1) { before("line"); it.l[it.y] += it.l.splice(it.y + 1, 1)[0]; } }
      else { last = ""; if (k === "ArrowLeft") { if (it.x || !it.y) goto(it.y, it.x - 1); else goto(it.y - 1, 1e9); } else if (k === "ArrowRight") { if (it.x < row().length || it.y === it.l.length - 1) goto(it.y, it.x + 1); else goto(it.y + 1, 0); } else if (k === "ArrowUp") goto(it.y - 1, it.x); else if (k === "ArrowDown") goto(it.y + 1, it.x); else if (k === "Home") goto(it.y, 0); else if (k === "End") goto(it.y, 1e9); else if (k === "PageUp") goto(it.y - page, it.x); else if (k === "PageDown") goto(it.y + page, it.x); else return false; }
      return true;
    },
    /** Scrolls so that the cursor can be seen, on a screen with that many rows. */
    show(n) { it.top = clamp(it.top, Math.max(0, it.y - n + 1), it.y); it.left = clamp(it.left, Math.max(0, it.x - COLS + 1), Math.max(0, it.x - 4)); if (it.x < COLS - 1) it.left = 0; },
  });
}
