// An x86-64 processor for a browser tab.
//
// Nothing here is interpreted. When the machine reaches code for the first time, the instructions around it
// are decoded, translated to WebAssembly and handed to the browser, which compiles them for whatever
// processor you have. From then on that code runs at a good part of full speed.
//
// It knows what BlackBoldOS needs: 64-bit mode, programs in ring 3, paging, interrupts, and floating point with
// 64-bit numbers, one or two at once. Everything else is an invalid instruction.

// ---------- flags ----------

const C = 1, P = 4, A = 16, Z = 64, S = 128, O = 2048, ALL = C | P | A | Z | S | O;
const IF = 512, DF = 1024, AC = 1 << 18;
// what the conditions look at, each stands for two: jo and jno, jb and jae, ...
const LOOKS = [O, C, Z, C | Z, S, P, S | O, Z | S | O];

// ---------- what is where in the WebAssembly memory ----------

const RIP = 128; // the 16 registers come before it
const KIND = 136, LEFT = 144, RIGHT = 152; // what set the flags last. they are only worked out when someone looks
const OTHER = 140; // the flags that don't come from results: interrupts on, direction
const BUDGET = 160; // instructions until the devices get a turn
const ATTENTION = 164; // not 0: stop as soon as you can
const PENDING = 168; // not 0: a device wants an interrupt
const LEVEL = 172; // which jump cache is in use, there's one per privilege level
const ADDR = 176, VALUE = 184, WHY = 192; // arguments for the functions below that are written in js
const FS = 200, GS = 224; // segment bases
const SCRATCH = 208;
const XMM = 256;
// the translated addresses of pages that were used lately, kernel then programs. per entry: the page if it can be
// read, the page if it can be written, and what to add to an address in it to get to our memory
const TLB = 0x10000, TLB_ENTRIES = 1024, TLB_BYTES = TLB_ENTRIES * 32;
// where the translation of an address is, kernel then programs. per entry: address, block, function
const JUMPS = 0x20000, JUMP_ENTRIES = 8192, JUMP_BYTES = JUMP_ENTRIES * 16;
export const RAM = 0x100000;

// ---------- writing WebAssembly ----------

let out = new Uint8Array(1 << 17), n = 0;
function w() { for (let i = 0; i < arguments.length; i++) out[n++] = arguments[i]; }
function unsigned(v) { while (v > 127) { out[n++] = (v & 127) | 128; v >>>= 7; } out[n++] = v; }
function signed(v) {
  if (typeof v === "number" && v === (v | 0)) {
    for (;;) {
      const b = v & 127; v >>= 7;
      if ((v === 0 && b < 64) || (v === -1 && b > 63)) { out[n++] = b; return; }
      out[n++] = b | 128;
    }
  }
  for (let x = BigInt(v); ;) {
    const b = Number(x & 127n); x >>= 7n;
    if ((x === 0n && b < 64) || (x === -1n && b > 63)) { out[n++] = b; return; }
    out[n++] = b | 128;
  }
}
const I32 = 0x7f, I64 = 0x7e, F64 = 0x7c, V128 = 0x7b, VOID = 0x40;
const BLOCK = 0x02, LOOP = 0x03, IFF = 0x04, ELSE = 0x05, END = 0x0b, BR = 0x0c, BR_IF = 0x0d, BR_TABLE = 0x0e, RETURN = 0x0f, SELECT = 0x1b;
// on 32 bits
const EQZ = 0x45, NE = 0x47, LT = 0x48, LTU = 0x49, GTU = 0x4b, ADD = 0x6a, SUB = 0x6b, AND = 0x71, OR = 0x72, XOR = 0x73, SHL = 0x74, SHR = 0x76;
// on 64 bits
const EQZ8 = 0x50, EQ8 = 0x51, NE8 = 0x52, LTS8 = 0x53, LTU8 = 0x54, GTS8 = 0x55, GTU8 = 0x56, LES8 = 0x57, LEU8 = 0x58, GES8 = 0x59, GEU8 = 0x5a;
const CLZ8 = 0x79, CTZ8 = 0x7a, POPCNT8 = 0x7b, ADD8 = 0x7c, SUB8 = 0x7d, MUL8 = 0x7e, DIVS8 = 0x7f, DIVU8 = 0x80, REMS8 = 0x81, REMU8 = 0x82, AND8 = 0x83, OR8 = 0x84, XOR8 = 0x85, SHL8 = 0x86, SAR8 = 0x87, SHR8 = 0x88, ROTL8 = 0x89, ROTR8 = 0x8a;
const WRAP = 0xa7, WIDEN = 0xad; // 64 to 32 bits, and back with zeros

const get = (l) => { out[n++] = 0x20; unsigned(l); };
const set = (l) => { out[n++] = 0x21; unsigned(l); };
const tee = (l) => { out[n++] = 0x22; unsigned(l); };
const c4 = (v) => { out[n++] = 0x41; signed(v); };
const c8 = (v) => { out[n++] = 0x42; signed(v); };
const call = (f) => { out[n++] = 0x10; unsigned(f); };
// the state above
const load8 = (at) => { c4(0); w(0x29, 3); unsigned(at); };
const load4 = (at) => { c4(0); w(0x28, 2); unsigned(at); };
const save8 = (at, push) => { c4(0); push(); w(0x37, 3); unsigned(at); };
const save4 = (at, push) => { c4(0); push(); w(0x36, 2); unsigned(at); };
// on 128 bits, or on the two numbers in them
const simd = (op, ...more) => { out[n++] = 0xfd; unsigned(op); w(...more); };
const LOAD16 = 0x00, STORE16 = 0x0b, LOAD_LOWER = 0x5d, LOAD_HALF = 0x57, STORE_HALF = 0x5b, ZEROS = 0x0c, SHUFFLE = 0x0d, SPLAT8 = 0x12, HALF = 0x1d, PUT_HALF = 0x1e, NUMBER = 0x21, PUT_NUMBER = 0x22;
const AND16 = 0x4e, ANDNOT16 = 0x4f, OR16 = 0x50, XOR16 = 0x51, NOT16 = 0x4d, SIGNS = 0xc4;
/** two halves out of the two on the stack: 0 and 1 are those of the first one, 2 and 3 those of the second */
const halves = (low, high) => { simd(SHUFFLE); for (let k = 0; k < 16; k++) w((k < 8 ? low : high) * 8 + (k & 7)); };

// a WebAssembly module: types, imports, functions, exports, table entries, code
const TYPES = [
  [[I32], [I64]], // 0: a translated piece: which block of it to start at -> address where to continue
  [[I64, I32], [I32]], // 1: load
  [[I64, I64, I32], []], // 2: store
  [[], [I32]], // 3: flags, run
  [[I64, I64], [I64]], // 4: upper half of a product
  [[I32, I32], []], // 5: sys
  [[], []], // 6
  [[I32, I32, I32], []], // 7: rep movs, rep stos
];
const section = (id, body) => [id, ...leb(body.length), ...body];
const leb = (v) => { const r = []; while (v > 127) { r.push((v & 127) | 128); v >>>= 7; } r.push(v); return r; };
const name = (s) => [s.length, ...s].map((c) => (typeof c === "string" ? c.charCodeAt(0) : c));
const TYPE_SECTION = section(1, [TYPES.length, ...TYPES.flatMap(([a, r]) => [0x60, a.length, ...a, r.length, ...r])]);
const imports = (list) => section(2, [2 + list.length,
  ...name("e"), ...name("m"), 2, 0, 0, ...name("e"), ...name("t"), 1, 0x70, 0, 0,
  ...list.flatMap(([s, t]) => [...name("e"), ...name(s), 0, t])]);
const MAGIC = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];

// ---------- decoding ----------

const MODRM = 16; // or'ed to the size of the constant at the end: 1 byte, 2 bytes, 3 up to four, 4 up to eight, 5 always four
const FORM = new Uint8Array(512), BYTES = new Uint8Array(512); // two-byte instructions start at 256
{
  const form = (f, ...ops) => ops.forEach((o) => { const [a, b] = [o].flat(); for (let i = a; i <= (b ?? a); i++) FORM[i] = f; });
  for (let o = 0; o < 0x40; o += 8) { form(MODRM, [o, o + 3]); form(1, o + 4); form(3, o + 5); BYTES[o] = BYTES[o + 2] = BYTES[o + 4] = 1; }
  form(MODRM, 0x63, [0x84, 0x8f], [0xd0, 0xd3], 0xf6, 0xf7, 0xfe, 0xff);
  form(MODRM | 1, 0x6b, 0x80, 0x83, 0xc0, 0xc1, 0xc6);
  form(MODRM | 3, 0x69, 0x81, 0xc7);
  form(1, 0x6a, [0x70, 0x7f], 0xa8, [0xb0, 0xb7], 0xcd, [0xe0, 0xe7], 0xeb);
  form(2, 0xc2, 0xca); form(3, 0x68, 0xa9); form(4, [0xb8, 0xbf]); form(5, 0xe8, 0xe9);
  form(MODRM, [0x100, 0x1ff]);
  form(0, [0x105, 0x109], 0x10b, 0x10e, [0x130, 0x137], 0x177, [0x1a0, 0x1a2], [0x1a8, 0x1aa], [0x1c8, 0x1cf]);
  form(5, [0x180, 0x18f]);
  form(MODRM | 1, [0x170, 0x173], 0x1a4, 0x1ac, 0x1ba, 0x1c2, [0x1c4, 0x1c6]);
  for (const o of [0x6c, 0x6e, 0x80, 0x84, 0x86, 0x88, 0x8a, 0xa4, 0xa6, 0xa8, 0xaa, 0xac, 0xae, 0xc0, 0xc6, 0xd0, 0xd2, 0xe4, 0xe6, 0xec, 0xee, 0xf6, 0xfe, 0x1b0, 0x1c0]) BYTES[o] = 1;
  for (let i = 0; i < 16; i++) BYTES[0x190 + i] = 1;
  for (let i = 0; i < 8; i++) BYTES[0xb0 + i] = 1;
}

/** One instruction from m[at...], or null if it goes past `end`. */
function decode(m, at, end, pc) {
  const i = { op: 0, s: 4, reg: 0, g: 0, rm: 0, mem: null, imm: 0, rep: 0, rex: 0, small: false, pc, len: 0, next: 0, to: 0, last: false, r: 0, w: 0, k: 0, live: 0, before: 0 };
  let p = at, op, seg = 0, narrow = false;
  for (;;) {
    op = m[p++];
    if (op === 0x66) i.small = true;
    else if (op === 0xf2 || op === 0xf3) i.rep = op;
    else if (op === 0x64 || op === 0x65) seg = op;
    else if (op === 0x67) narrow = true;
    else if (op !== 0xf0 && op !== 0x2e && op !== 0x36 && op !== 0x3e && op !== 0x26) break;
    if (p - at > 14) { op = 0x10b; break; }
  }
  if ((op & 0xf0) === 0x40) { i.rex = op; op = m[p++]; }
  if (op === 0x0f) op = 0x100 | m[p++];
  const rex = i.rex, four = () => { p += 4; return m[p - 4] | (m[p - 3] << 8) | (m[p - 2] << 16) | (m[p - 1] << 24); };
  const one = () => (m[p++] << 24) >> 24;
  i.op = op;
  i.s = BYTES[op] ? 1 : rex & 8 ? 8 : i.small ? 2 : 4;
  let form = FORM[op], rip = false;
  if (form & MODRM) {
    const b = m[p++], mod = b >> 6, rm = b & 7;
    i.g = (b >> 3) & 7; i.reg = i.g | ((rex & 4) << 1);
    if (mod === 3) i.rm = rm | ((rex & 1) << 3);
    else {
      const mem = i.mem = { base: rm | ((rex & 1) << 3), index: -1, scale: 0, at: 0, seg, narrow };
      if (rm === 4) {
        const sib = m[p++], x = ((sib >> 3) & 7) | ((rex & 2) << 2);
        mem.base = (sib & 7) | ((rex & 1) << 3); mem.scale = sib >> 6; mem.index = x === 4 ? -1 : x;
        if ((sib & 7) === 5 && mod === 0) { mem.base = -1; mem.at = four(); }
      } else if (rm === 5 && mod === 0) { mem.base = -1; mem.at = four(); rip = true; }
      if (mod === 1) mem.at = one(); else if (mod === 2) mem.at = four();
    }
    if ((op === 0xf6 || op === 0xf7) && i.g < 2) form |= op === 0xf6 ? 1 : 3;
  }
  switch (form & 15) {
    case 1: i.imm = one(); break;
    case 2: i.imm = m[p] | (m[p + 1] << 8); p += 2; break;
    case 3: if (i.s === 2) { i.imm = ((m[p] | (m[p + 1] << 8)) << 16) >> 16; p += 2; } else i.imm = four(); break;
    case 4:
      if (i.s === 2) { i.imm = m[p] | (m[p + 1] << 8); p += 2; } else {
        i.imm = four();
        if (i.s === 8) { const high = four(); i.imm = high === i.imm >> 31 ? i.imm : (BigInt(high) << 32n) | BigInt(i.imm >>> 0); }
      } break;
    case 5: i.imm = four(); break;
  }
  if (p > end) return null;
  i.len = p - at; i.next = pc + i.len;
  if (rip) i.mem.at += i.next;
  // where it goes, if not to the next one
  if ((op >= 0x70 && op < 0x80) || (op >= 0x180 && op < 0x190) || (op >= 0xe0 && op < 0xe4) || op === 0xeb || op === 0xe9 || op === 0xe8) i.to = i.next + i.imm;
  i.last = op === 0xe9 || op === 0xeb || op === 0xe8 || op === 0xc2 || op === 0xc3 || op === 0xca || op === 0xcb || op === 0xcc || op === 0xcd || op === 0xcf || op === 0xf4
    || op === 0x105 || op === 0x10b || op === 0x122 || (op === 0x101 && i.mem !== null && i.g === 7) || (op === 0xff && i.g >= 2 && i.g <= 5);
  flagsOf(i);
  return i;
}

