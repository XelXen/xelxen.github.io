// The PC around the processor: memory, a disk, a screen, a keyboard, a serial line, a timer, and what connects
// them. Also the part of the Limine bootloader that a kernel gets to see.
//
// It has what BlackBoldOS asks for, and nothing more. This file doesn't know anything about web pages: the
// worker of the page uses it, and so do the tests.

import { Processor, RAM } from "./x64.js?v=5";

const PAGE = 4096, MiB = 1 << 20, LARGE = 2 * MiB;
// what is where in physical memory
const TABLES = 0xe0000, KERNEL = MiB, SCREEN = 0xe0000000, SATA = 0xfebf0000, IOAPIC = 0xfec00000, APIC = 0xfee00000;
const DIRECT = -(2 ** 47); // 0xffff800000000000. the kernel sees all of it from here on

const text = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export class Machine {
  /**
   * kernel: the bytes of an elf file, disk: the bytes of a disk image, which will be changed.
   * width, height: of the screen in pixels. room: the largest screen there will ever be, in pixels.
   * now(): milliseconds, date(): unix time in seconds, random(): 32 bits,
   * sent(bytes): something came out of the serial line, wrote(from, to): part of the disk changed
   */
  constructor({ kernel, disk, memory = 128 * MiB, width = 960, height = 600, room = width * height, now, date, random, sent = () => {}, wrote = () => {} }) {
    Object.assign(this, { kernel, disk, memory, room, now, date, sent, wrote });
    const clocks = () => (this.clock = Math.max(this.clock + 1, Math.floor(now() * 1e6)));
    this.clock = 0;
    this.cpu = new Processor({
      read: (a, size) => this.read(a, size), write: (a, size, v) => this.write(a, size, v),
      in: (port, size) => this.in(port, size), out: (port, size, v) => this.out(port, size, v),
      readRegister: (r) => (r === 0x1b ? (APIC | 0x900) >>> 0 : undefined), writeRegister: (r) => r === 0x1b,
      clocks, random, next: () => this.next(),
    }, memory, Math.ceil((room * 4) / LARGE) * LARGE, SCREEN);
    this.waiting = []; // bytes on their way in through the serial line
    this.starts = 0;
    this.start(width, height);
  }

  /** switch it on, or press reset */
  start(width = this.width, height = this.height) {
    if (width * height > this.room) throw new Error("the screen is too large");
    this.width = width; this.height = height; this.starts++;
    this.off = false;
    this.pending = new Set(); this.serving = []; // interrupts
    this.timer = { vector: 1 << 16, divide: 2, count: 0, from: 0, next: Infinity };
    this.routes = new Array(24).fill(1 << 16); this.route = 0; // of the ioapic
    this.serial = { enabled: 0, control: 0, modem: 0, scratch: 0, divisor: 0, line: false, out: [] };
    this.keys = { queue: [], config: 0x45, command: 0 };
    this.pci = 0;
    this.sata = { control: 1 << 31, list: 0, received: 0, command: 0, task: 0x50, errors: 0 };
    this.waiting.length = 0;
    this.boot();
  }

  // ---------- the bootloader ----------

  boot() {
    const { cpu, kernel, memory } = this, { B, D, I } = cpu;
    cpu.reset();
    B.fill(0, RAM + memory, RAM + memory + this.width * this.height * 4); cpu.painted = [0, this.width * this.height * 4];
    const elf = new DataView(kernel.buffer, kernel.byteOffset, kernel.byteLength), number = (at) => Number(elf.getBigInt64(at, true));
    const parts = Array.from({ length: elf.getUint16(56, true) }, (_, i) => number(32) + i * elf.getUint16(54, true)).filter((at) => elf.getUint32(at, true) === 1)
      .map((at) => ({ flags: elf.getUint32(at + 4, true), from: number(at + 8), to: number(at + 16), length: number(at + 32), size: number(at + 40) }));
    const base = parts[0].to, last = parts[parts.length - 1];
    for (const p of parts) {
      const at = RAM + KERNEL + p.to - base;
      B.fill(0, at, at + p.size); B.set(kernel.subarray(p.from, p.from + p.length), at);
    }
    // behind it go page tables, a stack, and the answers
    const first = Math.ceil((KERNEL + last.to - base + last.size) / PAGE) * PAGE;
    let free = first;
    const take = (pages = 1) => { const at = free; free += pages * PAGE; B.fill(0, RAM + at, RAM + free); return at; };
    const root = take();
    const map = (address, physical, flags, large) => {
      let table = root;
      for (let level = 3; ; level--) {
        const e = (RAM + table + (((Math.floor(address / 2 ** (12 + 9 * level)) % 512) + 512) % 512) * 8) >> 2;
        if (level === (large ? 1 : 0)) { I[e] = physical | flags | 1 | (large ? 128 : 0); I[e + 1] = flags & 4 ? 0 : 1 << 31; I[e] &= ~4; return; }
        if (!(I[e] & 1)) I[e] = take() | 3;
        table = I[e] & -PAGE;
      }
    };
    // flags: 2 write, 4 execute
    for (let at = 0; at < memory; at += LARGE) map(DIRECT + at, at, 2, true);
    for (let at = 0; at < this.width * this.height * 4; at += LARGE) map(DIRECT + SCREEN + at, SCREEN + at, 2, true);
    for (const p of parts) for (let at = 0; at < p.size; at += PAGE) map(p.to + at, KERNEL + p.to - base + at, (p.flags & 2) | (p.flags & 1 ? 4 : 0));
    cpu.cr3 = root;
    const stack = take(16) + 16 * PAGE;

    let room = 0, end = 0;
    /** puts something into memory, returns where the kernel finds it. numbers take 8 bytes */
    const put = (...values) => {
      const bytes = values.map((v) => (typeof v === "number" ? 8 : v.length)).reduce((a, b) => a + b);
      if (room + bytes > end) { room = take(); end = room + PAGE; }
      const at = room;
      for (const v of values) {
        if (typeof v === "number") { cpu.setNumber(RAM + room, v); room += 8; } else { B.set(v, RAM + room); room += v.length; }
      }
      room = Math.ceil(room / 8) * 8;
      return DIRECT + at;
    };
    const tables = this.describe();
    const screen = put(DIRECT + SCREEN, this.width, this.height, this.width * 4, Uint8Array.of(32, 0, 1, 8, 0, 8, 8, 8, 16));
    const answers = {
      0x48dcf1cb: () => put(0, DIRECT),
      0x67cf3d9d: () => {
        // usable is 0, tables of the firmware 2, taken by the bootloader 5, the kernel 6, the screen 7
        const list = [[0, 0x9f000, 0], [TABLES, 0x20000, 2], [KERNEL, first - KERNEL, 6], [first, 0, 5], [0, 0, 0], [SCREEN, this.width * this.height * 4, 7]];
        const entries = list.map((e) => put(...e)), all = put(...entries), answer = put(0, list.length, all);
        // this was the last one, so the rest is free
        [[3, first, free - first], [4, free, memory - free]].forEach(([k, from, length]) => { cpu.setNumber(RAM + entries[k] - DIRECT, from); cpu.setNumber(RAM + entries[k] - DIRECT + 8, length); });
        return answer;
      },
      0x9d5827dc: () => put(0, 1, put(screen)),
      0xc5e77b6b: () => put(0, DIRECT + tables),
      0x502746e1: () => put(0, Math.floor(this.date())),
      0x10f2ee1d: () => put(0, 1e9),
      0xf55038d8: () => put(0, put(text("Limine's part, played by a web page\0")), put(text("\0"))),
    };
    // the kernel has places for the answers, each behind a number that says what it wants to know
    const found = [];
    for (let i = (RAM + KERNEL) >> 2; i < (RAM + first) >> 2; i += 2) {
      if (I[i] === (0xdf4c8b88 | 0) && I[i + 1] === (0xc7b1dd30 | 0)) found.push(i);
      if (I[i] === (0x5c95a6c8 | 0) && I[i + 1] === (0xf9562b2d | 0)) I[i + 4] = I[i + 5] = 0; // yes, we know this version
    }
    // the map of the memory comes last, when it's clear how much was needed
    const asks = (i) => I[i + 5] >>> 0;
    for (const i of found.sort((a, b) => (asks(a) === 0x67cf3d9d) - (asks(b) === 0x67cf3d9d))) {
      const answer = answers[asks(i)];
      if (answer) cpu.setNumber((i + 10) * 4, answer());
    }
    cpu.setRegister(4, DIRECT + stack - 8);
    cpu.rip = number(24);
  }

  /** the tables that the firmware of a real computer has, to say what is in it */
  describe() {
    const { B } = this.cpu, D = new DataView(B.buffer, RAM);
    let at = TABLES + 64;
    const sum = (from, length) => { let s = 0; for (let i = 0; i < length; i++) s += B[RAM + from + i]; return -s & 255; };
    const table = (sign, length, fill) => {
      const here = at; at += Math.ceil(length / 16) * 16;
      B.fill(0, RAM + here, RAM + here + length);
      B.set(text(sign), RAM + here); D.setUint32(here + 4, length, true); B[RAM + here + 8] = sign === "FACP" ? 5 : 2;
      B.set(text("XELXENin a tab\x01\0\0\0XEL \x01\0\0\0"), RAM + here + 10);
      fill((offset, size, v) => { for (let i = 0; i < size; i++) B[RAM + here + offset + i] = Math.floor(v / 2 ** (8 * i)); });
      B[RAM + here + 9] = sum(here, length);
      return here;
    };
    // "off" is number 0. a tiny bit of the language that firmware is written in: Name(_S5_, Package(4) {0, 0, 0, 0})
    const off = text("\x08_S5_\x12\x06\x04\0\0\0\0");
    const code = table("DSDT", 36 + off.length, (set) => off.forEach((b, i) => set(36 + i, 1, b)));
    const power = table("FACP", 244, (set) => {
      set(40, 4, code); set(140, 8, code);
      set(64, 4, 0x604); set(89, 1, 2); // where to switch it off
      set(112, 4, 1 << 10); set(116, 1, 1); set(117, 1, 8); set(120, 8, 0xcf9); set(128, 1, 6); // and how to reset it
    });
    const interrupts = table("APIC", 44 + 8 + 12 + 10, (set) => {
      set(36, 4, APIC); set(40, 4, 1);
      set(44, 1, 0); set(45, 1, 8); set(48, 4, 1); // one processor
      set(52, 1, 1); set(53, 1, 12); set(56, 4, IOAPIC);
      set(64, 1, 2); set(65, 1, 10); set(67, 1, 0); set(68, 4, 2); // the old timer is number 2 there
    });
    const root = table("XSDT", 36 + 16, (set) => { set(36, 8, power); set(44, 8, interrupts); });
    const start = TABLES;
    B.fill(0, RAM + start, RAM + start + 36); B.set(text("RSD PTR \0XELXEN\x02"), RAM + start);
    D.setUint32(start + 20, 36, true); D.setUint32(start + 24, root, true);
    B[RAM + start + 8] = sum(start, 20); B[RAM + start + 32] = sum(start, 36);
    return start;
  }

  // ---------- interrupts and the timer ----------

  /** a device has something to say */
  raise(irq) {
    const to = this.routes[irq];
    if (!(to & (1 << 16))) this.request(to & 255);
  }
  request(vector) { this.pending.add(vector); this.cpu.wake(); }
  /** the most important interrupt that waits, if nothing as important is being worked on */
  get first() {
    let best = -1;
    for (const v of this.pending) if (v > best) best = v;
    return best >> 4 > (this.serving.length ? this.serving[this.serving.length - 1] >> 4 : 0) ? best : -1;
  }
  next() { const v = this.first; if (v >= 0) { this.pending.delete(v); this.serving.push(v); } return v; }
  /** milliseconds per step of the timer. it runs at 1 GHz, divided */
  get step() { const d = this.timer.divide; return (2 << (((d >> 1) & 4) | (d & 3)) & 255 || 1) / 1e6; }
  tick(now) {
    const { timer } = this;
    if (now < timer.next) return;
    // if we are late, then the ones that were missed are gone
    if (timer.vector & (1 << 17)) { const every = timer.count * this.step; timer.next = timer.next + every > now ? timer.next + every : now + every; } else timer.next = Infinity;
    if (!(timer.vector & (1 << 16))) this.request(timer.vector & 255);
  }

  read(address, size) {
    const register = address & 0xfff & -4, page = (address & -PAGE) >>> 0;
    if (page === APIC) {
      const { timer } = this;
      switch (register) {
        case 0x30: return 0x50014;
        case 0x320: return timer.vector;
        case 0x380: return timer.count | 0;
        case 0x390: return timer.next === Infinity && !timer.count ? 0 : Math.max(0, timer.count - Math.floor((this.cpu.bus.clocks() / 1e6 - timer.from) / this.step)) | 0;
        case 0x3e0: return timer.divide;
      }
      return 0;
    }
    if (page === IOAPIC) {
      const { route } = this;
      if (register === 0) return route;
      if (register !== 0x10) return 0;
      return route === 1 ? 0x170020 : route >= 0x10 && route < 0x40 && !(route & 1) ? this.routes[(route - 0x10) >> 1] : 0;
    }
    if (page === SATA) return this.readDisk(address & 0xfff);
    return size === 1 ? 255 : size === 2 ? 65535 : -1; // nobody there
  }

  write(address, size, value) {
    const register = address & 0xfff & -4, page = (address & -PAGE) >>> 0;
    if (page === APIC) {
      const { timer } = this;
      switch (register) {
        case 0xb0: this.serving.pop(); if (this.pending.size) this.cpu.wake(); return; // done with the last one
        case 0x320: timer.vector = value; return;
        case 0x380: timer.count = value >>> 0; timer.from = this.cpu.bus.clocks() / 1e6; timer.next = value ? timer.from + timer.count * this.step : Infinity; return;
        case 0x3e0: timer.divide = value & 11; return;
      }
    } else if (page === IOAPIC) {
      if (register === 0) this.route = value & 255;
      else if (register === 0x10 && this.route >= 0x10 && this.route < 0x40 && !(this.route & 1)) this.routes[(this.route - 0x10) >> 1] = value;
    } else if (page === SATA) this.writeDisk(address & 0xfff, value);
  }

  // ---------- ports ----------

  in(port, size) {
    if (port >= 0x3f8 && port < 0x400) return this.readSerial(port - 0x3f8);
    if (port >= 0xcfc && port < 0xd00) return this.readPci() >>> ((port & 3) * 8);
    switch (port) {
      case 0x60: return this.keys.queue.length ? this.keys.queue.shift() : 0;
      case 0x64: return 0x14 | (this.keys.queue.length ? 1 : 0);
      case 0x604: return 1;
      case 0xcf8: return this.pci;
    }
    return size === 1 ? 255 : size === 2 ? 65535 : -1;
  }

  out(port, size, value) {
    if (port >= 0x3f8 && port < 0x400) return this.writeSerial(port - 0x3f8, value);
    switch (port) {
      case 0x60: return this.writeKeyboard(value);
      case 0x64: {
        const { keys } = this;
        if (value === 0x20) keys.queue.push(keys.config); else if (value === 0xfe) this.restart(); else keys.command = value;
        return;
      }
      case 0x604: if (value & (1 << 13)) { this.off = true; this.cpu.halted = true; this.cpu.wake(); } return;
      case 0xcf8: if (size === 4) this.pci = value; return;
      case 0xcf9: if (value & 4) this.restart(); return;
    }
  }

  restart() { this.again = true; this.cpu.halted = true; this.cpu.wake(); }

  // ---------- the serial line ----------

  readSerial(register) {
    const { serial, waiting } = this;
    switch (register) {
      case 0: { if (serial.control & 128) return serial.divisor & 255; const byte = waiting.length ? waiting.shift() : 0; this.serialLine(); return byte; }
      case 1: return serial.control & 128 ? serial.divisor >> 8 : serial.enabled;
      case 2: return 0xc0 | (serial.enabled & 1 && waiting.length ? (waiting.length >= 8 ? 4 : 12) : 1);
      case 3: return serial.control;
      case 4: return serial.modem;
      case 5: return 0x60 | (waiting.length ? 1 : 0); // it can always send
      case 6: return 0xb0;
      default: return serial.scratch;
    }
  }

  writeSerial(register, value) {
    const { serial } = this;
    switch (register) {
      case 0: if (serial.control & 128) serial.divisor = (serial.divisor & 0xff00) | value; else serial.out.push(value); return;
      case 1: if (serial.control & 128) serial.divisor = (serial.divisor & 255) | (value << 8); else { serial.enabled = value & 15; this.serialLine(); } return;
      case 3: serial.control = value; return;
      case 4: serial.modem = value; return;
      case 7: serial.scratch = value; return;
    }
  }

  /** the interrupt comes when there is something and there wasn't before */
  serialLine() {
    const on = (this.serial.enabled & 1) !== 0 && this.waiting.length > 0;
    if (on && !this.serial.line) this.raise(4);
    this.serial.line = on;
  }

  /** somebody types at the other end */
  type(bytes) { for (const b of bytes) this.waiting.push(b); this.serialLine(); }

  // ---------- the keyboard ----------

  writeKeyboard(value) {
    const { keys } = this;
    if (keys.command === 0x60) keys.config = value; else this.keyboard(0xfa); // whatever it was, it's fine
    keys.command = 0;
  }
  /** codes of keys that went down, or up if they have the highest bit */
  keyboard(...codes) { this.keys.queue.push(...codes); if (this.keys.config & 1) this.raise(1); }

  // ---------- pci and the disk ----------

  /** what is plugged in: the bridge to the processor, one to old devices, and a controller for disks */
  readPci() {
    const { pci } = this, bus = (pci >> 16) & 255, slot = (pci >> 11) & 31, part = (pci >> 8) & 7, register = pci & 0xfc;
    if (!(pci & (1 << 31)) || bus) return -1;
    const device = { 0: { id: 0x29c08086, is: 0x06000000 }, 0xf8: { id: 0x29188086, is: 0x06010002, more: true }, 0xfa: { id: 0x29228086, is: 0x01060102, area: SATA } }[(slot << 3) | part];
    if (!device) return -1;
    switch (register) {
      case 0x00: return device.id;
      case 0x04: return 0x00100007;
      case 0x08: return device.is;
      case 0x0c: return device.more ? 0x800000 : 0;
      case 0x24: return device.area | 0;
    }
    return 0;
  }

  readDisk(register) {
    const { sata } = this;
    switch (register) {
      case 0x00: return (1 << 31) | (1 << 18) | (1 << 8); // 64 bits, only the new way, two commands
      case 0x04: return sata.control;
      case 0x0c: return 1; // there is one place for a disk
      case 0x10: return 0x10300;
      case 0x100: return sata.list | 0;
      case 0x108: return sata.received | 0;
      case 0x118: return sata.command | (sata.command & 1 ? 1 << 15 : 0) | (sata.command & 16 ? 1 << 14 : 0);
      case 0x120: return sata.task;
      case 0x124: return 0x101;
      case 0x128: return 0x123;
      case 0x130: return sata.errors;
    }
    return 0;
  }

  writeDisk(register, value) {
    const { sata } = this;
    switch (register) {
      case 0x04: sata.control = value | (1 << 31); return;
      case 0x100: sata.list = value >>> 0; return;
      case 0x108: sata.received = value >>> 0; return;
      case 0x118: sata.command = value & ~0xc000; return;
      case 0x130: sata.errors &= ~value; return;
      case 0x138: for (let slot = 0; slot < 32; slot++) if (value & (1 << slot)) this.command(slot); return; // and it's done
    }
  }

  /** a command for the disk. it says itself where in memory the data is */
  command(slot) {
    const { cpu, disk, sata } = this, { B } = cpu, D = cpu.D, head = RAM + sata.list + slot * 32;
    const pieces = D.getUint16(head + 2, true), table = RAM + D.getUint32(head + 8, true), f = B.subarray(table, table + 20);
    let at = (f[4] | (f[5] << 8) | (f[6] << 16)) * 512 + (f[8] | (f[9] << 8)) * 2 ** 33;
    let left = (f[12] | (f[13] << 8) || 65536) * 512, from = disk, write = false;
    sata.task = 0x50;
    switch (f[2]) {
      case 0x25: break;
      case 0x35: write = true; break;
      case 0xea: return; // everything is where it belongs already
      case 0xec: from = this.identify(); at = 0; left = 512; break;
      default: sata.task = 0x451; return;
    }
    if (at + left > from.length) { sata.task = 0x451; return; }
    const start = at;
    for (let i = 0; i < pieces && left > 0; i++) {
      const p = table + 0x80 + i * 16, address = D.getUint32(p, true), size = Math.min((D.getUint32(p + 12, true) & 0x3fffff) + 1, left);
      if (write) from.set(B.subarray(RAM + address, RAM + address + size), at); else cpu.receive(address, from.subarray(at, at + size));
      at += size; left -= size;
    }
    if (write) this.wrote(start, at);
  }

  /** what the disk says about itself */
  identify() {
    const about = new Uint8Array(512), D = new DataView(about.buffer), sectors = this.disk.length / 512;
    const words = (at, length, s) => { for (let i = 0; i < length * 2; i++) about[(at * 2 + i) ^ 1] = s.charCodeAt(i) || 32; };
    words(10, 10, "1"); words(23, 4, "1.0"); words(27, 20, "This tab");
    D.setUint16(0, 0x40, true); D.setUint16(98, 0x300, true); D.setUint32(120, Math.min(sectors, 0xfffffff), true);
    D.setUint16(160, 0x1f0, true); D.setUint16(166, 0x7400, true); D.setUint16(172, 0x7400, true); D.setUint32(200, sectors, true);
    return about;
  }

  // ---------- running ----------

  /**
   * Goes on until this time. Returns how many milliseconds nothing will happen from then on: 0 if there is more
   * to do, Infinity if it's switched off or gave up.
   */
  run(until) {
    const { cpu, serial } = this;
    let rest = 0;
    for (;;) {
      const now = this.now();
      if (this.again || cpu.dead) { this.again = false; this.flush(); this.start(); continue; }
      if (this.off) { rest = Infinity; break; }
      this.tick(now);
      if (cpu.halted && !(cpu.interruptsOn && this.first >= 0)) { rest = cpu.interruptsOn ? Math.max(0, this.timer.next - now) : Infinity; break; }
      if (now >= until) break;
      cpu.run(200000);
      if (serial.out.length > 4096) this.flush();
    }
    this.flush();
    return rest;
  }

  flush() { if (this.serial.out.length) { const bytes = Uint8Array.from(this.serial.out); this.serial.out.length = 0; this.sent(bytes); } }

  /** what is on the screen: 4 bytes per pixel, red first, the last one is nothing */
  pixels() { const { cpu } = this, at = RAM + this.memory; return cpu.B.subarray(at, at + this.width * this.height * 4); }

  /** what every memory error in a real computer does: an interrupt that can't be switched off */
  break() { this.cpu.interrupt(2); }
}
