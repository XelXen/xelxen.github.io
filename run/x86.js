// A small x86-64 interpreter, just big enough to boot BlackBoldOS.
//
// It loads the kernel's real ELF, plays the part of the Limine bootloader (fills
// in the memory-map response), and emulates one device: a 16550 UART on COM1.
// Interrupts go through the IDT the kernel installs, so int3, #DE, #GP and #PF
// land in the kernel's own handlers.
//
// Everything is integer-only. The kernel targets x86_64-unknown-none, which is
// soft-float, so there is no SSE to emulate.

const M64 = 0xffffffffffffffffn;
const KBASE = 0xffffffff80000000n;
const KSIZE = 0x10000;
const LOW = 0xffff800000000000n; // bootloader-owned memory: stack and responses
const LSIZE = 0x20000;
const MASK = { 1: 0xffn, 2: 0xffffn, 4: 0xffffffffn, 8: M64 };
const SIGN = { 1: 0x80n, 2: 0x8000n, 4: 0x80000000n, 8: 0x8000000000000000n };
const BITS = { 1: 8n, 2: 16n, 4: 32n, 8: 64n };
const COM1 = 0x3f8;

export const REG = ["rax", "rcx", "rdx", "rbx", "rsp", "rbp", "rsi", "rdi", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15"];

class Fault extends Error {
  constructor(vector, code) { super("fault " + vector); this.vector = vector; this.code = code; }
}

export class Machine {
  constructor(elf, memmap, onSerial) {
    this.elf = elf;
    this.memmap = memmap;
    this.onSerial = onSerial;
    this.reset();
  }

  reset() {
    this.r = new BigUint64Array(16);
    this.k = new Uint8Array(KSIZE);
    this.l = new Uint8Array(LSIZE);
    this.kv = new DataView(this.k.buffer);
    this.lv = new DataView(this.l.buffer);
    this.cf = this.zf = this.sf = this.of = this.pf = this.df = false;
    this.if = false;
    this.halted = false;
    this.idle = false;
    this.count = 0;
    this.interrupts = 0;
    this.rx = [];
    this.uart = new Uint8Array(8);
    this.idt = { base: 0n, limit: 0 };
    this.gdt = { base: 0n, limit: 0 };
    this.sreg = [0x30, 0x28, 0x30, 0x30, 0x30, 0x30];
    this.load();
  }

  load() {
    const f = new DataView(this.elf);
    if (f.getUint32(0) !== 0x7f454c46) throw new Error("not an ELF");
    this.rip = f.getBigUint64(24, true);
    const ph = Number(f.getBigUint64(32, true));
    const size = f.getUint16(54, true), n = f.getUint16(56, true);
    this.segments = [];
    for (let i = 0; i < n; i++) {
      const p = ph + i * size;
      if (f.getUint32(p, true) !== 1) continue;
      const off = Number(f.getBigUint64(p + 8, true));
      const va = f.getBigUint64(p + 16, true);
      const filesz = Number(f.getBigUint64(p + 32, true));
      const memsz = Number(f.getBigUint64(p + 40, true));
      this.k.set(new Uint8Array(this.elf, off, filesz), Number(va - KBASE));
      this.segments.push({ va, memsz, flags: f.getUint32(p + 4, true) });
    }
    // Limine's job: find the memory-map request by its magic and answer it.
    const ID = [0xc7b1dd30df4c8b88n, 0x0a82e883a194f07bn, 0x67cf3d9d378a806fn, 0xe304acdfc50c3c62n];
    for (let a = 0; a + 48 <= KSIZE; a += 8) {
      if (ID.every((v, i) => this.kv.getBigUint64(a + i * 8, true) === v)) {
        const v = this.lv, resp = 0x100, ptrs = 0x200, ents = 0x800;
        v.setBigUint64(resp, 0n, true);
        v.setBigUint64(resp + 8, BigInt(this.memmap.length), true);
        v.setBigUint64(resp + 16, LOW + BigInt(ptrs), true);
        this.memmap.forEach(([base, len, kind], i) => {
          const e = ents + i * 24;
          v.setBigUint64(ptrs + i * 8, LOW + BigInt(e), true);
          v.setBigUint64(e, BigInt(base), true);
          v.setBigUint64(e + 8, BigInt(len), true);
          v.setBigUint64(e + 16, BigInt(kind), true);
        });
        this.kv.setBigUint64(a + 40, LOW + BigInt(resp), true);
        break;
      }
    }
    this.r[4] = LOW + BigInt(LSIZE) - 0x100n - 8n;
  }

  // ---- memory ----
  at(a, n) {
    if (a >= KBASE && a < KBASE + BigInt(KSIZE - n + 1)) { this.o = Number(a - KBASE); return this.kv; }
    if (a >= LOW && a < LOW + BigInt(LSIZE - n + 1)) { this.o = Number(a - LOW); return this.lv; }
    this.cr2 = a;
    throw new Fault(14, 0n);
  }
  rd(a, n) {
    const v = this.at(a, n), o = this.o;
    return n === 8 ? v.getBigUint64(o, true) : BigInt(n === 4 ? v.getUint32(o, true) : n === 1 ? v.getUint8(o) : v.getUint16(o, true));
  }
  wr(a, n, x) {
    const v = this.at(a, n), o = this.o;
    if (n === 8) v.setBigUint64(o, x & M64, true);
    else if (n === 4) v.setUint32(o, Number(x & 0xffffffffn), true);
    else if (n === 1) v.setUint8(o, Number(x & 0xffn));
    else v.setUint16(o, Number(x & 0xffffn), true);
  }
  u8() { const v = this.at(this.rip, 1).getUint8(this.o); this.rip++; return v; }
  imm(n) { // sign-extended immediate, always as a 64-bit pattern
    const v = this.rd(this.rip, n); this.rip += BigInt(n);
    return n === 8 ? v : BigInt.asUintN(64, BigInt.asIntN(n * 8, v));
  }
  push(x) { this.r[4] -= 8n; this.wr(this.r[4], 8, x); }
  pop() { const v = this.rd(this.r[4], 8); this.r[4] += 8n; return v; }

  // ---- registers and operands ----
  getr(i, n) {
    if (n === 1 && !this.rex && i >= 4 && i < 8) return (this.r[i - 4] >> 8n) & 0xffn;
    return this.r[i] & MASK[n];
  }
  setr(i, n, x) {
    x &= MASK[n];
    if (n >= 4) this.r[i] = x;
    else if (n === 1 && !this.rex && i >= 4 && i < 8) this.r[i - 4] = (this.r[i - 4] & ~0xff00n) | (x << 8n);
    else this.r[i] = (this.r[i] & ~MASK[n] & M64) | x;
  }
  modrm() {
    const b = this.u8(), mod = b >> 6, rm = b & 7;
    this.reg = ((b >> 3) & 7) | ((this.rex & 4) << 1);
    this.sub = (b >> 3) & 7;
    if (mod === 3) { this.isreg = true; this.rm = rm | ((this.rex & 1) << 3); return; }
    this.isreg = false;
    let a = 0n, riprel = false;
    if (rm === 4) {
      const s = this.u8(), idx = ((s >> 3) & 7) | ((this.rex & 2) << 2), base = s & 7;
      if (idx !== 4) a = this.r[idx] << BigInt(s >> 6);
      if (base === 5 && mod === 0) a += this.imm(4);
      else a += this.r[base | ((this.rex & 1) << 3)];
    } else if (rm === 5 && mod === 0) { a = this.imm(4); riprel = true; }
    else a = this.r[rm | ((this.rex & 1) << 3)];
    if (mod === 1) a += this.imm(1);
    else if (mod === 2) a += this.imm(4);
    this.riprel = riprel;
    this.ea = a & M64;
  }
  // rip-relative addresses count from the end of the instruction, immediates included
  fix(immBytes) { if (!this.isreg && this.riprel) { this.ea = (this.ea + this.rip + BigInt(immBytes)) & M64; this.riprel = false; } }
  grm(n) { return this.isreg ? this.getr(this.rm, n) : this.rd(this.ea, n); }
  srm(n, x) { if (this.isreg) this.setr(this.rm, n, x); else this.wr(this.ea, n, x); }

  // ---- flags ----
  zsp(x, n) {
    this.zf = x === 0n; this.sf = (x & SIGN[n]) !== 0n;
    let p = Number(x & 0xffn); p ^= p >> 4; p ^= p >> 2; p ^= p >> 1; this.pf = !(p & 1);
  }
  alu(op, a, b, n) {
    const m = MASK[n], s = SIGN[n]; b &= m;
    let x;
    switch (op) {
      case 0: case 2: { const c = op === 2 && this.cf ? 1n : 0n, t = a + b + c; x = t & m; this.cf = t > m; this.of = ((~(a ^ b)) & (a ^ x) & s) !== 0n; break; }
      case 3: case 5: case 7: { const c = op === 3 && this.cf ? 1n : 0n; x = (a - b - c) & m; this.cf = a < b + c; this.of = ((a ^ b) & (a ^ x) & s) !== 0n; break; }
      case 1: x = a | b; this.cf = this.of = false; break;
      case 4: x = a & b; this.cf = this.of = false; break;
      case 6: x = a ^ b; this.cf = this.of = false; break;
    }
    this.zsp(x, n);
    return x;
  }
  shift(op, a, c, n) {
    c = Number(c) & (n === 8 ? 63 : 31);
    if (!c) return a;
    const w = Number(BITS[n]), m = MASK[n], s = SIGN[n];
    let x;
    if (op === 0 || op === 1) {
      const k = c % w;
      x = op === 0 ? ((a << BigInt(k)) | (a >> BigInt(w - k))) & m : ((a >> BigInt(k)) | (a << BigInt(w - k))) & m;
      this.cf = op === 0 ? (x & 1n) !== 0n : (x & s) !== 0n;
      return x;
    }
    if (op === 4 || op === 6) { const t = a << BigInt(c); x = t & m; this.cf = (t & (m + 1n)) !== 0n; this.of = ((x & s) !== 0n) !== this.cf; }
    else if (op === 5) { x = a >> BigInt(c); this.cf = ((a >> BigInt(c - 1)) & 1n) !== 0n; this.of = (a & s) !== 0n; }
    else if (op === 7) { const t = BigInt.asIntN(w, a); x = (t >> BigInt(c)) & m; this.cf = ((t >> BigInt(c - 1)) & 1n) !== 0n; this.of = false; }
    else throw new Error("rcl/rcr");
    this.zsp(x, n);
    return x;
  }
  cond(c) {
    let v;
    switch (c >> 1) {
      case 0: v = this.of; break;
      case 1: v = this.cf; break;
      case 2: v = this.zf; break;
      case 3: v = this.cf || this.zf; break;
      case 4: v = this.sf; break;
      case 5: v = this.pf; break;
      case 6: v = this.sf !== this.of; break;
      default: v = this.zf || this.sf !== this.of;
    }
    return c & 1 ? !v : v;
  }
  get flags() { return BigInt((this.cf ? 1 : 0) | 2 | (this.pf ? 4 : 0) | (this.zf ? 64 : 0) | (this.sf ? 128 : 0) | (this.if ? 512 : 0) | (this.df ? 1024 : 0) | (this.of ? 2048 : 0)); }
  set flags(v) { v = Number(v & 0xffffn); this.cf = !!(v & 1); this.pf = !!(v & 4); this.zf = !!(v & 64); this.sf = !!(v & 128); this.if = !!(v & 512); this.df = !!(v & 1024); this.of = !!(v & 2048); }

  // ---- interrupts, delivered through the kernel's IDT ----
  interrupt(vec, code) {
    const g = this.idt.base + BigInt(vec * 16);
    if (vec * 16 + 15 > this.idt.limit) { this.halted = true; return; }
    const lo = this.rd(g, 8), hi = this.rd(g + 8n, 4);
    if (!((lo >> 47n) & 1n)) { this.halted = true; return; } // gate not present
    const target = (lo & 0xffffn) | ((lo >> 32n) & 0xffff0000n) | (hi << 32n);
    const sp = this.r[4], fl = this.flags;
    this.r[4] &= ~15n & M64;
    this.push(BigInt(this.sreg[2])); this.push(sp); this.push(fl); this.push(BigInt(this.sreg[1])); this.push(this.rip);
    if (code !== undefined) this.push(code);
    this.sreg[1] = Number((lo >> 16n) & 0xffffn);
    this.if = false;
    this.rip = target;
    this.interrupts++;
    this.idle = false;
    this.lastVector = vec;
  }

  // ---- COM1 ----
  portOut(p, v) {
    const o = p - COM1;
    if (o < 0 || o > 7) return;
    this.polls = 0; // transmitting, not waiting
    if (o === 0 && !(this.uart[3] & 0x80)) this.onSerial(v);
    else this.uart[o] = v;
  }
  portIn(p) {
    const o = p - COM1;
    if (o === 5) { if (!this.rx.length) this.polls++; return 0x60 | (this.rx.length ? 1 : 0); }
    if (o === 0) return this.rx.length ? this.rx.shift() : 0;
    return o >= 0 && o < 8 ? this.uart[o] : 0xff;
  }
  type(s) { for (const c of s) this.rx.push(c.charCodeAt(0)); this.idle = false; }

  // Run up to n instructions. Stops early once the kernel is only polling for input.
  run(n) {
    this.polls = 0;
    const start = this.count;
    while (n-- > 0 && !this.halted) {
      const at = this.rip;
      try { this.step(); }
      catch (e) {
        if (!(e instanceof Fault)) throw e;
        this.rip = at;
        this.interrupt(e.vector, e.code);
      }
      this.count++;
      if (this.polls > 3) { this.idle = true; break; }
    }
    return this.count - start;
  }

  step() {
    let op = this.u8(), opsize = false, rep = 0;
    this.rex = 0;
    for (;;) {
      if (op === 0x66) opsize = true;
      else if (op === 0xf3 || op === 0xf2) rep = op;
      else if (op === 0x2e || op === 0x3e || op === 0x26 || op === 0x36 || op === 0xf0) { /* ignored */ }
      else break;
      op = this.u8();
    }
    if ((op & 0xf0) === 0x40) { this.rex = op; op = this.u8(); }
    const n = this.rex & 8 ? 8 : opsize ? 2 : 4;
    const iz = n === 2 ? 2 : 4;
    const B = (this.rex & 1) << 3;

    if (op < 0x40 && (op & 7) < 6) {
      const k = op >> 3, f = op & 7, s = f & 1 ? n : 1;
      if (f < 4) {
        this.modrm(); this.fix(0);
        const e = this.grm(s), g = this.getr(this.reg, s);
        const x = f & 2 ? this.alu(k, g, e, s) : this.alu(k, e, g, s);
        if (k !== 7) f & 2 ? this.setr(this.reg, s, x) : this.srm(s, x);
      } else {
        const x = this.alu(k, this.getr(0, s), this.imm(f === 4 ? 1 : iz), s);
        if (k !== 7) this.setr(0, s, x);
      }
      return;
    }
    if (op >= 0x50 && op < 0x58) return this.push(this.r[(op & 7) | B]);
    if (op >= 0x58 && op < 0x60) { this.r[(op & 7) | B] = this.pop(); return; }
    if (op >= 0x70 && op < 0x80) { const d = this.imm(1); if (this.cond(op & 15)) this.rip = (this.rip + d) & M64; return; }
    if (op >= 0xb0 && op < 0xb8) return this.setr((op & 7) | B, 1, this.imm(1));
    if (op >= 0xb8 && op < 0xc0) return this.setr((op & 7) | B, n, this.imm(n));
    if (op > 0x90 && op < 0x98) { const i = (op & 7) | B, t = this.getr(i, n); this.setr(i, n, this.getr(0, n)); this.setr(0, n, t); return; }

    switch (op) {
      case 0x0f: return this.two(n, rep);
      case 0x63: this.modrm(); this.fix(0); return this.setr(this.reg, n, BigInt.asUintN(64, BigInt.asIntN(32, this.grm(4))));
      case 0x68: return this.push(this.imm(4));
      case 0x6a: return this.push(this.imm(1));
      case 0x69: case 0x6b: { const w = op === 0x6b ? 1 : iz; this.modrm(); this.fix(w); const a = this.grm(n); return this.setr(this.reg, n, this.imul(a, this.imm(w), n)); }
      case 0x80: case 0x81: case 0x83: {
        const s = op === 0x80 ? 1 : n, w = op === 0x81 ? iz : 1;
        this.modrm(); this.fix(w); const k = this.sub, x = this.alu(k, this.grm(s), this.imm(w), s);
        if (k !== 7) this.srm(s, x);
        return;
      }
      case 0x84: case 0x85: { const s = op & 1 ? n : 1; this.modrm(); this.fix(0); this.alu(4, this.grm(s), this.getr(this.reg, s), s); return; }
      case 0x86: case 0x87: { const s = op & 1 ? n : 1; this.modrm(); this.fix(0); const t = this.grm(s); this.srm(s, this.getr(this.reg, s)); this.setr(this.reg, s, t); return; }
      case 0x88: this.modrm(); this.fix(0); return this.srm(1, this.getr(this.reg, 1));
      case 0x89: this.modrm(); this.fix(0); return this.srm(n, this.getr(this.reg, n));
      case 0x8a: this.modrm(); this.fix(0); return this.setr(this.reg, 1, this.grm(1));
      case 0x8b: this.modrm(); this.fix(0); return this.setr(this.reg, n, this.grm(n));
      case 0x8c: this.modrm(); this.fix(0); return this.srm(this.isreg ? n : 2, BigInt(this.sreg[this.sub]));
      case 0x8e: this.modrm(); this.fix(0); this.sreg[this.sub] = Number(this.grm(2)); return;
      case 0x8d: this.modrm(); this.fix(0); return this.setr(this.reg, n, this.ea);
      case 0x90: return;
      case 0x98: return this.setr(0, n, BigInt.asUintN(64, BigInt.asIntN(n * 4, this.r[0])));
      case 0x99: return this.setr(2, n, this.getr(0, n) & SIGN[n] ? M64 : 0n);
      case 0xa8: this.alu(4, this.getr(0, 1), this.imm(1), 1); return;
      case 0xa9: this.alu(4, this.getr(0, n), this.imm(iz), n); return;
      case 0xa4: case 0xa5: case 0xaa: case 0xab: {
        const s = op & 1 ? n : 1, d = this.df ? -BigInt(s) : BigInt(s), mov = op < 0xa8;
        let c = rep ? this.r[1] : 1n;
        while (c > 0n) {
          this.wr(this.r[7], s, mov ? this.rd(this.r[6], s) : this.getr(0, s));
          this.r[7] += d; if (mov) this.r[6] += d; c--;
        }
        if (rep) this.r[1] = 0n;
        return;
      }
      case 0xc0: case 0xc1: { const s = op & 1 ? n : 1; this.modrm(); this.fix(1); return this.srm(s, this.shift(this.sub, this.grm(s), this.imm(1) & 0xffn, s)); }
      case 0xd0: case 0xd1: { const s = op & 1 ? n : 1; this.modrm(); this.fix(0); return this.srm(s, this.shift(this.sub, this.grm(s), 1n, s)); }
      case 0xd2: case 0xd3: { const s = op & 1 ? n : 1; this.modrm(); this.fix(0); return this.srm(s, this.shift(this.sub, this.grm(s), this.r[1] & 0xffn, s)); }
      case 0xc2: { const k = this.rd(this.rip, 2); this.rip = this.pop(); this.r[4] += k; return; }
      case 0xc3: this.rip = this.pop(); return;
      case 0xc6: this.modrm(); this.fix(1); return this.srm(1, this.imm(1));
      case 0xc7: this.modrm(); this.fix(iz); return this.srm(n, this.imm(iz));
      case 0xc9: this.r[4] = this.r[5]; this.r[5] = this.pop(); return;
      case 0xcc: return this.interrupt(3);
      case 0xcd: return this.interrupt(this.u8());
      case 0xcf: { this.rip = this.pop(); this.sreg[1] = Number(this.pop()); this.flags = this.pop(); const sp = this.pop(); this.sreg[2] = Number(this.pop()); this.r[4] = sp; return; }
      case 0xe4: return this.setr(0, 1, BigInt(this.portIn(this.u8())));
      case 0xe6: return this.portOut(this.u8(), Number(this.getr(0, 1)));
      case 0xec: return this.setr(0, 1, BigInt(this.portIn(Number(this.r[2] & 0xffffn))));
      case 0xee: return this.portOut(Number(this.r[2] & 0xffffn), Number(this.r[0] & 0xffn));
      case 0xe8: { const d = this.imm(4); this.push(this.rip); this.rip = (this.rip + d) & M64; return; }
      case 0xe9: { const d = this.imm(4); this.rip = (this.rip + d) & M64; return; }
      case 0xeb: { const d = this.imm(1); this.rip = (this.rip + d) & M64; return; }
      case 0xf4: this.halted = true; return;
      case 0xf6: case 0xf7: return this.grp3(op & 1 ? n : 1, iz);
      case 0xfa: this.if = false; return;
      case 0xfb: this.if = true; return;
      case 0xfc: this.df = false; return;
      case 0xfd: this.df = true; return;
      case 0xfe: case 0xff: {
        const s = op & 1 ? n : 1; this.modrm(); this.fix(0);
        if (this.sub < 2) { const c = this.cf, x = this.alu(this.sub ? 5 : 0, this.grm(s), 1n, s); this.cf = c; return this.srm(s, x); }
        if (this.sub === 2) { const t = this.grm(8); this.push(this.rip); this.rip = t; return; }
        if (this.sub === 4) { this.rip = this.grm(8); return; }
        if (this.sub === 6) return this.push(this.grm(8));
      }
    }
    this.unknown(op);
  }

  two(n, rep) {
    const op = this.u8(), B = (this.rex & 1) << 3;
    if (op >= 0x40 && op < 0x50) { this.modrm(); this.fix(0); const v = this.grm(n); return this.setr(this.reg, n, this.cond(op & 15) ? v : this.getr(this.reg, n)); }
    if (op >= 0x80 && op < 0x90) { const d = this.imm(4); if (this.cond(op & 15)) this.rip = (this.rip + d) & M64; return; }
    if (op >= 0x90 && op < 0xa0) { this.modrm(); this.fix(0); return this.srm(1, this.cond(op & 15) ? 1n : 0n); }
    if (op >= 0xc8 && op < 0xd0) {
      const i = (op & 7) | B; let v = this.getr(i, n), x = 0n;
      for (let k = 0; k < n; k++) { x = (x << 8n) | (v & 0xffn); v >>= 8n; }
      return this.setr(i, n, x);
    }
    switch (op) {
      case 0x01: {
        this.modrm(); this.fix(0);
        const d = { limit: Number(this.rd(this.ea, 2)), base: this.rd(this.ea + 2n, 8) };
        if (this.sub === 2) { this.gdt = d; return; }
        if (this.sub === 3) { this.idt = d; return; }
        break;
      }
      case 0x0b: throw new Fault(6);
      case 0x1f: case 0x1e: this.modrm(); return;
      case 0xa3: case 0xab: case 0xb3: case 0xbb: case 0xba: {
        const im = op === 0xba; this.modrm(); this.fix(im ? 1 : 0);
        const v = this.grm(n), b = (im ? this.imm(1) : this.getr(this.reg, n)) & (BITS[n] - 1n), k = im ? this.sub & 3 : (op >> 3) & 3;
        this.cf = ((v >> b) & 1n) !== 0n;
        if (k === 1) this.srm(n, v | (1n << b)); else if (k === 2) this.srm(n, v & ~(1n << b)); else if (k === 3) this.srm(n, v ^ (1n << b));
        return;
      }
      case 0xaf: { this.modrm(); this.fix(0); return this.setr(this.reg, n, this.imul(this.getr(this.reg, n), this.grm(n), n)); }
      case 0xb6: case 0xb7: { this.modrm(); this.fix(0); return this.setr(this.reg, n, this.grm(op & 1 ? 2 : 1)); }
      case 0xbe: case 0xbf: { const s = op & 1 ? 2 : 1; this.modrm(); this.fix(0); return this.setr(this.reg, n, BigInt.asUintN(64, BigInt.asIntN(s * 8, this.grm(s)))); }
      case 0xbc: case 0xbd: {
        this.modrm(); this.fix(0); const v = this.grm(n); this.zf = v === 0n;
        if (v === 0n) { if (rep) { this.cf = true; this.setr(this.reg, n, BITS[n]); } return; }
        const hi = BigInt(v.toString(2).length - 1);
        if (op === 0xbd) return this.setr(this.reg, n, rep ? BITS[n] - 1n - hi : hi);
        return this.setr(this.reg, n, BigInt((v & -v).toString(2).length - 1));
      }
      case 0xc0: case 0xc1: { const s = op & 1 ? n : 1; this.modrm(); this.fix(0); const a = this.grm(s), x = this.alu(0, a, this.getr(this.reg, s), s); this.setr(this.reg, s, a); return this.srm(s, x); }
    }
    this.unknown(0x0f00 | op);
  }

  imul(a, b, n) {
    const w = n * 8, x = BigInt.asIntN(w, a) * BigInt.asIntN(w, b);
    this.cf = this.of = BigInt.asIntN(w, x) !== x;
    return BigInt.asUintN(64, x);
  }
  grp3(s, iz) {
    this.modrm();
    const k = this.sub, w = BITS[s];
    this.fix(k < 2 ? (s === 1 ? 1 : iz) : 0);
    const v = this.grm(s);
    if (k < 2) { this.alu(4, v, this.imm(s === 1 ? 1 : iz), s); return; }
    if (k === 2) return this.srm(s, ~v);
    if (k === 3) { const x = this.alu(5, 0n, v, s); return this.srm(s, x); }
    const lo = this.getr(0, s), W = Number(w);
    if (k < 6) {
      const x = k === 4 ? lo * v : BigInt.asIntN(W, lo) * BigInt.asIntN(W, v);
      const h = BigInt.asUintN(W, x >> w);
      if (s === 1) this.setr(0, 2, BigInt.asUintN(16, x)); else { this.setr(0, s, BigInt.asUintN(W, x)); this.setr(2, s, h); }
      this.cf = this.of = k === 4 ? h !== 0n : BigInt.asIntN(W, x) !== x;
      return;
    }
    if (v === 0n) throw new Fault(0);
    let num = s === 1 ? this.getr(0, 2) : (this.getr(2, s) << w) | lo, d = v;
    if (k === 7) { num = BigInt.asIntN(W * 2, num); d = BigInt.asIntN(W, v); }
    const q = num / d, m = num % d;
    if (k === 6 ? q > MASK[s] : BigInt.asIntN(W, q) !== q) throw new Fault(0);
    if (s === 1) this.setr(0, 2, (BigInt.asUintN(8, m) << 8n) | BigInt.asUintN(8, q));
    else { this.setr(0, s, BigInt.asUintN(W, q)); this.setr(2, s, BigInt.asUintN(W, m)); }
  }
  unknown(op) { throw new Error("unimplemented opcode " + op.toString(16) + " before " + this.rip.toString(16)); }
}