/** Which flags it reads, which it writes, and which of them for sure. */
function flagsOf(i) {
  const { op, g } = i, count = i.s === 8 ? 63 : 31;
  let r = 0, w = 0, k = -1;
  if (op < 0x40) { w = ALL; if (op >> 3 === 2 || op >> 3 === 3) r = C; }
  else if ((op >= 0x70 && op < 0x80) || (op >= 0x180 && op < 0x1a0) || (op >= 0x140 && op < 0x150)) r = LOOKS[(op & 15) >> 1];
  else switch (op) {
    case 0x80: case 0x81: case 0x83: w = ALL; if (g === 2 || g === 3) r = C; break;
    case 0x69: case 0x6b: case 0x84: case 0x85: case 0xa8: case 0xa9: case 0x9d: case 0xcf: case 0x1af: case 0x1b0: case 0x1b1:
    case 0x1c0: case 0x1c1: case 0x1bc: case 0x1bd: case 0x12e: case 0x12f: case 0x1c7: w = ALL; break;
    case 0xc0: case 0xc1: case 0xd0: case 0xd1: {
      const by = (op < 0xd0 ? i.imm : 1) & count;
      if (by) w = g < 4 ? C | O : ALL;
      break;
    }
    case 0xd2: case 0xd3: w = g < 4 ? C | O : ALL; k = 0; break;
    case 0x1a4: case 0x1ac: if (i.imm & count) w = ALL; break;
    case 0x1a5: case 0x1ad: w = ALL; k = 0; break;
    case 0xf6: case 0xf7: w = g === 2 ? 0 : ALL; break;
    case 0xfe: case 0xff: if (g < 2) w = ALL & ~C; break;
    case 0x1a3: case 0x1ab: case 0x1b3: case 0x1bb: case 0x1ba: case 0xf8: case 0xf9: w = C; break;
    case 0xf5: r = w = C; break;
    case 0x9c: case 0xcc: case 0xcd: case 0x105: case 0x10b: case 0xf4: r = ALL; break;
  }
  i.r = r; i.w = w; i.k = k < 0 ? w : k;
}

// ---------- translating ----------

// what the translator knows at this point of a block
let user = false; // which privilege level the code runs at
let have = 0; // a bit per register: its local is up to date
let short = 0; // a bit per register: its upper half is zero
let havex = 0, xmms = []; // the same for the xmm registers, and which locals they have. only what's needed gets one
let flags = null; // the result that the flags come from
let ins = null; // the instruction at hand
let tlb = TLB, why = 0;
// locals: 0 is the block to start at, 1 to 16 the registers, then these, then whatever is needed
const AT = 17, ENTRY = 18, LEFTOVER = 19, FIRST_FREE = 20;
let types = [], free4 = [], free8 = [], freef = [], used4 = [], used8 = [], usedf = [];
const local8 = () => { const l = free8.pop() ?? types.push(I64) + FIRST_FREE - 1; used8.push(l); return l; };
const local4 = () => { const l = free4.pop() ?? types.push(I32) + FIRST_FREE - 1; used4.push(l); return l; };
const localf = () => { const l = freef.pop() ?? types.push(F64) + FIRST_FREE - 1; usedf.push(l); return l; };
const freeAll = () => {
  const { a, b, r, c, o } = flags, still = (l) => l === a || l === b || l === r || l === c || l === o;
  used4 = used4.filter((l) => still(l) || (free4.push(l), false));
  used8 = used8.filter((l) => still(l) || (free8.push(l), false));
  freef.push(...usedf); usedf = [];
};

// imported functions, in this order
const LOAD = 0, STORE = 1, FLAGS = 2, HIGH_S = 3, MOVS = 4, STOS = 5, SYS = 6, IMPORTED = 7;
const PREFIX = new Uint8Array([...MAGIC, ...TYPE_SECTION,
  ...imports([["load", 1], ["store", 2], ["flags", 3], ["highs", 4], ["movs", 7], ["stos", 7], ["sys", 5]]), 3, 2, 1, 0]);

const log2 = (s) => (s === 8 ? 3 : s >> 1);
const bits = (s) => s * 8;
/** cuts the number on the stack to its size */
const cut = (s) => { if (s === 4) w(WRAP, WIDEN); else if (s < 4) { c8(s === 1 ? 0xff : 0xffff); w(AND8); } };
/** the same number, but its sign continues to the left */
const sign = (s) => { if (s < 8) w(s === 4 ? 0xc4 : s === 2 ? 0xc3 : 0xc2); };

// registers. every write goes to memory too, so that a fault can happen anywhere and all is where it should be
function rd(r) { if ((have >> r) & 1) get(r + 1); else { load8(r * 8); tee(r + 1); have |= 1 << r; } }
function wr(r) { set(r + 1); have |= 1 << r; short &= ~(1 << r); c4(0); get(r + 1); w(0x37, 3); unsigned(r * 8); }
function getr(r, s) {
  if (s === 1 && r > 3 && !ins.rex) { rd(r - 4); c8(8); w(SHR8); c8(0xff); w(AND8); return; } // ah, ch, dh, bh
  rd(r);
  if (s !== 4 || !((short >> r) & 1)) cut(s);
}
function setr(r, s) {
  if (s >= 4) { wr(r); if (s === 4) short |= 1 << r; return; }
  let low = 0;
  if (s === 1 && r > 3 && !ins.rex) { low = 8; r -= 4; c8(8); w(SHL8); }
  rd(r); c8(s === 2 ? -65536 : low ? -65281 : -256); w(AND8, OR8);
  const was = short; wr(r); short = was;
}
/** the local of an xmm register, with what's in it */
function xmm(r) {
  const l = (xmms[r] ??= types.push(V128) + FIRST_FREE - 1);
  if (!((havex >> r) & 1)) { c4(0); simd(LOAD16, 4); unsigned(XMM + r * 16); set(l); havex |= 1 << r; }
  return l;
}
const getx = (r) => get(xmm(r));
function setx(r) { const l = (xmms[r] ??= types.push(V128) + FIRST_FREE - 1); set(l); havex |= 1 << r; c4(0); get(l); simd(STORE16, 4); unsigned(XMM + r * 16); }

// memory
function address(mem) {
  let any = false;
  const add = () => { if (any) w(ADD8); any = true; };
  if (mem.base >= 0) { rd(mem.base); add(); }
  if (mem.index >= 0) { rd(mem.index); if (mem.scale) { c8(mem.scale); w(SHL8); } add(); }
  if (mem.at || !any) { c8(mem.at); add(); }
  if (mem.narrow) cut(4);
  if (mem.seg) { load8(mem.seg === 0x64 ? FS : GS); w(ADD8); }
}

/** is the page of the address in local a in the tlb? */
function known(a, s, write) {
  get(a); c8(7); w(SHR8, WRAP); c4((TLB_ENTRIES - 1) << 5); w(AND); tee(ENTRY);
  w(0x29, 3); unsigned(tlb + (write ? 8 : 0));
  // with the last byte instead of the first, so that what crosses into the next page isn't found
  get(a); if (s > 1) { c8(s - 1); w(ADD8); } c8(-4096); w(AND8, EQ8);
}
function there(a) { get(a); w(WRAP); get(ENTRY); w(0x28, 2); unsigned(tlb + 16); w(ADD); }
/** the flags have to be in memory when a fault may happen and someone looks at them later */
function keepFlags() { if (ins.before && flags.kind !== "memory") saveFlags(); }
/** where in our memory the address in local a is */
function find(a, s, write) {
  known(a, s, write);
  w(IFF, I32); there(a);
  w(ELSE); keepFlags(); get(a); c4(why | (log2(s) << 12) | (write ? 1 << 16 : 0)); call(LOAD); w(END);
}
const LOADS = { 1: 0x31, 2: 0x33, 4: 0x35, 8: 0x29 }, FLOAT = { 8: 0x2b }, SIGNED = { 1: 0x30, 2: 0x32, 4: 0x34, 8: 0x29 }, STORES = { 1: 0x3c, 2: 0x3d, 4: 0x3e, 8: 0x37 };
function loadFrom(a, s, write = false, how = LOADS) { find(a, s, write); w(how[s], 0, 0); }
function load(mem, s, how = LOADS) { address(mem); set(AT); loadFrom(AT, s, false, how); }
function storeTo(a, v, s) {
  known(a, s, true);
  w(IFF, VOID); there(a); get(v); w(STORES[s], 0, 0);
  w(ELSE); keepFlags(); get(a); get(v); c4(why | (log2(s) << 12)); call(STORE); w(END);
}
/** 16 bytes. in two halves if we don't know where they are */
function load16(mem) {
  const a = local8();
  address(mem); set(a); known(a, 16, false);
  w(IFF, V128); there(a); simd(LOAD16, 0, 0);
  w(ELSE); loadFrom(a, 8); simd(SPLAT8); get(a); c8(8); w(ADD8); set(a); loadFrom(a, 8); simd(PUT_HALF, 1); w(END);
}
/** the lower (0) or upper (1) half of an xmm register or all of it (2), to where local a says */
function storex(a, r, which) {
  const x = xmm(r), v = local8();
  known(a, which === 2 ? 16 : 8, true);
  w(IFF, VOID); there(a); get(x); if (which === 2) simd(STORE16, 0, 0); else simd(STORE_HALF, 0, 0, which);
  w(ELSE); get(x); simd(HALF, which & 1); set(v); storeTo(a, v, 8);
  if (which === 2) { get(x); simd(HALF, 1); set(v); get(a); c8(8); w(ADD8); set(a); storeTo(a, v, 8); }
  w(END);
}
/** the operand that can be a register or in memory */
function operand(s) { if (ins.mem) load(ins.mem, s); else getr(ins.rm, s); }
/** the same, changed by f. it gets a function that puts the old value on the stack, and leaves the new one there */
function change(s, f) {
  if (!ins.mem) { f(() => getr(ins.rm, s)); setr(ins.rm, s); return; }
  const a = local8(), v = local8();
  address(ins.mem); set(a);
  f(() => loadFrom(a, s, true)); set(v);
  storeTo(a, v, s);
}

// ---------- flags, from the result that set them ----------

const push = (x) => { if (typeof x === "number" && x >= 0) get(x); else c8(x.is); }; // a local or a constant
const ZERO = { is: 0 };
const from = (kind, s, more) => { flags = { kind, s, a: ZERO, b: ZERO, r: -1, c: -1, o: -1, ...more }; };
function result() {
  if (flags.r >= 0 || typeof flags.r === "object") push(flags.r);
  else { push(flags.a); push(flags.b); w(SUB8); cut(flags.s); }
}
const top1 = () => { c8(bits(flags.s) - 1); w(SHR8, WRAP); c4(1); w(AND); };
/** one flag as 0 or 1 */
function flag(f) {
  const { kind, s, a, b, r, c, o } = flags;
  if (kind === "bits") { get(r); const at = 31 - Math.clz32(f); if (at) { c4(at); w(SHR); } c4(1); w(AND); return; }
  switch (f) {
    case C:
      if (kind === "sub") { push(a); push(b); w(LTU8); }
      else if (kind === "add") { push(r); push(a); w(LTU8); }
      else if (c >= 0) get(c); else c4(0);
      break;
    case Z: if (kind === "sub") { push(a); push(b); w(EQ8); } else { result(); w(EQZ8); } break;
    case S: result(); top1(); break;
    case P: result(); c8(255); w(AND8, POPCNT8, WRAP); c4(1); w(AND, EQZ); break;
    case O:
      if (kind === "sub" || kind === "borrow") { push(a); push(b); w(XOR8); push(a); result(); w(XOR8, AND8); top1(); }
      else if (kind === "add" || kind === "carry") { push(a); push(r); w(XOR8); push(b); push(r); w(XOR8, AND8); top1(); }
      else if (kind === "inc") { push(r); c8(s === 8 ? -(2n ** 63n) : 2 ** (bits(s) - 1)); w(EQ8); }
      else if (kind === "dec") { push(r); c8(s === 8 ? 2n ** 63n - 1n : 2 ** (bits(s) - 1) - 1); w(EQ8); }
      else if (o >= 0) get(o); else c4(0);
      break;
    case A:
      if (kind === "sub" || kind === "borrow" || kind === "add" || kind === "carry") { push(a); push(b); w(XOR8); result(); w(XOR8); c8(4); w(SHR8, WRAP); c4(1); w(AND); }
      else if (kind === "inc" || kind === "dec") { push(r); c8(15); w(AND8); c8(kind === "inc" ? 0 : 15); w(EQ8); }
      else c4(0);
  }
}
/** leaves the flags in `which` on the stack, the way the processor has them */
function allFlags(which) {
  if (flags.kind === "memory") { call(FLAGS); return; }
  if (flags.kind === "bits") { get(flags.r); return; }
  let any = false;
  for (const [f, at] of [[C, 0], [P, 2], [A, 4], [Z, 6], [S, 7], [O, 11]]) {
    if (!(which & f)) continue;
    flag(f); if (at) { c4(at); w(SHL); }
    if (any) w(OR); any = true;
  }
  if (!any) c4(0);
}
function fetchFlags() { if (flags.kind === "memory") { const r = local4(); call(FLAGS); set(r); from("bits", 4, { r }); } }
const SAVED = { sub: 1, add: 5, logic: 9 };
/** for whoever comes next: not the flags, but what they come from */
function saveFlags() {
  const { kind, s, a, b, r } = flags;
  if (kind === "memory") return;
  if (SAVED[kind]) {
    save4(KIND, () => c4(SAVED[kind] + log2(s)));
    save8(LEFT, () => push(kind === "logic" ? r : a));
    if (kind !== "logic") save8(RIGHT, () => push(b));
  } else { save4(KIND, () => c4(0)); save8(LEFT, () => { allFlags(ALL); w(WIDEN); }); }
}
/** one of the 16 conditions as 0 or 1 */
function condition(code) {
  fetchFlags();
  const not = code & 1, { kind, s, a, b, r } = flags, pair = (op, signs) => { push(a); if (signs) sign(s); push(b); if (signs) sign(s); w(op); };
  if (kind === "sub") switch (code >> 1) {
    case 1: return pair(not ? GEU8 : LTU8);
    case 2: return pair(not ? NE8 : EQ8);
    case 3: return pair(not ? GTU8 : LEU8);
    case 6: return pair(not ? GES8 : LTS8, true);
    case 7: return pair(not ? GTS8 : LES8, true);
  }
  if (kind === "logic") switch (code >> 1) {
    case 4: case 6: push(r); sign(s); c8(0); w(not ? GES8 : LTS8); return;
    case 7: push(r); sign(s); c8(0); w(not ? GTS8 : LES8); return;
  }
  switch (code >> 1) {
    case 0: flag(O); break;
    case 1: flag(C); break;
    case 2: flag(Z); break;
    case 3: flag(C); flag(Z); w(OR); break;
    case 4: flag(S); break;
    case 5: flag(P); break;
    case 6: flag(S); flag(O); w(XOR); break;
    case 7: flag(Z); flag(S); flag(O); w(XOR, OR); break;
  }
  if (not) w(EQZ);
}
/** some flags change, but others that someone needs don't: put both together */
function mixFlags(which, need, make) {
  const was = local4(), r = local4();
  allFlags(need); set(was);
  make();
  allFlags(which); c4(which); w(AND); get(was); c4(ALL & ~which); w(AND, OR); set(r);
  from("bits", 4, { r });
}

