// BlackBoldOS on the machine of pc.js, in a thread of its own so that the page never waits for it.
//
// What the page says, one of:
//   {size}                 how many letters it has room for, [columns, rows]. first of all, and whenever that changes
//   {start, run}           switch it on. pressed while it runs, this is pulling the plug: only the disk survives
//   {run, clean}           a command for the shell. whatever else is running has to go. clean: and what's on the screen, too
//   {text}                 somebody types
//   {click}                somebody clicked on this letter, [column, row]. the first ones are 1
//   {scroll, ends}         somebody turns the wheel. up by so many rows of pixels, or down if it's less than nothing. ends: that was all
//   {crash}                an error that no kernel survives
//   {live}                 is anybody looking? if not, it stands still
//   {back}                 the memory of a picture, for the next one
// What it answers:
//   {from, rows, pixels}   these rows of the screen are new. width and height are all of it
//   {above, below, program, mouse} is there more above and below what one sees? does a program have the whole screen, and does it want clicks?
//   {rest}                 how far down it still has to go so that no line is cut in half
//   {text}                 what came out of the serial line
//   {state, written}       numbers for the curious, and the pages of memory that were written to, a bit for each
//   {fail}                 it won't work here

import { Machine } from "./pc.js?v=5";

// The machine has a screen that is large enough for every display, and the terminal on it is as large as the page wants.
// That's how it can change while everything runs. With 2400 pixels the kernel would take larger letters.
const SCREEN = [2390, 1600], LETTER = [10, 20], PAGES = 2048, HISTORY = 1000; // lines that it keeps
const PROMPT = /\x1b\[1m([^\x1b]*)\x1b\[3\dm> \x1b\[0m(\x1b\[J\r\x1b\[\d+C)?$/; // of the shell, with the directory it is in. longer when it's drawn again
const QUESTION = "\x1b[999;999H\x1b[6n"; // the kernel asks how large the terminal at the other end of the serial line is
let columns = 80, rows = 24;
let machine, live = true, broken = false;
let prompt = false; // did the shell ask for a command since it was switched on?
let folder = "/home";
let program = false; // does one have the whole screen, like the editor?
let mouse = false; // does it want to know where somebody clicks?
let tail = ""; // the end of what it said
let queue = []; // to be typed one after the other: letters, or numbers for a pause in milliseconds
let next = 0; // when
let first; // the command for the first prompt

async function load(name) {
  const res = await fetch(new URL(name, import.meta.url));
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes; // some servers unpack it for us
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

const decoder = new TextDecoder(), encoder = new TextEncoder();
const type = (text) => machine.type(encoder.encode(text));
function sent(bytes) {
  const text = decoder.decode(bytes, { stream: true });
  // was it in there, even if only the end of it is new?
  const last = (s) => (tail.slice(1 - s.length) + text).lastIndexOf(s);
  const opens = last("\x1b[?1049h"), closes = last("\x1b[?1049l");
  if (opens !== closes) { program = opens > closes; turned = went = way = 0; above = below = true; }
  const wants = last("\x1b[?1000h"), enough = last("\x1b[?1000l");
  if (wants !== enough) mouse = wants > enough;
  if (last(QUESTION) >= 0) { type(`\x1b[${rows};${columns}R`); wake(); }
  tail = (tail + text).slice(-300);
  const asks = PROMPT.exec(tail);
  if (asks) { prompt = true; mouse = false; folder = asks[1]; } // whatever it was, it's gone
  const now = performance.now();
  if (now - spoke > 300) began = now;
  spoke = now; end();
  postMessage({ text });
}

async function start({ run }) {
  first = run; broken = false;
  if (!machine) {
    const [kernel, disk] = await Promise.all([load("blackboldos.elf.gz?v=5"), load("disk.img.gz?v=5")]);
    machine = new Machine({ kernel, disk, width: SCREEN[0], height: SCREEN[1], sent,
      now: () => performance.now(), date: () => Date.now() / 1000, random: () => crypto.getRandomValues(new Int32Array(1))[0] });
  } else machine.start();
  prompt = program = mouse = false; folder = "/home"; tail = ""; queue = [];
  up = pressed = blind = turned = went = way = 0; whole = true; end();
  if (first) order(first);
}

/** the size of a terminal can change while programs run. this is how one says so */
function resize(size) {
  if (size[0] === columns && size[1] === rows) return;
  if (machine) end();
  [columns, rows] = size; whole = true;
  if (machine) type(`\x1b[8;${rows};${columns}t`);
}

/** has the shell type this, letter by letter so that one can follow */
function order(command, clean) {
  // ctrl-\ ends what runs now, but never the shell. ctrl-u clears what was typed already, and ctrl-l the screen
  const away = folder !== "/home" && command.includes("."); // the files of these commands are at home
  queue = [...(prompt ? ["\x1c", 60, "\x15"] : []), ...(clean ? "\x0c" : ""), ...(away ? "cd; " : ""), ...command, "\r"];
}
function typeQueue(now) {
  if (!prompt) return;
  while (queue.length && now >= next) {
    const key = queue.shift();
    if (typeof key === "number") next = now + key; else { type(key); next = now + (key < " " ? 0 : 22); }
  }
}

// ---------- running ----------

let timer = 0, soon = false;
const again = new MessageChannel(); // a timer would wait for 4 ms at least
again.port1.onmessage = () => { soon = false; step(); };
const wake = () => { if (!soon) { soon = true; clearTimeout(timer); again.port2.postMessage(0); } };

function step() {
  if (!machine || !live || broken) return;
  const now = performance.now();
  typeQueue(now);
  let rest;
  try { do rest = machine.run(now + 8); while (look(rest > 0) && performance.now() < now + 8); } catch (e) { broken = true; postMessage({ fail: e.message }); throw e; }
  const waits = show();
  if (rest === Infinity) mouse = false; // off, or stopped for good. nobody is there who could want something
  report(); tell(rest === Infinity);
  if (settles && !pressed) {
    settles = false;
    let to = Math.round(goal / LETTER[1]) * LETTER[1];
    if (Math.abs(goal - to) < 0.01) goal = rested = to;
    else {
      if (to === rested && Math.abs(goal - to) > 1) to += Math.sign(goal - to) * LETTER[1]; // it was a slow one, but not for nothing
      postMessage({ rest: goal - to });
    }
  }
  if (rest === Infinity) { if (waits) timer = setTimeout(wake, 16); } // off, or stopped for good
  else if (rest > 0 && !pressed) timer = setTimeout(wake, Math.min(rest, 15)); // everybody sleeps. ticks that are missed don't matter
  else wake();
}

// ---------- the screen ----------

let spare = new ArrayBuffer(0), shown = 0, starts = 0; // spare is with the page while it draws
let whole = true; // the page shows something else than the screen
/** sends what changed. true if there is something, but it's too early for it */
function show() {
  const { cpu } = machine, now = performance.now(), width = columns * LETTER[0], height = rows * LETTER[1], back = up || view;
  if (back ? !moved : !whole && !cpu.painted) return false;
  if (pressed || !spare || now - shown < 15) return true;
  let from = 0, to = height;
  if (!back) {
    if (!whole) { const row = SCREEN[0] * 4; from = Math.floor(cpu.painted[0] / row); to = Math.min(height, Math.ceil(cpu.painted[1] / row)); }
    cpu.painted = null; cpu.forget(); // so that it notices the next change
  }
  whole = back > 0; moved = false;
  if (from >= to) return false; // the page doesn't show that part
  if (spare.byteLength < width * height * 4) spare = new ArrayBuffer(width * height * 4);
  const pixels = new Uint32Array(spare, 0, (to - from) * width);
  if (back) between(pixels, width, height); else copy(pixels, 0, from, to);
  postMessage({ from, rows: to - from, width, height, pixels: spare }, [spare]);
  spare = null; shown = now; above = below = true;
  return false;
}

/** rows of the part of the screen that is used. there the fourth byte of a pixel is nothing, for a canvas it is how solid the color is */
function copy(target, at, from, to) {
  const all = machine.pixels(), source = new Uint32Array(all.buffer, all.byteOffset, all.length >> 2), width = columns * LETTER[0];
  for (let y = from; y < to; y++) for (let x = y * SCREEN[0], end = x + width; x < end;) target[at++] = source[x++] | 0xff000000;
  return target;
}

// ---------- looking back ----------

// What leaves the screen at the top isn't lost. With shift + page up on its own keyboard the kernel goes back by half a
// screen, and that's as fine as it gets. For everything in between, the page gets parts of two pictures that are half a
// screen apart. All of these are counted in rows of pixels, from where one normally looks.
let goal = 0, view = 0; // where somebody wants to look, and what the page shows now
let up = 0, other = null; // where the kernel looks, and a picture of where it looked before: { up, pixels }
let kept = new Uint32Array(0); // the memory for that
let top = Infinity; // nothing is above this
let pressed = 0, since = 0; // a key that the kernel hasn't answered yet: 1 is page up, -1 page down. and since when
let blind = 0; // so many times page up changed nothing, but that doesn't have to be the end
let moved = false; // is there something new to show?
let settles = false, rested = 0; // should it come to rest at a whole line? and where it did the last time
let spoke = 0, began = 0; // when something was written the last time, and since when without a pause
// a program with the whole screen gets keys instead. how many lines up it should be from where it was, how many it went, and which way last
let turned = 0, went = 0, way = 0;
let above = true, below = true; // is there more of it, as far as one knows?

const UP = [0xe0, 0x49, 0xe0, 0xc9], DOWN = [0xe0, 0x51, 0xe0, 0xd1]; // the key goes down, and up again
const press = (...keys) => machine.keyboard(0x2a, ...keys.flat(), 0xaa);

/** back to where one normally looks. the kernel goes there by itself when something is written */
function end() {
  // one more than it needs, in case that it gets to the last page up only now. at the end they do nothing
  if (up || pressed > 0) { press(...Array(Math.ceil(up / LETTER[1] / Math.floor(rows / 2)) + blind + 1).fill(DOWN)); wake(); }
  if (up || view || pressed) whole = true;
  goal = view = up = pressed = blind = rested = 0; other = null; top = Infinity;
}

/** asks for the pictures it needs, and says if one is on its way. asleep: the kernel has done everything there was to do */
function look(asleep) {
  const { cpu } = machine, page = Math.floor(rows / 2) * LETTER[1];
  if (program) {
    if (!asleep) return false;
    // nothing new on the screen after a while: that was its first line, or the last one
    if (way && performance.now() - since > 60) { if (shown < since && !cpu.painted) { if (way > 0) above = false; else below = false; turned = went; } way = 0; }
    const lines = Math.max(-200, Math.min(200, Math.round(turned) - went)); // not all at once
    if (!lines) return false;
    // edit and less both understand ctrl with an arrow: one line, and in the editor the cursor stays where it is
    went += lines; type((lines > 0 ? "\x1b[1;5A" : "\x1b[1;5B").repeat(Math.abs(lines)));
    way = Math.sign(lines); since = performance.now();
    return true;
  }
  if (pressed) {
    if (!asleep && !(cpu.user && performance.now() - since > 30)) return true; // it could be in the middle of drawing
    // nothing new means that it is at one of the two ends, or that the same lines are there again and again
    if (cpu.painted) {
      const by = pressed > 0 ? higher() * LETTER[1] : -page;
      up += blind * page; other.up = up; up = Math.max(0, up + by); blind = 0;
      if (by >= 0 && by < page) top = up;
    } else if (!repeats()) { if (pressed > 0) top = up; else up = 0; }
    else if (pressed < 0) up = Math.max(0, up - page);
    else if (++blind * page < HISTORY * LETTER[1] + page) { press(UP); since = performance.now(); return true; }
    else top = up;
    pressed = 0; whole = true; cpu.painted = null; cpu.forget();
  }
  goal = Math.min(goal, top);
  const low = Math.min(up, other?.up ?? up), high = Math.max(up, other?.up ?? up), now = Math.round(Math.min(high, Math.max(low, goal)));
  if (now !== view) { view = now; moved = true; }
  const next = goal > high ? 1 : goal < low || (!goal && up) ? -1 : 0;
  if (!next) return false;
  if (moved) show(); // these two pictures are about to change
  const size = columns * LETTER[0] * rows * LETTER[1];
  other = { up, pixels: copy(kept.length === size ? kept : (kept = new Uint32Array(size)), 0, 0, rows * LETTER[1]) };
  cpu.painted = null; cpu.forget();
  press(next > 0 ? UP : DOWN); pressed = next; since = performance.now();
  return true;
}

/** a number for each line of text in a picture, and the same one for the same line. row: how many pixels there are in one of its rows */
const lines = (pixels, row) => Array.from({ length: rows }, (_, line) => {
  let sum = 0;
  for (let y = line * LETTER[1]; y < (line + 1) * LETTER[1]; y++) for (let x = y * row, end = x + columns * LETTER[0]; x < end; x++) sum = Math.imul(sum ^ (pixels[x] | 0xff000000), 0x01000193);
  return sum;
});
const before = () => lines(other.pixels, columns * LETTER[0]);

/** by how many lines the last page up moved the picture. less than half a screen if there wasn't more */
function higher() {
  const all = machine.pixels(), now = lines(new Uint32Array(all.buffer, all.byteOffset, all.length >> 2), SCREEN[0]), then = before(), most = Math.floor(rows / 2);
  for (let n = most; n > 0; n--) {
    let wrong = 0;
    for (let y = 0; y + n < rows; y++) if (then[y] !== now[y + n]) wrong++;
    if (wrong <= (up ? 0 : 1)) return n; // the cursor is only there where one normally looks
  }
  return most;
}
/** would the picture be the same half a screen further up? */
function repeats() { const then = before(), half = Math.floor(rows / 2); return then.every((v, y) => y < half || v === then[y - half]); }

/** what is between two pictures: the lower rows of the one further up, and then the other one */
function between(pixels, width, height) {
  const here = { up, copy: (at, from, to) => copy(pixels, at * width, from, to) };
  const there = other && { up: other.up, copy: (at, from, to) => pixels.set(other.pixels.subarray(from * width, to * width), at * width) };
  const [low, high] = !there ? [here, here] : there.up < up ? [there, here] : [here, there], n = view - low.up;
  if (n) high.copy(0, high.up - view, high.up - low.up);
  low.copy(n, 0, height - n);
}

let told = "";
function report() {
  // something that draws all the time always brings it back here
  const busy = spoke - began > 1000 && performance.now() - spoke < 300;
  const more = program ? [above, below] : [!busy && top - goal > 0.5, goal > 0.5], now = `${more} ${program} ${mouse}`;
  if (now !== told) { told = now; postMessage({ above: more[0], below: more[1], program, mouse }); }
}

// ---------- what goes on inside ----------

let asked = 0, count = 0, was = "";
function tell(ended) {
  const { cpu } = machine, now = performance.now(), work = cpu.count - count, time = now - asked;
  if (time < 70 && !ended) return;
  // waiting for a key takes a few hundred instructions each time, that's not worth a word
  const state = machine.off ? "off" : ended ? "stopped" : work > 400 * time ? "running" : "asleep";
  asked = now; count = cpu.count;
  if (state === was && state !== "running") { cpu.written.fill(0); return; }
  was = state;
  const written = new Uint8Array(PAGES / 8);
  for (let i = 0; i < PAGES; i++) if (cpu.written[i]) written[i >> 3] |= 1 << (i & 7);
  cpu.written.fill(0);
  const I = cpu.I, number = (r) => [I[r * 2 + 1], I[r * 2]].map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
  postMessage({
    state, written, fresh: machine.starts !== starts, instructions: cpu.count, speed: (work / time) * 1000, interrupts: cpu.interrupts, pieces: cpu.pieces,
    rip: number(16), rsp: number(4), rax: number(0), cr3: (cpu.cr3 >>> 0).toString(16), ring: cpu.user ? 3 : 0,
  }, [written.buffer]);
  starts = machine.starts;
}

let starting = Promise.resolve();
onmessage = ({ data }) => {
  if (data.back) { spare = data.back; if (machine && (machine.cpu.painted || moved || whole)) wake(); return; }
  if ("live" in data) { live = data.live; wake(); return; }
  if (data.size) { resize(data.size); wake(); return; }
  if (data.start) {
    starting = starting.then(() => start(data)).then(wake, (e) => { broken = true; postMessage({ fail: e.message }); });
    return;
  }
  if (!machine && data.run) first = data.run; // it's still loading
  if (!machine || broken) return;
  if (data.run) { end(); order(data.run, data.clean); }
  if (data.text) {
    // in the right order, even if a command is still being typed
    const before = queue.filter((k) => typeof k === "string").join(""); queue = [];
    turned = went = 0; end(); type(before + data.text);
  }
  // the way terminals say it (mode 1006): the button goes down, and up again
  if (data.click && mouse) for (const way of "Mm") type(`\x1b[<0;${data.click.join(";")}${way}`);
  if (data.scroll) {
    if (program) turned += mouse ? 0 : data.scroll / LETTER[1]; // what wants clicks has no lines to scroll
    else if (performance.now() - spoke > 200) goal = Math.max(0, goal + data.scroll); // not while something is being written
  }
  if ("ends" in data) settles = data.ends && !program;
  if (data.crash) machine.break();
  wake();
};
