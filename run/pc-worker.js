// BlackBoldOS on the machine of pc.js, in a thread of its own so that the page never waits for it.
//
// What the page says, one of:
//   {width, height, run}   switch it on. pressed while it runs, this is pulling the plug: only the disk survives
//   {run}                  a command for the shell. whatever else is running has to go
//   {text}                 somebody types
//   {keys}                 somebody presses these on the machine's own keyboard. only that one can scroll back
//   {crash}                an error that no kernel survives
//   {live}                 is anybody looking? if not, it stands still
//   {back}                 the memory of a picture, for the next one
// What it answers:
//   {from, rows, pixels}   these rows of the screen are new
//   {text}                 what came out of the serial line
//   {state, written}       numbers for the curious, and the pages of memory that were written to, a bit for each
//   {fail}                 it won't work here

import { Machine } from "./pc.js?v=2";

const LARGEST = 2400 * 1300, PAGES = 2048;
const PROMPT = /\x1b\[1m([^\x1b]*)\x1b\[3\dm> \x1b\[0m$/; // of the shell, with the directory it is in
let machine, live = true, broken = false;
let prompt = false; // did the shell ask for a command since it was switched on?
let folder = "/home";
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
function sent(bytes) {
  const text = decoder.decode(bytes, { stream: true });
  tail = (tail + text).slice(-300);
  const asks = PROMPT.exec(tail);
  if (asks) { prompt = true; folder = asks[1]; }
  postMessage({ text });
}

async function start({ width, height, run }) {
  first = run; broken = false;
  if (!machine) {
    const [kernel, disk] = await Promise.all([load("blackboldos.elf.gz?v=2"), load("disk.img.gz?v=2")]);
    machine = new Machine({ kernel, disk, width, height, room: LARGEST, sent,
      now: () => performance.now(), date: () => Date.now() / 1000, random: () => crypto.getRandomValues(new Int32Array(1))[0] });
  } else machine.start(width, height);
  prompt = false; folder = "/home"; tail = ""; queue = [];
  if (first) order(first);
}

/** has the shell type this, letter by letter so that one can follow */
function order(command) {
  // ctrl-\ ends what runs now, but never the shell. ctrl-u clears what was typed already
  const away = folder !== "/home" && command.includes("."); // the files of these commands are at home
  queue = [...(prompt ? ["\x1c", 60, "\x15"] : []), ...(away ? "cd; " : ""), ...command, "\r"];
}
function typeQueue(now) {
  if (!prompt) return;
  while (queue.length && now >= next) {
    const key = queue.shift();
    if (typeof key === "number") next = now + key; else { machine.type(encoder.encode(key)); next = now + (key < " " ? 0 : 22); }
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
  try { rest = machine.run(now + 8); } catch (e) { broken = true; postMessage({ fail: e.message }); throw e; }
  const waits = show();
  tell(rest === Infinity);
  if (rest === Infinity) { if (waits) timer = setTimeout(wake, 16); } // off, or stopped for good
  else if (rest > 0) timer = setTimeout(wake, Math.min(rest, 15)); // everybody sleeps. ticks that are missed don't matter
  else wake();
}

// ---------- the screen ----------

let spare = new ArrayBuffer(0), shown = 0, starts = 0; // spare is with the page while it draws
/** sends what changed. true if there is something, but it's too early for it */
function show() {
  const { cpu, width, height } = machine, now = performance.now();
  if (!cpu.painted) return false;
  if (!spare || now - shown < 15) return true;
  if (spare.byteLength < width * height * 4) spare = new ArrayBuffer(width * height * 4); // the size can change when it's switched on
  const row = width * 4, from = Math.floor(cpu.painted[0] / row), to = Math.min(height, Math.ceil(cpu.painted[1] / row));
  cpu.painted = null; cpu.forget(); // so that it notices the next change
  const all = machine.pixels(), length = (to - from) * width, source = new Uint32Array(all.buffer, all.byteOffset + from * row, length);
  const target = new Uint32Array(spare, 0, length);
  for (let i = 0; i < length; i++) target[i] = source[i] | 0xff000000; // for a screen the fourth byte is nothing, for a canvas it is how solid the color is
  postMessage({ from, rows: to - from, width, height, pixels: spare }, [spare]);
  spare = null; shown = now;
  return false;
}

// ---------- what goes on inside ----------

let told = 0, count = 0, was = "";
function tell(ended) {
  const { cpu } = machine, now = performance.now(), work = cpu.count - count, time = now - told;
  if (time < 70 && !ended) return;
  // waiting for a key takes a few hundred instructions each time, that's not worth a word
  const state = machine.off ? "off" : ended ? "stopped" : work > 400 * time ? "running" : "asleep";
  told = now; count = cpu.count;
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
  if (data.back) { spare = data.back; if (machine?.cpu.painted) wake(); return; }
  if ("live" in data) { live = data.live; wake(); return; }
  if (data.width) {
    starting = starting.then(() => start(data)).then(wake, (e) => { broken = true; postMessage({ fail: e.message }); });
    return;
  }
  if (!machine && data.run) first = data.run; // it's still loading
  if (!machine || broken) return;
  if (data.run) order(data.run);
  if (data.text) {
    // in the right order, even if a command is still being typed
    const before = queue.filter((k) => typeof k === "string").join(""); queue = [];
    machine.type(encoder.encode(before + data.text));
  }
  if (data.keys) machine.keyboard(...data.keys);
  if (data.crash) machine.break();
  wake();
};