// ---------- the instructions ----------

/** add or adc sbb and sub xor cmp. a and b put the operands on the stack */
function compute(o, s, a, b, need) {
  if (o === 2 || o === 3) { // with carry
    const c = local8(), x = local8(), y = local8(), r = local8();
    fetchFlags(); flag(C); w(WIDEN); set(c);
    a(); set(x); b(); set(y);
    get(x); get(y); w(o === 2 ? ADD8 : SUB8); get(c); w(o === 2 ? ADD8 : SUB8); cut(s); set(r);
    if (need) {
      const carry = local4();
      if (o === 2) { get(r); get(x); w(LTU8); get(r); get(x); w(EQ8); } else { get(x); get(y); w(LTU8); get(x); get(y); w(EQ8); }
      get(c); w(WRAP, AND, OR); set(carry);
      from(o === 2 ? "carry" : "borrow", s, { a: x, b: y, r, c: carry });
    }
    get(r); return;
  }
  if (o === 0 || o === 5 || o === 7) {
    if (!need) { a(); b(); if (o === 7) { w(0x1a, 0x1a); return; } w(o ? SUB8 : ADD8); cut(s); return; }
    const x = local8(), y = local8();
    a(); set(x); b(); set(y);
    if (o === 7) { from("sub", s, { a: x, b: y }); return; }
    const r = local8();
    get(x); get(y); w(o ? SUB8 : ADD8); cut(s); tee(r);
    from(o ? "sub" : "add", s, { a: x, b: y, r }); return;
  }
  a(); b(); w(o === 1 ? OR8 : o === 4 ? AND8 : XOR8);
  if (need) { const r = local8(); tee(r); from("logic", s, { r }); }
}

function shift(g, s, need) {
  const { op, imm } = ins, width = bits(s), mask = s === 8 ? 63 : 31;
  const byCL = op === 0xd2 || op === 0xd3, by = byCL ? -1 : (op < 0xd0 ? imm : 1) & mask;
  if (by === 0) { if (!ins.mem && s === 4) { getr(ins.rm, 4); setr(ins.rm, 4); } return; }
  const count = local8();
  if (byCL) { rd(1); c8(mask); w(AND8); set(count); }
  const amount = () => (byCL ? get(count) : c8(by));
  const x = local8(), r = local8();
  change(s, (old) => {
    old(); set(x);
    if (g < 2) { // rotate
      if (s === 8) { get(x); amount(); w(g ? ROTR8 : ROTL8); }
      else if (s === 4) { get(x); w(WRAP); amount(); w(WRAP, g ? 0x78 : 0x77, WIDEN); }
      else {
        const m = () => { amount(); c8(width - 1); w(AND8); };
        get(x); m(); w(g ? SHR8 : SHL8); get(x); c8(width); m(); w(SUB8, g ? SHL8 : SHR8, OR8); cut(s);
      }
    } else if (g === 7) { get(x); sign(s); amount(); w(SAR8); cut(s); }
    else { get(x); amount(); w(g === 5 ? SHR8 : SHL8); if (g !== 5) cut(s); }
    tee(r);
  });
  if (!need) return;
  const c = local4(), o = local4();
  const make = () => {
    // the last bit that fell out, and whether the sign changed
    if (g === 0) { get(r); w(WRAP); c4(1); w(AND); set(c); }
    else if (g === 1) { get(r); c8(width - 1); w(SHR8, WRAP); set(c); }
    else if (g === 5 || g === 7) { get(x); if (g === 7) sign(s); amount(); c8(1); w(SUB8, g === 7 ? SAR8 : SHR8, WRAP); c4(1); w(AND); set(c); }
    else if (s === 8) { get(x); c8(64); amount(); w(SUB8, SHR8, WRAP); c4(1); w(AND); set(c); }
    else { get(x); amount(); w(SHL8); c8(width); w(SHR8, WRAP); c4(1); w(AND); set(c); }
    if (g === 7) { c4(0); set(o); }
    else if (g === 5) { get(x); c8(width - 1); w(SHR8, WRAP); set(o); }
    else if (g === 1) { get(r); c8(width - 2); w(SHR8, WRAP); get(c); w(XOR); c4(1); w(AND); set(o); }
    else { get(r); c8(width - 1); w(SHR8, WRAP); get(c); w(XOR); c4(1); w(AND); set(o); }
    from("set", s, { r, c, o });
  };
  const which = g < 2 ? C | O : ALL;
  if (byCL) { // nothing changes if the count is 0
    const was = local4(), now = local4();
    fetchFlags(); allFlags(ALL); set(was);
    if (which !== ALL) mixFlags(which, ALL, make); else make();
    allFlags(ALL); get(was); get(count); c8(0); w(NE8, SELECT); set(now);
    from("bits", 4, { r: now });
  } else if (ins.live & ~which) mixFlags(which, ALL, make);
  else make();
}

function shiftDouble(left, byCL, need) {
  const { s, reg, imm } = ins, width = bits(s), mask = s === 8 ? 63 : 31;
  if (!byCL && !(imm & mask)) { if (!ins.mem && s === 4) { getr(ins.rm, 4); setr(ins.rm, 4); } return; }
  const count = local8(), x = local8(), y = local8(), r = local8();
  if (byCL) rd(1); else c8(imm);
  c8(mask); w(AND8); set(count);
  getr(reg, s); set(y);
  change(s, (old) => {
    old(); set(x);
    get(x); get(count); w(left ? SHL8 : SHR8);
    get(y); c8(width); get(count); w(SUB8, left ? SHR8 : SHL8, OR8); cut(s);
    get(x); get(count); c8(0); w(NE8, SELECT); tee(r);
  });
  if (!need) return;
  const make = () => {
    const c = local4(), o = local4();
    get(x); if (left) { c8(width); get(count); w(SUB8); } else { get(count); c8(1); w(SUB8); }
    w(SHR8, WRAP); c4(1); w(AND); set(c);
    get(x); get(r); w(XOR8); c8(width - 1); w(SHR8, WRAP); c4(1); w(AND); set(o);
    from("set", s, { r, c, o });
  };
  if (!byCL) return make();
  const was = local4(), now = local4();
  fetchFlags(); allFlags(ALL); set(was); make();
  allFlags(ALL); get(was); get(count); c8(0); w(NE8, SELECT); set(now);
  from("bits", 4, { r: now });
}

/** the upper 64 bits of the product of locals a and b, from four products of 32 bits. t and u are two more */
function upper(a, b, t, u) {
  const low = (x) => { get(x); cut(4); }, up = (x) => { get(x); c8(32); w(SHR8); };
  up(a); low(b); w(MUL8); low(a); low(b); w(MUL8); c8(32); w(SHR8, ADD8); set(t);
  low(a); up(b); w(MUL8); low(t); w(ADD8); set(u);
  up(a); up(b); w(MUL8); up(t); w(ADD8); up(u); w(ADD8);
}

/** a product that may not fit. pushes it, and sets carry and overflow if it didn't */
function multiply(s, a, b, need) {
  const x = local8(), y = local8(), r = local8();
  a(); sign(s); set(x); b(); sign(s); set(y);
  get(x); get(y); w(MUL8); cut(s); tee(r);
  if (!need) return;
  const c = local4();
  if (s === 8) { get(x); get(y); call(HIGH_S); get(r); c8(63); w(SAR8, NE8); }
  else { get(x); get(y); w(MUL8); get(r); sign(s); w(NE8); }
  set(c); from("set", s, { r, c, o: c });
}

function raise(vector, byProgram = 0) { keepFlags(); c4(RAISE | (vector << 8) | (byProgram << 16)); c4(why | (ins.len << 20)); call(SYS); }

function group3(s, need) {
  const { g, imm } = ins;
  if (g < 2) { const r = local8(); operand(s); c8(unsign(imm, s)); w(AND8); set(r); if (need) from("logic", s, { r }); return; }
  if (g === 2) return change(s, (old) => { old(); c8(-1); w(XOR8); cut(s); });
  if (g === 3) {
    const b = local8(), r = local8();
    change(s, (old) => { old(); set(b); c8(0); get(b); w(SUB8); cut(s); tee(r); });
    if (need) from("sub", s, { a: ZERO, b, r });
    return;
  }
  const y = local8(), low = local8(), high = local8();
  operand(s); set(y);
  if (g < 6) { // multiply
    const c = local4();
    if (g === 5) { get(y); sign(s); set(y); }
    const x = local8(); getr(0, s); if (g === 5) sign(s); set(x);
    get(x); get(y); w(MUL8); set(low);
    if (s === 8) { if (g === 5) { get(x); get(y); call(HIGH_S); } else upper(x, y, local8(), local8()); set(high); get(low); wr(0); get(high); wr(2); }
    else if (s === 1) { get(low); cut(2); setr(0, 2); }
    else { get(low); c8(bits(s)); w(SHR8); cut(s); set(high); get(low); cut(s); setr(0, s); get(high); setr(2, s); }
    if (!need) return;
    if (g === 4) { if (s === 8) get(high); else { get(low); c8(bits(s)); w(SHR8); } c8(0); w(NE8); }
    else { if (s === 8) { get(high); get(low); c8(63); w(SAR8); } else { get(low); get(low); sign(s); } w(NE8); }
    set(c);
    const r = local8(); get(low); cut(s); set(r);
    from("set", s, { r, c, o: c });
    return;
  }
  // divide. the number has twice the size of the divisor
  get(y); w(EQZ8, IFF, VOID); raise(0); w(END);
  const x = local8(), q = local8(), rest = local8(), neg = g === 7;
  if (s === 8) {
    const top = local8();
    rd(0); set(x); rd(2); set(top);
    // is the upper half only the sign? it nearly always is
    get(top); if (neg) { get(x); c8(63); w(SAR8); } else c8(0);
    w(EQ8); if (neg) { get(y); c8(-1); w(NE8, AND); }
    w(IFF, VOID);
    get(x); get(y); w(neg ? DIVS8 : DIVU8); set(q); get(x); get(y); w(neg ? REMS8 : REMU8); set(rest);
    w(ELSE);
    keepFlags(); save8(VALUE, () => get(y)); c4(DIVIDE | (neg ? 256 : 0)); c4(why); call(SYS); load8(ADDR); set(q); load8(VALUE); set(rest);
    w(END);
    get(q); wr(0); get(rest); wr(2);
    return;
  }
  if (s === 1) getr(0, 2); else { getr(2, s); c8(bits(s)); w(SHL8); getr(0, s); w(OR8); }
  if (neg) { sign(s * 2); set(x); get(y); sign(s); set(y); } else set(x);
  if (neg) { get(y); c8(-1); w(EQ8); get(x); c8(-(2n ** 63n)); w(EQ8, AND, IFF, VOID); raise(0); w(END); }
  get(x); get(y); w(neg ? DIVS8 : DIVU8); set(q); get(x); get(y); w(neg ? REMS8 : REMU8); set(rest);
  get(q); get(q); if (neg) sign(s); else cut(s); w(NE8, IFF, VOID); raise(0); w(END);
  get(q); cut(s);
  if (s === 1) { get(rest); cut(1); c8(8); w(SHL8, OR8); setr(0, 2); } else { setr(0, s); get(rest); cut(s); setr(2, s); }
}

function bitTest(o, index, need) { // 0 only looks, 1 sets, 2 clears, 3 flips
  const { s, mem } = ins, x = local8(), i = local8(), c = local4();
  index(); set(i);
  const one = () => { c8(1); get(i); c8(bits(s) - 1); w(AND8, SHL8); };
  const flip = () => { get(x); one(); if (o === 2) { c8(-1); w(XOR8); } w([0, OR8, AND8, XOR8][o]); cut(s); };
  if (mem) {
    const a = local8(), v = local8();
    address(mem); get(i); if (s < 8) sign(s); c8(log2(s) + 3); w(SAR8); c8(log2(s)); w(SHL8, ADD8); set(a);
    loadFrom(a, s, o > 0); set(x);
    if (o) { flip(); set(v); storeTo(a, v, s); }
  } else { getr(ins.rm, s); set(x); if (o) { flip(); setr(ins.rm, s); } }
  if (!need) return;
  const make = () => { get(x); get(i); c8(bits(s) - 1); w(AND8, SHR8, WRAP); c4(1); w(AND); set(c); from("set", s, { c, r: ZERO }); };
  if (ins.live & ~C) { fetchFlags(); mixFlags(C, ALL, make); } else make();
}

function pushValue(value) {
  const v = local8(), a = local8();
  value(); set(v);
  rd(4); c8(8); w(SUB8); set(a);
  storeTo(a, v, 8);
  get(a); wr(4);
}
/** leaves the value on the stack of WebAssembly */
function popValue(extra = 0) {
  const a = local8(), v = local8();
  rd(4); set(a); loadFrom(a, 8); set(v);
  get(a); c8(8 + extra); w(ADD8); wr(4);
  get(v);
}

const unsign = (v, s) => (s === 8 ? v : s === 4 ? v >>> 0 : v & (s === 2 ? 0xffff : 0xff));

// what js does. the low byte says what, the rest is for it to know
const RAISE = 0, DIVIDE = 1, IN = 2, OUT = 3, HALT = 4, CPUID = 5, RDMSR = 6, WRMSR = 7, RDTSC = 8, LGDT = 9, LIDT = 10, LTR = 11, INVLPG = 12,
  GETCR = 13, SETCR = 14, IRET = 15, RETF = 16, SYSCALL = 17, FXSAVE = 18, FXRSTOR = 19, RANDOM = 20, GETSEG = 21, SETSEG = 22, STRING = 23, POPF = 24, GETMXCSR = 25, SETMXCSR = 26, SWAPGS = 27;
function sys(what, more = 0, keep = false) {
  keepFlags(); c4(what | (more << 8)); c4(why | (ins.len << 20)); call(SYS);
  if (!keep) { have = 0; short = 0; havex = 0; }
}
const withAddress = (what) => { save8(ADDR, () => address(ins.mem)); sys(what); };

/** floating point with one 64-bit number (sd) or two at once (pd). single precision isn't there */
function float(op) {
  const { rep, small, reg, rm, mem, s, imm } = ins, one = rep === 0xf2, two = !rep && small;
  const number = () => { if (mem) load(mem, 8, FLOAT); else { getx(rm); simd(NUMBER, 0); } }; // the lower number of the other operand
  const pair = () => { if (mem) load16(mem); else getx(rm); }; // both of them
  const either = () => { if (mem && one) { address(mem); set(AT); find(AT, 8, false); simd(LOAD_LOWER, 0, 0); } else pair(); }; // what this instruction needs
  const place = () => { const a = local8(); address(mem); set(a); return a; };
  const lower = (f) => { getx(reg); f(); simd(PUT_NUMBER, 0); setx(reg); }; // only that one changes
  const zeros = () => simd(ZEROS, ...new Array(16).fill(0));
  switch (op) {
    case 0x110: case 0x111: case 0x128: case 0x129: { // moves
      if (rep === 0xf3 || (rep && op > 0x111)) return false;
      const to = op & 1;
      if (mem) { if (to) storex(place(), reg, one ? 0 : 2); else { either(); setx(reg); } return true; }
      const [d, e] = to ? [rm, reg] : [reg, rm];
      if (one) { getx(d); getx(e); simd(NUMBER, 0); simd(PUT_NUMBER, 0); } else getx(e);
      setx(d); return true;
    }
    case 0x112: case 0x113: case 0x116: case 0x117: { // moves of one half
      if (rep) return false;
      const half = op & 4 ? 1 : 0;
      if (mem && op & 1) storex(place(), reg, half);
      else if (mem) { address(mem); set(AT); find(AT, 8, false); getx(reg); simd(LOAD_HALF, 0, 0, half); setx(reg); }
      else if (small || op & 1) return false;
      else { getx(reg); getx(rm); if (half) halves(0, 2); else halves(3, 1); setx(reg); }
      return true;
    }
    case 0x16e: if (!two) return false; { const v = local8(); operand(s === 8 ? 8 : 4); set(v); zeros(); get(v); simd(PUT_HALF, 0); setx(reg); } return true;
    case 0x17e:
      if (rep === 0xf3) { if (mem) { address(mem); set(AT); find(AT, 8, false); simd(LOAD_LOWER, 0, 0); } else { getx(rm); zeros(); halves(0, 2); } setx(reg); return true; }
      if (!two) return false;
      { const t = s === 8 ? 8 : 4; getx(reg); simd(HALF, 0); cut(t); if (mem) { const v = local8(); set(v); storeTo(place(), v, t); } else setr(rm, t); } return true;
    case 0x1d6: if (!two) return false; if (mem) storex(place(), reg, 0); else { getx(reg); zeros(); halves(0, 2); setx(rm); } return true;
    case 0x154: case 0x155: case 0x156: case 0x157: case 0x1ef: // and, and-not, or, xor on all 128 bits
      if (rep || (op === 0x1ef && !small)) return false;
      if ((op === 0x157 || op === 0x1ef) && !mem && reg === rm) zeros(); // the usual way to get zeros
      else if (op === 0x155) { pair(); getx(reg); simd(ANDNOT16); }
      else { getx(reg); pair(); simd(op === 0x154 ? AND16 : op === 0x156 ? OR16 : XOR16); }
      setx(reg); return true;
    case 0x114: case 0x115: if (!two) return false; getx(reg); pair(); if (op & 1) halves(1, 3); else halves(0, 2); setx(reg); return true;
    case 0x1c6: if (!two) return false; getx(reg); pair(); halves(imm & 1, 2 + ((imm >> 1) & 1)); setx(reg); return true;
    case 0x150: if (!two || mem) return false; getx(rm); simd(SIGNS); w(WIDEN); setr(reg, 4); return true;
    case 0x12a: if (!one) return false; { const v = local8(); operand(s); sign(s); set(v); lower(() => { get(v); w(0xb9); }); } return true;
    case 0x12c: if (!one) return false; { // cut to a whole number. what doesn't fit is the smallest one
      const v = localf(); number(); set(v);
      const limit = s === 8 ? 2 ** 63 : 2 ** 31;
      c8(s === 8 ? -(2n ** 63n) : 2 ** 31);
      get(v); w(0xfc, 6);
      get(v); f8(limit); w(0x63);
      if (s === 4) { get(v); f8(-limit - 1); w(0x64, AND); }
      w(EQZ, SELECT); cut(s); setr(reg, s);
    } return true;
    case 0x151: case 0x158: case 0x159: case 0x15c: case 0x15e: { // root, add, multiply, subtract, divide
      if (!one && !two) return false;
      const k = [0x151, 0x158, 0x159, 0x15c, 0x15e].indexOf(op);
      if (one) lower(() => { if (k) { getx(reg); simd(NUMBER, 0); } number(); w([0x9f, 0xa0, 0xa2, 0xa1, 0xa3][k]); });
      else { if (k) getx(reg); pair(); simd([0xef, 0xf0, 0xf2, 0xf1, 0xf3][k]); setx(reg); }
      return true;
    }
    case 0x15d: case 0x15f: // the smaller, the larger. the other operand if they are equal or one isn't a number
      if (!one && !two) return false;
      either(); getx(reg); simd(op === 0x15d ? 0xf6 : 0xf7); if (one) { getx(reg); halves(0, 3); }
      setx(reg); return true;
    case 0x1c2: { // compare: all ones or all zeros
      if ((!one && !two) || imm < 0 || imm > 7) return false;
      const compare = (o) => { getx(reg); either(); simd(o); };
      if ((imm & 3) !== 3) { compare([0x47, 0x49, 0x4b][imm & 3]); if (imm & 4) simd(NOT16); }
      else { // are both numbers? only then they are equal to themselves
        const v = (xmms[16] ??= types.push(V128) + FIRST_FREE - 1);
        either(); set(v); get(v); get(v); simd(0x47); getx(reg); getx(reg); simd(0x47); simd(AND16); if (imm === 3) simd(NOT16);
      }
      if (one) { getx(reg); halves(0, 3); }
      setx(reg); return true;
    }
    case 0x12e: case 0x12f: { // compare into the flags
      if (!two) return false;
      const a = localf(), b = localf(), r = local4(); number(); set(b); getx(reg); simd(NUMBER, 0); set(a);
      get(a); get(a); w(0x62); get(b); get(b); w(0x62, OR); set(r); // is one of them not a number?
      get(a); get(b); w(0x63); get(r); w(OR); get(a); get(b); w(0x61); get(r); w(OR); c4(6); w(SHL, OR); get(r); c4(2); w(SHL, OR); set(r);
      from("bits", 4, { r }); return true;
    }
  }
  return false;
}
const F8 = new Float64Array(1), F8_BYTES = new Uint8Array(F8.buffer);
const f8 = (v) => { F8[0] = v; w(0x44, ...F8_BYTES); };

/** everything that goes on with the next instruction. false: never heard of it */
function translate(i) {
  const { op, s, g, reg, rm, mem, imm, rep } = i, need = i.live & i.w;
  const E = () => operand(s), G = () => getr(reg, s), I = () => c8(unsign(imm, s));
  if (op < 0x40) {
    const o = op >> 3, f = op & 7;
    if (f > 5) return false;
    if (f < 4 && !mem && reg === rm && s >= 4 && (o === 5 || o === 6)) { // the usual way to get a zero
      c8(0); setr(rm, s); if (need) from("logic", s, { r: ZERO });
    } else if (f < 2 && o !== 7) change(s, (old) => compute(o, s, old, G, need));
    else if (f < 2) compute(7, s, E, G, need);
    else { compute(o, s, f < 4 ? G : () => getr(0, s), f < 4 ? E : I, need); if (o !== 7) setr(f < 4 ? reg : 0, s); }
    return true;
  }
  if (op >= 0x50 && op < 0x58) { pushValue(() => rd((op & 7) | ((i.rex & 1) << 3))); return true; }
  if (op < 0x60) { popValue(); wr((op & 7) | ((i.rex & 1) << 3)); return true; }
  if (op >= 0xb0 && op < 0xb8) { c8(imm & 0xff); setr((op & 7) | ((i.rex & 1) << 3), 1); return true; }
  if (op >= 0xb8 && op < 0xc0) { c8(unsign(imm, s)); setr((op & 7) | ((i.rex & 1) << 3), s); return true; }
  if (op >= 0x91 && op < 0x98) { const r = (op & 7) | ((i.rex & 1) << 3), v = local8(); getr(0, s); set(v); getr(r, s); setr(0, s); get(v); setr(r, s); return true; }
  if (op >= 0x140 && op < 0x150) { const v = local8(); E(); set(v); get(v); G(); condition(op & 15); w(SELECT); setr(reg, s); return true; }
  if (op >= 0x190 && op < 0x1a0) {
    condition(op & 15); w(WIDEN);
    if (!mem) setr(rm, 1); else { const v = local8(), a = local8(); set(v); address(mem); set(a); storeTo(a, v, 1); }
    return true;
  }
  if (op >= 0x1c8 && op < 0x1d0) { // other byte order
    const r = (op & 7) | ((i.rex & 1) << 3), v = local8();
    const swap = () => { w(WRAP); const t = local4(); tee(t); c4(8); w(0x77); c4(0xff00ff); w(AND); get(t); c4(24); w(0x77); c4(-16711936); w(AND, OR, WIDEN); };
    rd(r); set(v); get(v); swap();
    if (s === 8) { c8(32); w(SHL8); get(v); c8(32); w(SHR8); swap(); w(OR8); }
    setr(r, s === 8 ? 8 : 4); return true;
  }
  switch (op) {
    case 0x63: if (mem) load(mem, 4, SIGNED); else { getr(rm, 4); sign(4); } cut(s); setr(reg, s); return true;
    case 0x68: case 0x6a: pushValue(() => c8(imm)); return true;
    case 0x69: case 0x6b: multiply(s, E, I, need); setr(reg, s); return true;
    case 0x80: case 0x81: case 0x83: if (g === 7) compute(7, s, E, I, need); else change(s, (old) => compute(g, s, old, I, need)); return true;
    case 0x84: case 0x85: case 0xa8: case 0xa9: {
      const r = local8(); if (op < 0xa8) { E(); if (mem || reg !== rm) { G(); w(AND8); } } else { getr(0, s); I(); w(AND8); }
      set(r); if (need) from("logic", s, { r }); return true;
    }
    case 0x86: case 0x87: {
      const v = local8(), old = local8(); G(); set(v);
      if (mem) { const a = local8(); address(mem); set(a); loadFrom(a, s, true); set(old); storeTo(a, v, s); }
      else { E(); set(old); get(v); setr(rm, s); }
      get(old); setr(reg, s); return true;
    }
    case 0x88: case 0x89: if (!mem) { G(); setr(rm, s); } else { const v = local8(), a = local8(); G(); set(v); address(mem); set(a); storeTo(a, v, s); } return true;
    case 0x8a: case 0x8b: E(); setr(reg, s); return true;
    case 0x8c: if (mem) return false; sys(GETSEG, reg | (rm << 4)); return true;
    case 0x8e: if (user) return false; { const v = local8(); operand(2); set(v); save8(VALUE, () => get(v)); sys(SETSEG, reg); } return true;
    case 0x8d: if (!mem) return false; address({ ...mem, seg: 0 }); cut(s); setr(reg, s); return true;
    case 0x90: if (i.rex & 1) { const v = local8(); getr(0, s); set(v); getr(8, s); setr(0, s); get(v); setr(8, s); } return true; // also pause
    case 0x98: getr(0, s / 2); sign(s / 2); cut(s); setr(0, s); return true;
    case 0x99: getr(0, s); sign(s); c8(63); w(SAR8); cut(s); setr(2, s); return true;
    case 0x9c: { const v = local8(); allFlags(ALL); load4(OTHER); w(OR); c4(2); w(OR, WIDEN); set(v); pushValue(() => get(v)); } return true;
    case 0x9d: { const v = local8(); popValue(); set(v); save8(VALUE, () => get(v)); sys(POPF); flags = { kind: "memory" }; } return true;
    case 0xa4: case 0xa5: case 0xaa: case 0xab:
      if (rep) { keepFlags(); c4(log2(s)); c4(why); c4(tlb); call(op < 0xa6 ? MOVS : STOS); have &= ~0b11000010; short &= ~0b11000010; } else sys(STRING, op | (log2(s) << 8));
      return true;
    case 0x6c: case 0x6d: case 0x6e: case 0x6f: if (user) return false; sys(STRING, op | (log2(s) << 8) | (rep ? 1 << 12 : 0)); return true;
    case 0xc0: case 0xc1: case 0xd0: case 0xd1: case 0xd2: case 0xd3: if (g === 2 || g === 3) return false; shift(g, s, need); return true;
    case 0xc6: case 0xc7: if (g) return false; if (!mem) { I(); setr(rm, s); } else { const v = local8(), a = local8(); I(); set(v); address(mem); set(a); storeTo(a, v, s); } return true;
    case 0xc9: { const a = local8(), v = local8(); rd(5); set(a); loadFrom(a, 8); set(v); get(a); c8(8); w(ADD8); wr(4); get(v); wr(5); } return true;
    case 0xe4: case 0xe5: case 0xe6: case 0xe7: case 0xec: case 0xed: case 0xee: case 0xef: {
      if (user) return false;
      const port = op < 0xe8; sys(op & 2 ? OUT : IN, (port ? imm & 0xff : 0) | (port ? 1 << 8 : 0) | (log2(s) << 9)); return true;
    }
    case 0xf5: case 0xf8: case 0xf9: if (need) {
      const c = local4(), make = () => { if (op === 0xf5) { flag(C); w(EQZ); } else c4(op & 1); set(c); from("set", 4, { c, r: ZERO }); };
      if (op === 0xf5 || i.live & ~C) fetchFlags();
      if (i.live & ~C) { const was = local4(), r = local4(); allFlags(ALL); set(was); make(); get(was); c4(ALL & ~C); w(AND); get(c); w(OR); set(r); from("bits", 4, { r }); } else make();
    } return true;
    case 0xf6: case 0xf7: group3(s, need); return true;
    case 0xfa: if (user) return false; save4(OTHER, () => { load4(OTHER); c4(~IF); w(AND); }); return true;
    case 0xfb: if (user) return false;
      save4(OTHER, () => { load4(OTHER); c4(IF); w(OR); });
      load4(PENDING); w(IFF, VOID); save4(ATTENTION, () => c4(1)); w(END); return true;
    case 0xfc: save4(OTHER, () => { load4(OTHER); c4(~DF); w(AND); }); return true;
    case 0xfd: save4(OTHER, () => { load4(OTHER); c4(DF); w(OR); }); return true;
    case 0xfe: case 0xff:
      if (g === 6 && op === 0xff) { pushValue(() => operand(8)); return true; }
      if (g > 1) return false;
      {
        const r = local8(); let c = -1;
        if (need && i.live & C) { fetchFlags(); c = local4(); flag(C); set(c); }
        change(s, (old) => { old(); c8(1); w(g ? SUB8 : ADD8); cut(s); tee(r); });
        if (need) from(g ? "dec" : "inc", s, { r, c });
      }
      return true;
    case 0x100: if (g !== 3 || user) return false; { const v = local8(); operand(2); set(v); save8(VALUE, () => get(v)); sys(LTR); } return true;
    case 0x101:
      if (user) return false;
      if (!mem) { if (g === 7 && (rm & 7) === 0) { sys(SWAPGS); return true; } return false; }
      if (g === 2) withAddress(LGDT); else if (g === 3) withAddress(LIDT); else if (g === 7) withAddress(INVLPG); else return false;
      return true;
    case 0x106: if (user) return false; return true; // clts
    case 0x10d: case 0x118: case 0x119: case 0x11a: case 0x11b: case 0x11c: case 0x11d: case 0x11e: case 0x11f: return true; // hints and long nops
    case 0x120: if (user) return false; sys(GETCR, reg | (rm << 4)); return true;
    case 0x122: if (user) return false; sys(SETCR, reg | (rm << 4)); return true;
    case 0x130: if (user) return false; sys(WRMSR); return true;
    case 0x131: sys(RDTSC); return true;
    case 0x132: if (user) return false; sys(RDMSR); return true;
    case 0x1a2: sys(CPUID); return true;
    case 0x1a3: case 0x1ab: case 0x1b3: case 0x1bb: bitTest((op >> 3) & 3, G, need); return true;
    case 0x1ba: if (g < 4) return false; bitTest(g & 3, () => c8(imm & (bits(s) - 1)), need); return true;
    case 0x1a4: case 0x1a5: case 0x1ac: case 0x1ad: if (s === 2) return false; shiftDouble(op < 0x1a8, op & 1, need); return true;
    case 0x1ae:
      if (!mem) return g > 4; // fences
      if (g === 0) withAddress(FXSAVE); else if (g === 1) withAddress(FXRSTOR);
      else if (g === 2) { const v = local8(); load(mem, 4); set(v); save8(VALUE, () => get(v)); sys(SETMXCSR); }
      else if (g === 3) { const v = local8(), a = local8(); sys(GETMXCSR); load8(VALUE); set(v); address(mem); set(a); storeTo(a, v, 4); }
      else return g === 7; // clflush
      return true;
    case 0x1af: multiply(s, G, E, need); setr(reg, s); return true;
    case 0x1b0: case 0x1b1: { // compare and exchange
      const v = local8(), a = local8(), old = local8(), acc = local8(); G(); set(v); getr(0, s); set(acc);
      if (mem) { address(mem); set(a); loadFrom(a, s, true); set(old); } else { E(); set(old); }
      get(v); get(old); get(acc); get(old); w(EQ8, SELECT);
      if (mem) { set(v); storeTo(a, v, s); } else setr(rm, s);
      // the accumulator stays as it is if they were equal
      const all = local8(); rd(0); set(all); const was = short;
      get(acc); get(old); w(EQ8, IFF, I64); get(all); w(ELSE); get(old); if (s < 4) { get(all); c8(s === 1 ? -256 : -65536); w(AND8, OR8); } w(END); wr(0); short = was & short;
      if (need) from("sub", s, { a: acc, b: old }); return true;
    }
    case 0x1b6: case 0x1b7: case 0x1be: case 0x1bf: {
      const t = op & 1 ? 2 : 1, signs = op > 0x1b7;
      if (mem) load(mem, t, signs ? SIGNED : LOADS); else { getr(rm, t); if (signs) sign(t); }
      if (signs) cut(s); setr(reg, s); return true;
    }
    case 0x1bc: case 0x1bd: { // the first or last bit that is set
      const x = local8(), last = op === 0x1bd; E(); set(x);
      if (rep === 0xf3) {
        const r = local8(), c = local4();
        get(x); if (last) { w(CLZ8); c8(64 - bits(s)); w(SUB8); } else { w(CTZ8); c8(bits(s)); get(x); c8(0); w(NE8, SELECT); }
        tee(r); setr(reg, s);
        if (need) { get(x); w(EQZ8); set(c); from("set", s, { r, c }); }
      } else {
        // the register keeps its value if there is none
        if (last) { c8(63); get(x); w(CLZ8, SUB8); } else { get(x); w(CTZ8); }
        if (s === 4) { rd(reg); get(x); c8(0); w(NE8, SELECT); wr(reg); } else { getr(reg, s); get(x); c8(0); w(NE8, SELECT); setr(reg, s); }
        if (need) from("logic", s, { r: x });
      }
      return true;
    }
    case 0x1c0: case 0x1c1: { // exchange and add
      const x = local8(), y = local8(), r = local8(); G(); set(y);
      const old = () => { get(x); get(y); w(ADD8); cut(s); tee(r); };
      if (mem) { const a = local8(); address(mem); set(a); loadFrom(a, s, true); set(x); old(); w(0x1a); storeTo(a, r, s); get(x); setr(reg, s); }
      else { E(); set(x); get(x); setr(reg, s); old(); setr(rm, s); }
      if (need) from("add", s, { a: x, b: y, r }); return true;
    }
    case 0x1c7: if (mem || (g !== 6 && g !== 7)) return false; sys(RANDOM, rm | (log2(s) << 4)); flags = { kind: "memory" }; return true;
  }
  return float(op);
}

// ---------- pieces of code ----------

const MOST = 400; // instructions per piece

/**
 * Translates the code around `start`, as far as it stays in the same page. Returns the module and where in the
 * page its blocks start. `fetch(at)` decodes the instruction at that place, `slot` is its place in the table.
 */
function piece(start, page, fetch, slot, only) {
  // follow all ways through the code, to see what belongs together and where jumps go
  const code = new Map(), heads = new Set([start]), todo = [start];
  while (todo.length && code.size < MOST) {
    let at = todo.shift();
    if (code.has(at)) continue;
    while (at < 4096) {
      if (code.has(at)) { heads.add(at); break; }
      const i = fetch(at);
      if (!i) break; // it ends in the next page
      code.set(at, i);
      const to = i.to - page;
      if (i.to !== 0 && to >= 0 && to < 4096 && !only) { heads.add(to); todo.push(to); }
      if (i.op === 0xe8 || (i.op === 0xff && i.g === 2)) { const back = i.next - page; if (back < 4096 && !only) { heads.add(back); todo.push(back); } }
      if (i.last || only) break;
      at += i.len;
    }
  }
  const starts = [...heads].filter((at) => code.has(at)).sort((a, b) => a - b), number = new Map(starts.map((at, k) => [at, k]));
  const blocks = starts.map((at) => {
    const list = [];
    for (let i; (i = code.get(at)); ) { list.push(i); at += i.len; if (i.last || number.has(at) || only) break; }
    return { list, need: 0 };
  });
  // which flags does each block want from the one before? go backwards until nothing changes
  const wants = (to) => { const k = number.get(to - page); return k === undefined ? ALL : blocks[k].need; };
  for (let again = true; again; ) {
    again = false;
    for (let k = blocks.length - 1; k >= 0; k--) {
      const { list } = blocks[k];
      let live = 0;
      for (let j = list.length - 1; j >= 0; j--) {
        const i = list[j];
        if (j === list.length - 1) live = after(i, wants);
        else if (i.to !== 0) live |= wants(i.to);
        i.live = live;
        live = i.before = (live & ~i.k) | i.r;
      }
      if (blocks[k].need !== live) { blocks[k].need = live; again = true; }
    }
  }
  // the blocks one after the other, inside of as many labels: jumping forward is leaving one of them,
  // jumping back goes through the loop around it all
  n = 0; types = []; xmms = []; free4 = []; free8 = []; freef = []; used4 = []; used8 = []; usedf = [];
  save4Budget();
  w(LOOP, VOID);
  for (let k = 0; k < blocks.length; k++) w(BLOCK, VOID);
  get(0); w(BR_TABLE); unsigned(blocks.length); for (let k = 0; k <= blocks.length; k++) unsigned(Math.min(k, blocks.length - 1));
  for (let k = 0; k < blocks.length; k++) {
    w(END);
    have = 0; short = 0; havex = 0; flags = { kind: "memory" };
    let count = 0;
    const { list } = blocks[k];
    const spend = () => { get(LEFTOVER); c4(count); w(SUB, 0x21, LEFTOVER); };
    const leave = (push) => { spend(); save4(BUDGET, () => get(LEFTOVER)); push(); w(RETURN); };
    const go = (to, deep) => { // to a known address. `deep`: how many labels are around us here
      const t = number.get(to - page);
      if (t === undefined) return leave(() => c8(to));
      if (t > k) { spend(); w(BR); unsigned(t - k - 1 + deep); return; }
      spend(); get(LEFTOVER); c4(0); w(LT, IFF, VOID); save4(BUDGET, () => get(LEFTOVER)); c8(to); w(RETURN, END);
      c4(t); set(0); w(BR); unsigned(blocks.length - 1 - k + deep);
    };
    for (const i of list) {
      if (out.length - n < 16384) { const more = new Uint8Array(out.length * 2); more.set(out); out = more; }
      ins = i; count++; freeAll();
      why = i.pc - page;
      const { op } = i, end = i === list[list.length - 1];
      if (op >= 0x70 && op < 0x80 || op >= 0x180 && op < 0x190) {
        condition(op & 15); w(IFF, VOID);
        if (wants(i.to)) saveFlags();
        go(i.to, 1); w(END);
      } else if (op >= 0xe0 && op < 0xe4) {
        if (op !== 0xe3) { count--; unknown(i); break; }
        rd(1); w(EQZ8, IFF, VOID); if (wants(i.to)) saveFlags(); go(i.to, 1); w(END);
      } else if (i.last) {
        if (i.live | i.before) saveFlags();
        jump(i, go, leave);
        break;
      } else if (!translate(i)) { unknown(i); w(0x00); break; }
      if (end) { if (wants(i.next)) saveFlags(); const t = number.get(i.next - page); if (t === k + 1) spend(); else go(i.next, 0); }
    }
  }
  w(END, 0x00, END);
  return finish(slot, starts);
}
const save4Budget = () => { load4(BUDGET); set(LEFTOVER); };
const unknown = (i) => { raise(i.op === 0x10b ? 6 : user && PRIVILEGED.has(i.op) ? 13 : 6); };
const PRIVILEGED = new Set([0x6c, 0x6d, 0x6e, 0x6f, 0xe4, 0xe5, 0xe6, 0xe7, 0xec, 0xed, 0xee, 0xef, 0xf4, 0xfa, 0xfb, 0x8e, 0x100, 0x101, 0x106, 0x120, 0x122, 0x130, 0x132]);

/** which flags matter after the last instruction of a block */
function after(i, wants) {
  switch (i.op) {
    // a function neither gets anything in the flags nor returns anything in them
    case 0xe8: case 0xc2: case 0xc3: return 0;
    case 0xff: return i.g === 2 ? 0 : ALL;
    case 0xe9: case 0xeb: return wants(i.to);
    default: return wants(i.next) | (i.to !== 0 ? wants(i.to) : 0);
  }
}

/** instructions that don't go on with the next one */
function jump(i, go, leave) {
  const { op, g } = i, next = () => load8(ADDR);
  const away = (what, more) => { sys(what, more); leave(next); }; // js knows where to
  switch (op) {
    case 0xe8: pushValue(() => c8(i.next)); return go(i.to, 0);
    case 0xe9: case 0xeb: return go(i.to, 0);
    case 0xc2: case 0xc3: { const t = local8(); popValue(op === 0xc2 ? i.imm : 0); set(t); return leave(() => get(t)); }
    case 0xff: if (g === 2 || g === 4) {
      const t = local8(); operand(8); set(t);
      if (g === 2) pushValue(() => c8(i.next));
      return leave(() => get(t));
    } break;
    case 0xcc: raise(3, 1); w(0x00); return;
    case 0xcd: raise(i.imm & 0xff, 1); w(0x00); return;
    case 0x105: return away(SYSCALL);
    case 0xcf: if (!user) return away(IRET); break;
    case 0xcb: if (!user) return away(RETF); break;
    case 0xf4: if (!user) { sys(HALT); return leave(() => c8(i.next)); } break;
    case 0x101: case 0x122: if (!user) { translate(i); return leave(() => c8(i.next)); } break;
  }
  unknown(i); w(0x00);
}

/** puts the parts of the module together */
function finish(slot, starts) {
  const locals = [], runs = [[16 + 1, I64], [2, I32]];
  for (const t of types) { const l = runs[runs.length - 1]; if (l[1] === t) l[0]++; else runs.push([1, t]); }
  locals.push(...leb(runs.length)); for (const [c, t] of runs) locals.push(...leb(c), t);
  const index = []; { const keep = n; n += 8; const at = n; c4(slot); w(END); index.push(...out.subarray(at, n)); n = keep; }
  const table = section(9, [1, 0, ...index, 1, IMPORTED]), size = leb(locals.length + n), whole = leb(1 + size.length + locals.length + n);
  const head = [...table, 10, ...whole, 1, ...size, ...locals], bytes = new Uint8Array(PREFIX.length + head.length + n);
  bytes.set(PREFIX); bytes.set(head, PREFIX.length); bytes.set(out.subarray(0, n), PREFIX.length + head.length);
  return { bytes, starts };
}

// ---------- the parts that are the same for every program, also in WebAssembly ----------

function core() {
  const bodies = [], body = (locals, f) => {
    n = 0; f(); w(END);
    const l = [locals.length, ...locals.flatMap(([c, t]) => [c, t])];
    bodies.push([...leb(l.length + n), ...l, ...out.subarray(0, n)]);
  };
  // imported: load, store, sys. then these
  const JS_LOAD = 0, JS_STORE = 1, JS_SYS = 2, OWN_LOAD = 3;
  // load(address, why)
  body([], () => { save8(ADDR, () => get(0)); save4(WHY, () => get(1)); call(JS_LOAD); });
  // store(address, value, why)
  body([], () => { save8(ADDR, () => get(0)); save8(VALUE, () => get(1)); save4(WHY, () => get(2)); call(JS_STORE); });
  // flags(): works them out from what set them
  body([[1, I32], [3, I64]], () => {
    load4(KIND); tee(0); w(EQZ, IFF, VOID); load8(LEFT); w(WRAP, RETURN, END);
    for (const [kind, first] of Object.entries(SAVED)) for (const s of [1, 2, 4, 8]) {
      get(0); c4(first + log2(s)); w(0x46, IFF, VOID);
      load8(LEFT); set(1); load8(RIGHT); set(2);
      if (kind === "add") { get(1); get(2); w(ADD8); cut(s); set(3); } else if (kind === "sub") { get(1); get(2); w(SUB8); cut(s); set(3); } else { get(1); set(3); }
      from(kind, s, { a: 1, b: 2, r: 3 }); allFlags(ALL); w(RETURN, END);
    }
    c4(0);
  });
  body([[2, I64]], () => { // the upper 64 bits of a signed product: of the unsigned one, minus the other for each negative
    upper(0, 1, 2, 3); get(0); c8(63); w(SAR8); get(1); w(AND8, SUB8); get(1); c8(63); w(SAR8); get(0); w(AND8, SUB8);
  });
  // rep movs and rep stos(size, why, tlb), as many bytes at once as both pages have
  const strings = (move) => body([[3, I64], [5, I32]], () => {
    const [size, reason, base, left, from1, to1, k, hs, hd, e, i] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const place = (a, write) => {
      get(a); c8(7); w(SHR8, WRAP); c4((TLB_ENTRIES - 1) << 5); w(AND); get(base); w(ADD); tee(e);
      w(0x29, 3); unsigned(write ? 8 : 0); get(a); c8(-4096); w(AND8, EQ8, IFF, I32);
      get(a); w(WRAP); get(e); w(0x28, 2); unsigned(16); w(ADD);
      w(ELSE); get(a); get(reason); if (write) { c4(1 << 16); w(OR); } call(OWN_LOAD); w(END);
    };
    const slowly = () => { c4(STRING | ((move ? 0xa4 : 0xaa) << 8) | (1 << 20)); get(size); c4(16); w(SHL, OR); get(reason); call(JS_SYS); w(BR, 1); };
    w(LOOP, VOID);
    load8(8); tee(left); w(EQZ8, IFF, VOID, RETURN, END);
    load8(48); set(from1); load8(56); set(to1);
    // backwards, or a size that hardly anybody uses
    load4(OTHER); c4(DF); w(AND); get(size); c4(3); w(0x70); w(OR, IFF, VOID); slowly(); w(END);
    // how much until one of the pages ends?
    c4(4096); get(to1); w(WRAP); c4(4095); w(AND, SUB); set(k);
    if (move) { c4(4096); get(from1); w(WRAP); c4(4095); w(AND, SUB); tee(i); get(k); get(i); get(k); w(LTU, SELECT); set(k); }
    get(k); get(size); w(SHR); set(k); // in pieces of that size
    get(left); get(k); w(WIDEN, LTU8, IFF, VOID); get(left); w(WRAP); set(k); w(END);
    get(k); w(EQZ, IFF, VOID); slowly(); w(END);
    if (move) { place(from1, false); set(hs); }
    place(to1, true); set(hd);
    if (move) { get(hs); c4(RAM); w(LTU); } else c4(0);
    get(hd); c4(RAM); w(LTU, OR, IFF, VOID); slowly(); w(END); // a device
    c4(0); set(i);
    if (move) {
      // a few, or onto itself: one by one. else all at once
      get(k); c4(12); w(LTU); get(hd); get(hs); w(SUB); get(k); get(size); w(SHL, LTU, OR, IFF, VOID);
      for (const [s, ld, st] of [[0, [0x2d, 0], [0x3a, 0]], [3, [0x29, 0], [0x37, 0]]]) {
        get(size); if (s === 0) w(EQZ); w(IFF, VOID, LOOP, VOID);
        get(hd); get(i); w(ADD); get(hs); get(i); w(ADD, ...ld, 0, ...st, 0);
        get(i); c4(1 << s); w(ADD); tee(i); get(k); get(size); w(SHL, LTU, BR_IF, 0, END, END);
      }
      w(ELSE); get(hd); get(hs); get(k); get(size); w(SHL, 0xfc, 10, 0, 0); w(END);
    } else {
      get(size); w(EQZ, IFF, VOID); get(hd); load4(0); c4(255); w(AND); get(k); w(0xfc, 11, 0);
      w(ELSE, LOOP, VOID); get(hd); get(i); w(ADD); load8(0); w(0x37, 0, 0); get(i); c4(8); w(ADD); tee(i); get(k); c4(3); w(SHL, LTU, BR_IF, 0, END, END);
    }
    const on = (r, l) => save8(r, () => { get(l); get(k); get(size); w(SHL, WIDEN, ADD8); });
    if (move) on(48, from1); on(56, to1);
    save8(8, () => { get(left); get(k); w(WIDEN, SUB8); });
    w(BR, 0, END);
  });
  strings(true); strings(false);
  // run(): from one piece to the next, until the budget is used up (0) or there is no translation (1)
  body([[1, I64], [1, I32]], () => {
    const [pc, e] = [0, 1];
    load8(RIP); set(pc);
    w(LOOP, VOID);
    get(pc); w(WRAP); get(pc); w(WRAP); c4(13); w(SHR, XOR); c4(JUMP_ENTRIES - 1); w(AND); c4(4); w(SHL); load4(LEVEL); w(ADD); set(e);
    save8(RIP, () => get(pc));
    get(e); w(0x29, 3, 0); get(pc); w(NE8, IFF, VOID); c4(1); w(RETURN, END);
    get(e); w(0x28, 2, 8); get(e); w(0x28, 2, 12); w(0x11, 0, 0); set(pc);
    load4(BUDGET); c4(0); w(LT); load4(ATTENTION); w(OR, EQZ, BR_IF, 0);
    save8(RIP, () => get(pc));
    w(END); c4(0);
  });
  const kinds = [1, 2, 3, 4, 7, 7, 3], names = ["load", "store", "flags", "highs", "movs", "stos", "run"];
  return new Uint8Array([...MAGIC, ...TYPE_SECTION, ...imports([["jsload", 3], ["jsstore", 6], ["sys", 5]]),
    ...section(3, [kinds.length, ...kinds]),
    ...section(7, [names.length, ...names.flatMap((s, k) => [...name(s), 0, k + 3])]),
    ...section(10, [bodies.length, ...bodies.flat()])]);
}

// ---------- the processor ----------

const FAULT = { vector: 0, code: 0 }; // thrown, right through the WebAssembly that is running
function fault(vector, code) { FAULT.vector = vector; FAULT.code = code; throw FAULT; }
const NOT_NESTED = new Set([0, 10, 11, 12, 13, 14]);
const VENDOR = "XelXenTabCPU", BRAND = "x86-64 in a browser tab";

export class Processor {
  /**
   * bus: what is connected to it. read(address, size), write(address, size, value) for memory that isn't there,
   * in(port, size), out(port, size, value), readRegister(number), writeRegister(number, low, high) for the msrs,
   * clocks() for rdtsc, next() the number of the interrupt that waits or -1, random() 32 bits.
   */
  constructor(bus, ram, screen, screenAt) {
    this.bus = bus; this.ram = ram; this.screen = screen; this.screenAt = screenAt;
    const pages = Math.ceil((RAM + ram + screen) / 65536);
    this.memory = new WebAssembly.Memory({ initial: pages, maximum: pages });
    this.B = new Uint8Array(this.memory.buffer); this.I = new Int32Array(this.memory.buffer); this.D = new DataView(this.memory.buffer);
    this.table = new WebAssembly.Table({ element: "anyfunc", initial: 1024 });
    const js = { m: this.memory, t: this.table, jsload: () => this.load(), jsstore: () => this.store(), sys: (what, why) => this.sys(what, why) };
    this.core = new WebAssembly.Instance(new WebAssembly.Module(core()), { e: js }).exports;
    this.parts = { e: { ...this.core, ...js } };
    this.pieces = 0; // how many are in the table
    this.known = new Map(); // translated pages by content. a program that starts again finds them here
    this.painted = null; // the part of the screen that changed since somebody last set this to null
    this.written = new Uint8Array((ram + screen) >> 12); // the pages that were written to since somebody last set them to 0
    this.count = 0; this.interrupts = 0;
    this.reset();
  }

  reset() {
    this.I.fill(0, 0, TLB >> 2);
    this.frames = new Array((this.ram + this.screen) >> 12).fill(undefined); // which physical pages have translated code
    this.cr0 = 0x80010011; this.cr2 = [0, 0]; this.cr3 = 0; this.cr4 = 0x20; this.efer = 0xd00;
    this.gdt = 0; this.idt = 0; this.idtLimit = 0; this.tss = 0; this.cs = 0x28; this.seg = [0x30, 0x28, 0x30, 0x30, 0x30, 0x30];
    this.star = 0; this.lstar = [0, 0]; this.fmask = 0; this.kernelGS = [0, 0]; this.mxcsr = 0x1f80;
    this.halted = false; this.dead = false;
    this.setFlags(2); this.level(false); this.forget(); this.forgetCode();
  }

  // ---- registers, for whoever builds a machine around this ----

  getNumber(at) { return this.I[(at >> 2) + 1] * 4294967296 + (this.I[at >> 2] >>> 0); }
  setNumber(at, v) { this.I[at >> 2] = v | 0; this.I[(at >> 2) + 1] = Math.floor(v / 4294967296) | 0; }
  get rip() { return this.getNumber(RIP); }
  set rip(v) { this.setNumber(RIP, v); }
  register(r) { return this.getNumber(r * 8); }
  setRegister(r, v) { this.setNumber(r * 8, v); }
  flagBits() { return this.core.flags() | this.I[OTHER >> 2] | 2; }
  setFlags(v) {
    const I = this.I;
    if ((v ^ I[OTHER >> 2]) & AC) this.forget();
    I[KIND >> 2] = 0; I[LEFT >> 2] = v & ALL; I[(LEFT >> 2) + 1] = 0; I[OTHER >> 2] = v & (IF | DF | AC | 0x3000 | 0x200000);
    if (v & IF && I[PENDING >> 2]) I[ATTENTION >> 2] = 1;
  }
  level(isUser) { this.user = isUser; this.I[LEVEL >> 2] = JUMPS + (isUser ? JUMP_BYTES : 0); }
  get interruptsOn() { return (this.I[OTHER >> 2] & IF) !== 0; }
  /** a device has something */
  wake() { this.I[PENDING >> 2] = 1; this.I[ATTENTION >> 2] = 1; }

  // ---- memory ----

  /** forget where pages are */
  forget() { this.I.fill(-1, TLB >> 2, (TLB + 2 * TLB_BYTES) >> 2); }
  /** and where code is */
  forgetCode(programsOnly) {
    this.I.fill(-1, (JUMPS + (programsOnly ? JUMP_BYTES : 0)) >> 2, (JUMPS + 2 * JUMP_BYTES) >> 2);
    // -1 is an address too. it would be looked for in the first entry, 1 wouldn't
    for (const at of [JUMPS, JUMPS + JUMP_BYTES]) if (this.I[(at >> 2) + 1] === -1 && this.I[at >> 2] === -1) { this.I[at >> 2] = 1; this.I[(at >> 2) + 1] = 0; }
  }

  /** the physical address behind an address, or a page fault */
  walk(low, high, write, run = false, isUser = this.user) {
    const I = this.I, top = high >> 15;
    if (top !== 0 && top !== -1) fault(13, 0);
    const at = [(high >>> 7) & 511, ((high & 127) << 2) | (low >>> 30), (low >>> 21) & 511, (low >>> 12) & 511];
    const bad = (there) => {
      this.cr2[0] = low; this.cr2[1] = high;
      fault(14, there | (write ? 2 : 0) | (isUser ? 4 : 0) | (run ? 16 : 0));
    };
    let table = this.cr3 & -4096, may = 7, never = 0, e = 0;
    for (let level = 3; ; level--) {
      const p = (RAM + (table >>> 0) + at[3 - level] * 8) >> 2;
      e = I[p];
      if (!(e & 1)) bad(0);
      may &= e; never |= I[p + 1];
      if (!(e & 32)) I[p] = e |= 32; // it was used
      if (level && !(e & 128)) { table = e & -4096; continue; }
      const allowed = isUser ? may & 4 : !(may & 4) || !(this.cr4 & (run ? 1 << 20 : 1 << 21)) || (!run && I[OTHER >> 2] & AC);
      if (!allowed || (write && !(may & 2) && (isUser || this.cr0 & 0x10000)) || (run && never < 0)) bad(1);
      if (write && !(e & 64)) I[p] = e | 64; // it was changed
      const inside = level === 2 ? 0x3fffffff : level === 1 ? 0x1fffff : 0xfff;
      return ((e & ~inside & -4096) | (low & inside)) >>> 0;
    }
  }

  /** where a physical address is in our memory, -1 if a device is there */
  place(physical) {
    if (physical < this.ram) return RAM + physical;
    const at = physical - this.screenAt;
    return at >= 0 && at < this.screen ? RAM + this.ram + at : -1;
  }

  /** for the next time that somebody wants something from this page */
  remember(low, high, at, write) {
    const I = this.I, e = (TLB + (this.user ? TLB_BYTES : 0) + ((low >>> 12) & (TLB_ENTRIES - 1)) * 32) >> 2, page = low & -4096;
    I[e] = page; I[e + 1] = high;
    I[e + 2] = write ? page : -1; I[e + 3] = write ? high : -1;
    I[e + 4] = at - low;
  }

  /** somebody writes to a page. was there code in it? */
  changed(at) {
    const frame = (at - RAM) >> 12;
    this.written[frame] = 1;
    if (this.frames[frame]) { this.frames[frame] = undefined; this.forgetCode(); }
    if (at >= RAM + this.ram) {
      const from = (at - RAM - this.ram) & -4096, p = this.painted;
      if (!p) this.painted = [from, from + 4096]; else { if (from < p[0]) p[0] = from; if (from + 4096 > p[1]) p[1] = from + 4096; }
    }
  }

  /** a device writes to memory */
  receive(physical, bytes) {
    for (let at = physical & -4096; at < physical + bytes.length; at += 4096) this.changed(RAM + at);
    this.B.set(bytes, RAM + physical);
  }

  /** the pages were not in the tlb. returns where the number is */
  load() {
    const I = this.I, low = I[ADDR >> 2], high = I[(ADDR >> 2) + 1], why = I[WHY >> 2], size = 1 << ((why >> 12) & 3), write = (why >> 16) & 1;
    I[RIP >> 2] = (I[RIP >> 2] & -4096) | (why & 4095);
    if ((low & 4095) + size > 4096) { // half of it in the next page
      const parts = this.both(low, high, size, write);
      for (let i = 0; i < size; i++) this.B[SCRATCH + i] = this.B[parts(i)];
      return SCRATCH;
    }
    const physical = this.walk(low, high, write), at = this.place(physical);
    if (at < 0) { I[SCRATCH >> 2] = this.bus.read(physical, size); I[(SCRATCH >> 2) + 1] = 0; return SCRATCH; }
    if (write) this.changed(at);
    this.remember(low, high, at, write);
    return at;
  }

  store() {
    const I = this.I, low = I[ADDR >> 2], high = I[(ADDR >> 2) + 1], why = I[WHY >> 2], size = 1 << ((why >> 12) & 3);
    I[RIP >> 2] = (I[RIP >> 2] & -4096) | (why & 4095);
    if ((low & 4095) + size > 4096) {
      const parts = this.both(low, high, size, true);
      for (let i = 0; i < size; i++) this.B[parts(i)] = this.B[VALUE + i];
      return;
    }
    const physical = this.walk(low, high, true), at = this.place(physical), value = I[VALUE >> 2];
    if (at < 0) return this.bus.write(physical, size, value);
    this.changed(at);
    this.remember(low, high, at, true);
    if (size === 1) this.B[at] = value; else if (size === 2) this.D.setUint16(at, value, true);
    else { this.D.setInt32(at, value, true); if (size === 8) this.D.setInt32(at + 4, I[(VALUE >> 2) + 1], true); }
  }

  both(low, high, size, write) {
    const last = low + size - 1, first = this.place(this.walk(low, high, write)), carry = low < 0 && (last | 0) >= 0 ? 1 : 0;
    const second = this.place(this.walk(last & -4096, high + carry, write)), split = 4096 - (low & 4095);
    if (write) { this.changed(first); this.changed(second); }
    return (i) => (i < split ? first + i : second + i - split);
  }

  /** where an address that the kernel uses is in our memory. for a few bytes that don't cross into the next page */
  at(address, write = false) {
    const at = this.place(this.walk(address | 0, Math.floor(address / 4294967296) | 0, write, false, false));
    if (write && at >= 0) this.changed(at);
    return at;
  }

  /** 8 bytes from anywhere */
  number(address) { for (let k = 0; k < 8; k++) this.B[SCRATCH + k] = this.B[this.at(address + k)]; return this.getNumber(SCRATCH); }

  // ---- code ----

  /** there is no translation for what comes next, or it was forgotten */
  find() {
    const I = this.I, low = I[RIP >> 2], high = I[(RIP >> 2) + 1], inside = low & 4095;
    const physical = this.walk(low, high, false, true), page = this.code(physical >>> 12, low & -4096, high);
    let entry = page.blocks.get(inside);
    if (entry === undefined || (entry.second && entry.second !== this.after(low, high))) entry = this.translate(page, inside, physical, low, high);
    const e = (I[LEVEL >> 2] + (((low ^ (low >>> 13)) & (JUMP_ENTRIES - 1)) << 4)) >> 2;
    I[e] = low; I[e + 1] = high; I[e + 2] = entry.block; I[e + 3] = entry.slot;
  }

  /** the page after this one, for an instruction that goes across */
  after(low, high) {
    const next = (low & -4096) + 4096, carry = low < 0 && (next | 0) >= 0 ? 1 : 0;
    return this.code(this.walk(next | 0, high + carry, false, true) >>> 12, next | 0, high + carry);
  }

  /** what we know about the code in a physical page */
  code(frame, low, high) {
    if (frame * 4096 >= this.ram) fault(6, -1);
    let page = this.frames[frame];
    if (page && page.low === low && page.high === high && page.user === this.user) return page;
    const I = this.I, at = (RAM + frame * 4096) >> 2;
    let a = 0x9e3779b9, b = 0x85ebca6b;
    for (let i = at; i < at + 1024; i++) { a = Math.imul(a ^ I[i], 0x01000193); a ^= a >>> 15; b = Math.imul(b + I[i], 0xcc9e2d51); b = (b << 13) | (b >>> 19); }
    const key = `${this.user ? "u" : "k"}${high}:${low}:${a}:${b}`;
    page = this.known.get(key);
    if (!page) this.known.set(key, page = { low, high, user: this.user, blocks: new Map() });
    this.frames[frame] = page;
    this.forget(); // from now on we want to know when somebody writes to it
    return page;
  }

  translate(page, inside, physical, low, high) {
    if (this.pieces === this.table.length) {
      if (this.pieces < 8192) this.table.grow(1024);
      else { this.pieces = 0; this.known.clear(); this.frames.fill(undefined); this.forgetCode(); return this.translate(this.code(physical >>> 12, low & -4096, high), inside, physical, low, high); }
    }
    const slot = this.pieces++, base = high * 4294967296 + ((low & -4096) >>> 0), at = RAM + (physical & -4096);
    user = this.user; tlb = TLB + (user ? TLB_BYTES : 0);
    let second = null, fetch = (i) => decode(this.B, at + i, at + 4096, base + i);
    if (!fetch(inside)) { // goes on in the next page
      second = this.after(low, high);
      const bytes = new Uint8Array(32), here = 4096 - inside, there = this.frames.indexOf(second);
      bytes.set(this.B.subarray(at + inside, at + 4096)); bytes.set(this.B.subarray(RAM + there * 4096, RAM + there * 4096 + 16), here);
      fetch = () => decode(bytes, 0, 32, base + inside);
    }
    const { bytes, starts } = piece(inside, base, fetch, slot, second !== null);
    new WebAssembly.Instance(new WebAssembly.Module(bytes), this.parts);
    starts.forEach((start, block) => { if (start === inside || !page.blocks.has(start)) page.blocks.set(start, { slot, block, second }); });
    return page.blocks.get(inside);
  }

  // ---- running ----

  /** about this many instructions. returns how many it were */
  run(budget) {
    const I = this.I;
    I[BUDGET >> 2] = budget;
    do {
      I[ATTENTION >> 2] = 0;
      if (I[PENDING >> 2] && this.interruptsOn) { const v = this.bus.next(); if (v < 0) I[PENDING >> 2] = 0; else this.interrupt(v); }
      if (this.halted || this.dead) break;
      try { while (this.core.run()) this.find(); } catch (e) {
        if (e !== FAULT) throw e;
        this.interrupt(e.vector, e.code);
      }
    } while (I[BUDGET >> 2] >= 0);
    const used = budget - I[BUDGET >> 2];
    this.count += used;
    return used;
  }

  /** an exception or something from a device: the kernel has a function for each */
  interrupt(vector, code = -1) {
    this.halted = false; this.interrupts++;
    const was = this.user;
    try { this.enter(vector, code); } catch (e) {
      if (e !== FAULT) throw e;
      this.level(was);
      if (vector === 8) { this.dead = true; return; } // nobody can handle this
      if (NOT_NESTED.has(vector)) this.interrupt(8, 0); else this.interrupt(e.vector, e.code);
    }
  }

  enter(vector, code) {
    const I = this.I;
    if (vector * 16 + 15 > this.idtLimit) fault(13, vector * 8 + 2);
    const gate = this.at(this.idt + vector * 16) >> 2, low = I[gate], middle = I[gate + 1], high = I[this.at(this.idt + vector * 16 + 8) >> 2];
    if (!(middle & 0x8000)) fault(11, vector * 8 + 2);
    const old = this.register(4), flags = this.flagBits(), stack = middle & 7;
    let sp = old;
    if (stack) sp = this.number(this.tss + 28 + stack * 8); else if (this.user) sp = this.number(this.tss + 4);
    sp = Math.floor(sp / 16) * 16;
    const push = (a, b) => { sp -= 8; const at = this.at(sp, true) >> 2; I[at] = a; I[at + 1] = b; };
    push(this.seg[2], 0); push(I[8], I[9]); push(flags, 0); push(this.cs, 0); push(I[RIP >> 2], I[(RIP >> 2) + 1]);
    if (code >= 0) push(code, 0);
    this.setRegister(4, sp);
    I[RIP >> 2] = (low & 0xffff) | (middle & -65536); I[(RIP >> 2) + 1] = high;
    I[OTHER >> 2] &= ~((middle >> 8) & 1 ? 0 : IF);
    if (this.user) this.seg[2] = 0;
    this.cs = low >>> 16; this.level(false);
  }

  /** instructions that change how the processor works, or talk to devices */
  sys(what, why) {
    const I = this.I, more = what >> 8, start = (I[RIP >> 2] & -4096) | (why & 4095);
    I[RIP >> 2] = start;
    const next = () => this.rip + ((why >> 20) & 15);
    switch (what & 255) {
      case RAISE: {
        const vector = more & 255;
        if (more > 255) { // asked for with int. is it allowed to?
          if (this.user && (I[(this.at(this.idt + vector * 16) >> 2) + 1] & 0x6000) !== 0x6000) fault(13, vector * 8 + 2);
          this.rip = next();
        }
        return fault(vector, vector === 13 ? 0 : -1);
      }
      case DIVIDE: return this.divide(more & 1);
      case IN: {
        const size = 1 << ((more >> 9) & 3), port = more & 256 ? more & 255 : I[4] & 0xffff, v = this.bus.in(port, size);
        if (size === 4) { I[0] = v; I[1] = 0; } else I[0] = size === 1 ? (I[0] & -256) | (v & 255) : (I[0] & -65536) | (v & 65535);
        return;
      }
      case OUT: { const size = 1 << ((more >> 9) & 3); return this.bus.out(more & 256 ? more & 255 : I[4] & 0xffff, size, size === 1 ? I[0] & 255 : size === 2 ? I[0] & 65535 : I[0]); }
      case HALT: this.halted = true; I[ATTENTION >> 2] = 1; return;
      case CPUID: return this.cpuid(I[0] >>> 0, I[2]);
      case RDMSR: case WRMSR: return this.msr(I[2] >>> 0, (what & 255) === WRMSR);
      case RDTSC: { const t = this.bus.clocks(); I[0] = t | 0; I[1] = 0; I[4] = Math.floor(t / 4294967296); I[5] = 0; return; }
      case LGDT: case LIDT: {
        const a = this.getNumber(ADDR), bytes = Array.from({ length: 10 }, (_, i) => this.B[this.at(a + i)]);
        bytes.forEach((b, i) => { this.B[SCRATCH + i + 6] = b; }); // so that the address is where numbers can be
        const limit = bytes[0] | (bytes[1] << 8), base = this.getNumber(SCRATCH + 8);
        if ((what & 255) === LGDT) this.gdt = base; else { this.idt = base; this.idtLimit = limit; }
        return;
      }
      case LTR: {
        const a = this.gdt + (I[VALUE >> 2] & 0xfff8), d = this.at(a, true) >> 2, up = this.at(a + 8) >> 2;
        this.tss = I[up] * 4294967296 + (((I[d] >>> 16) | ((I[d + 1] & 255) << 16) | (I[d + 1] & 0xff000000)) >>> 0);
        I[d + 1] |= 0x200; return; // busy
      }
      case INVLPG: this.forget(); this.forgetCode(I[(ADDR >> 2) + 1] >= 0); return;
      case GETCR: {
        const r = more & 15, to = ((more >> 4) & 15) * 2, v = r === 2 ? this.cr2 : [r === 0 ? this.cr0 : r === 3 ? this.cr3 : r === 4 ? this.cr4 : 0, 0];
        I[to] = v[0]; I[to + 1] = v[1]; return;
      }
      case SETCR: return this.setControl(more & 15, I[((more >> 4) & 15) * 2]);
      case IRET: {
        const sp = this.register(4), word = (k) => this.at(sp + k * 8) >> 2, [rip, cs, fl, rsp, ss] = [0, 1, 2, 3, 4].map(word);
        const to = [I[rip], I[rip + 1], I[cs] & 0xffff, I[fl], I[rsp], I[rsp + 1], I[ss] & 0xffff], top = to[1] >> 15;
        if (top !== 0 && top !== -1) fault(13, 0);
        I[ADDR >> 2] = to[0]; I[(ADDR >> 2) + 1] = to[1]; this.cs = to[2]; I[8] = to[4]; I[9] = to[5]; this.seg[2] = to[6];
        this.level((to[2] & 3) === 3); this.setFlags(to[3]);
        return;
      }
      case RETF: {
        const sp = this.register(4), rip = this.at(sp) >> 2, cs = this.at(sp + 8) >> 2;
        I[ADDR >> 2] = I[rip]; I[(ADDR >> 2) + 1] = I[rip + 1]; this.cs = I[cs] & 0xffff; this.setRegister(4, sp + 16); return;
      }
      case SYSCALL: {
        if (!(this.efer & 1)) fault(6, -1);
        const flags = this.flagBits();
        this.setRegister(1, next()); I[22] = flags; I[23] = 0;
        I[ADDR >> 2] = this.lstar[0]; I[(ADDR >> 2) + 1] = this.lstar[1];
        this.cs = this.star & 0xfffc; this.seg[2] = this.cs + 8;
        this.level(false); this.setFlags(flags & ~this.fmask); return;
      }
      case FXSAVE: case FXRSTOR: return this.floats(this.getNumber(ADDR), (what & 255) === FXSAVE);
      case RANDOM: {
        const to = (more & 15) * 2, size = 1 << (more >> 4);
        if (size === 2) I[to] = (I[to] & -65536) | (this.bus.random() & 65535); else { I[to] = this.bus.random(); I[to + 1] = size === 8 ? this.bus.random() : 0; }
        I[KIND >> 2] = 0; I[LEFT >> 2] = C; return;
      }
      case GETSEG: { const to = (more >> 4) * 2; I[to] = (more & 15) === 1 ? this.cs : this.seg[more & 15]; I[to + 1] = 0; return; }
      case SETSEG: this.seg[more & 15] = I[VALUE >> 2]; return;
      case STRING: return this.string(more & 255, 1 << ((more >> 8) & 3), more >> 12);
      case POPF: return this.setFlags((I[VALUE >> 2] & (this.user ? ~(IF | 0x3000) : -1)) | (this.user ? I[OTHER >> 2] & (IF | 0x3000) : 0));
      case GETMXCSR: I[VALUE >> 2] = this.mxcsr; return;
      case SETMXCSR: this.mxcsr = I[VALUE >> 2]; return;
      case SWAPGS: { const g = [I[GS >> 2], I[(GS >> 2) + 1]]; [I[GS >> 2], I[(GS >> 2) + 1]] = this.kernelGS; this.kernelGS = g; return; }
    }
  }

  setControl(r, v) {
    if (r === 0) this.cr0 = v; else if (r === 2) this.cr2 = [v, 0]; else if (r === 4) this.cr4 = v;
    else if (r === 3) {
      // the kernel is at the same place in all page tables. if that is so, then we still know where its code is
      const I = this.I, a = (RAM + (this.cr3 & -4096) + 2048) >> 2, b = (RAM + (v & -4096) + 2048) >> 2;
      let same = true;
      for (let i = 0; i < 512 && same; i += 2) same = !((I[a + i] | I[b + i]) & 1) || ((I[a + i] | 32) === (I[b + i] | 32) && I[a + i + 1] === I[b + i + 1]);
      this.cr3 = v; this.forget(); this.forgetCode(same); return;
    }
    this.forget(); this.forgetCode();
  }

  msr(r, write) {
    const I = this.I;
    const word = (at) => { if (write) { I[at >> 2] = I[0]; I[(at >> 2) + 1] = I[4]; } else { const a = I[at >> 2], b = I[(at >> 2) + 1]; I[0] = a; I[1] = 0; I[4] = b; I[5] = 0; } };
    const pair = (p) => { if (write) { p[0] = I[0]; p[1] = I[4]; } else { I[0] = p[0]; I[1] = 0; I[4] = p[1]; I[5] = 0; } };
    switch (r) {
      case 0xc0000080: if (write) { this.efer = (I[0] & ~0x400) | 0x400; this.forget(); } else pair([this.efer, 0]); return;
      case 0xc0000081: if (write) this.star = I[4]; else pair([0, this.star]); return;
      case 0xc0000082: return pair(this.lstar);
      case 0xc0000084: if (write) this.fmask = I[0]; else pair([this.fmask, 0]); return;
      case 0xc0000100: return word(FS);
      case 0xc0000101: return word(GS);
      case 0xc0000102: return pair(this.kernelGS);
    }
    if (write) { if (!this.bus.writeRegister(r, I[0], I[4])) fault(13, 0); return; }
    const v = this.bus.readRegister(r);
    if (v === undefined) fault(13, 0);
    pair([v, 0]);
  }

  cpuid(leaf, sub) {
    const I = this.I, put = (a, b, c, d) => { [a, b, c, d].forEach((v, i) => { const r = [0, 6, 2, 4][i]; I[r] = v; I[r + 1] = 0; }); };
    const text = (s, at) => [0, 1, 2, 3].reduce((v, i) => v | ((s.charCodeAt(at + i) || 0) << (i * 8)), 0);
    if (leaf === 0) return put(7, text(VENDOR, 0), text(VENDOR, 8), text(VENDOR, 4));
    // tsc msr pae cx8 apic pge cmov fxsr sse sse2, then cx16 rdrand
    if (leaf === 1) return put(0x00000f00, 0, 1 << 30, (1 << 0) | (1 << 3) | (1 << 4) | (1 << 5) | (1 << 6) | (1 << 8) | (1 << 9) | (1 << 13) | (1 << 15) | (1 << 24) | (1 << 25) | (1 << 26));
    if (leaf === 7 && sub === 0) return put(0, (1 << 3) | (1 << 7) | (1 << 20), 0, 0); // tzcnt, smep, smap
    if (leaf === 0x80000000) return put(0x80000004 | 0, 0, 0, 0);
    if (leaf === 0x80000001) return put(0, 0, 1 | (1 << 5), (1 << 11) | (1 << 20) | (1 << 26) | (1 << 29)); // lzcnt, then syscall nx 1 GiB pages, 64 bits
    if (leaf > 0x80000001 && leaf < 0x80000005) { const at = (leaf - 0x80000002) * 16; return put(...[0, 4, 8, 12].map((k) => text(BRAND, at + k))); }
    put(0, 0, 0, 0);
  }

  /** when the upper half isn't empty. rare enough to do it with big numbers */
  divide(signed) {
    const I = this.I, big = (at) => (BigInt(I[(at >> 2) + 1] >>> 0) << 32n) | BigInt(I[at >> 2] >>> 0);
    let x = (big(16) << 64n) | big(0), y = big(VALUE);
    if (signed) { x = BigInt.asIntN(128, x); y = BigInt.asIntN(64, y); }
    const q = x / y, r = x % y;
    if (signed ? BigInt.asIntN(64, q) !== q : q >> 64n) fault(0, -1);
    const put = (at, v) => { I[at >> 2] = Number(v & 0xffffffffn); I[(at >> 2) + 1] = Number((v >> 32n) & 0xffffffffn); };
    put(ADDR, q); put(VALUE, r);
  }

  floats(address, save) {
    const { B, D } = this, at = (k) => this.at(address + k, save);
    if (save) for (let k = 0; k < 32; k += 8) { const p = at(k) >> 2; this.I[p] = k === 0 ? 0x37f : k === 24 ? this.mxcsr : 0; this.I[p + 1] = k === 24 ? 0xffff : 0; }
    else this.mxcsr = D.getInt32(at(24), true);
    for (let k = 0; k < 256; k += 16) { const p = at(160 + k); if (save) B.copyWithin(p, XMM + k, XMM + k + 16); else B.copyWithin(XMM + k, p, p + 16); }
  }

  /** what the fast versions in WebAssembly leave over. repeat: as many as fit into the pages, or all if it is a port */
  string(op, size, repeat) {
    const { I, B } = this, step = I[OTHER >> 2] & DF ? -size : size, to = this.register(7), from = this.register(6), left = this.register(1);
    const where = (address, write) => { const at = this.place(this.walk(address | 0, Math.floor(address / 4294967296) | 0, write)); if (write && at >= 0) this.changed(at); return at; };
    if (op >= 0x6c && op < 0x70) {
      const port = I[4] & 0xffff, r = op < 0x6e ? 7 : 6;
      for (let count = repeat ? left : 1; count > 0; count--) {
        const address = this.register(r);
        if (op < 0x6e) { const at = where(address, true), v = this.bus.in(port, size); for (let k = 0; k < size; k++) B[at + k] = v >> (k * 8); }
        else { const at = where(address, false); let v = 0; for (let k = 0; k < size; k++) v |= B[at + k] << (k * 8); this.bus.out(port, size, v); }
        this.setRegister(r, address + step);
        if (repeat) this.setRegister(1, count - 1);
      }
      return;
    }
    const move = op < 0xa8, inside = (a) => ((a % 4096) + 4096) % 4096, done = (count) => {
      if (move) this.setRegister(6, from + count * step);
      this.setRegister(7, to + count * step);
      if (repeat) this.setRegister(1, left - count);
    };
    // backwards is how memmove makes room, that has to be fast too
    if (repeat && step < 0 && inside(to) + size <= 4096 && (!move || inside(from) + size <= 4096)) {
      const room = (a) => Math.floor(inside(a) / size) + 1, count = Math.min(left, room(to), move ? room(from) : 4096), low = (count - 1) * size;
      if (!move || to >= from || to + size <= from - low) {
        const s = move ? where(from - low, false) : RAM, d = where(to - low, true);
        if (s >= RAM && d >= RAM) {
          if (move) B.copyWithin(d, s, s + count * size); else for (let k = 0; k < count * size; k++) B[d + k] = B[k % size];
          return done(count);
        }
      }
    }
    // one, byte by byte. it may be in two pages, or a device
    const bytes = [];
    for (let k = 0; k < size; k++) {
      const a = from + k, at = move ? where(a, false) : k;
      bytes.push(at < 0 ? this.bus.read(this.walk(a | 0, Math.floor(a / 4294967296) | 0, false), 1) : B[at]);
    }
    const places = bytes.map((_, k) => where(to + k, true));
    if (places[0] < 0) this.bus.write(this.walk(to | 0, Math.floor(to / 4294967296) | 0, true), size, bytes.reduce((v, b, k) => v | (b << (k * 8)), 0));
    else places.forEach((at, k) => { B[at] = bytes[k]; });
    done(1);
  }
}
